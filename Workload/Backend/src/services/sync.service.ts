import { createHash, randomUUID } from 'node:crypto';
import { CosmosDbService, conflict } from './cosmos.service';
import { FabricApiService, FabricApiError, FabricJobInstance } from './fabric-api.service';
import { instanceKey } from './execution.service';
import { logger } from './logger';
import type { CopyJob, Execution } from '../types';

interface Link {
  workspaceId: string;
  notebookId: string;
  jobId: string;
  notebookName?: string;
  planId?: string;
  signature?: string;
  tracked: Map<string, Execution>;
}

const states: Record<string, Execution['status']> = {
  NotStarted: 'queued',
  Queued: 'queued',
  Pending: 'queued',
  InProgress: 'running',
  Running: 'running',
  Completed: 'completed',
  Failed: 'failed',
  Cancelled: 'cancelled',
  Canceled: 'cancelled',
  Deduped: 'cancelled',
};
const terminal = (state: Execution['status']) => ['completed', 'failed', 'cancelled'].includes(state);
const date = (value?: string) => {
  if (!value) return;
  const ms = Date.parse(/Z$|[+-]\d\d:\d\d$/i.test(value) ? value : value + 'Z');
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};
const guid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

/** Only a matching notebook receipt can contribute to verified-copy statistics. */
function proof(job: FabricJobInstance, link: Link): Pick<Execution, 'integrity' | 'summary'> {
  const unknown = { integrity: 'unverified' as const };
  if (!link.signature || job.status !== 'Completed') return unknown;
  try {
    const receipt = JSON.parse(job.exitValue ?? job.properties?.exitValue ?? 'null');
    if (
      !receipt ||
      receipt.format !== 'fabricpra/2' ||
      receipt.operation !== 'backup' ||
      receipt.plan !== link.planId ||
      receipt.signature !== link.signature ||
      !guid.test(receipt.point) ||
      !date(receipt.asOf) ||
      !Array.isArray(receipt.checks) ||
      !receipt.checks.length
    )
      return unknown;
    const { hash, ...payload } = receipt;
    const canonical = JSON.stringify(payload, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]])
          )
        : v
    ).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    if (hash !== createHash('sha256').update(canonical).digest('hex')) return unknown;
    let files = 0,
      verified = 0,
      bytes = 0,
      errors = 0,
      omitted = 0,
      complete = true;
    const seen = new Set<string>();
    for (const check of receipt.checks) {
      if (
        typeof check.source !== 'string' ||
        seen.has(check.source) ||
        typeof check.ok !== 'boolean' ||
        ![check.files, check.verified, check.bytes].every((v) => Number.isSafeInteger(v) && v >= 0) ||
        check.verified > check.files
      )
        return unknown;
      if (receipt.totals) {
        if (
          ![check.errors, check.omitted].every((v) => Number.isSafeInteger(v) && v >= 0) ||
          !date(check.checkedAt) ||
          (check.ok ? !/^[\da-f]{64}$/.test(check.journal) : !check.errors && !check.omitted)
        )
          return unknown;
        errors += check.errors;
        omitted += check.omitted;
      } else if (check.journal !== undefined || check.checkedAt !== undefined) return unknown;
      if (
        check.ok &&
        (!check.files ||
          check.files !== check.verified ||
          check.errors ||
          check.omitted ||
          !/^[\da-f]{64}$/.test(check.digest) ||
          (check.source.includes('/Tables/') && !Number.isSafeInteger(check.version)))
      )
        return unknown;
      seen.add(check.source);
      files += check.files;
      verified += check.verified;
      bytes += check.bytes;
      complete = complete && check.ok;
    }
    const counters = { files, verified, bytes, ...(receipt.totals ? { errors, omitted } : {}) };
    if (
      Object.entries(counters).some(
        ([key, value]) => !Number.isSafeInteger(value) || (receipt.totals && receipt.totals[key] !== value)
      )
    )
      return unknown;
    return {
      integrity: complete ? 'verified' : verified ? 'partial' : 'failed',
      summary: { ...counters, point: receipt.point, asOf: receipt.asOf, hash },
    };
  } catch {
    return unknown;
  }
}

/** Optional pull worker. Each scoped cursor is both a lease and a restart checkpoint. */
export class SyncService {
  private readonly fabric: FabricApiService | null;
  private timer: NodeJS.Timeout | null = null;
  private current?: Promise<void>;
  private backoffMs = 0;
  private readonly worker = randomUUID();
  constructor(
    private readonly store: CosmosDbService = new CosmosDbService(),
    fabric?: FabricApiService | null,
    private readonly workspaces = (process.env.FABRIC_MONITOR_WORKSPACES ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
    private readonly pause: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms))
  ) {
    if (!workspaces.every((s) => guid.test(s))) throw new Error('Expected Fabric workspace IDs.');
    if (fabric !== undefined) this.fabric = fabric;
    else {
      try {
        this.fabric = new FabricApiService();
      } catch {
        this.fabric = null;
      }
    }
  }
  get isEnabled() {
    return process.env.SYNC_POLLING_ENABLED !== 'false' && this.fabric !== null;
  }
  get deferred() {
    return this.backoffMs > 0;
  }
  start() {
    if (!this.isEnabled || this.timer) return;
    this.timer = setInterval(
      () => void this.reconcile().catch(() => logger.error('Reconciliation failed.')),
      Math.max(1000, Number(process.env.SYNC_POLLING_INTERVAL_MS) || 300000)
    );
    this.timer.unref();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  reconcile(): Promise<void> {
    if (!this.fabric) return Promise.resolve();
    return (this.current ??= this.pass().finally(() => {
      this.current = undefined;
    }));
  }
  private async pass() {
    const links = new Map<string, Link>();
    const scope = (ws: string, book: string, jobId: string, name?: string) => {
      const key = `${ws}/${book}`;
      let link = links.get(key);
      if (!link) {
        link = { workspaceId: ws, notebookId: book, jobId, notebookName: name, tracked: new Map() };
        links.set(key, link);
      }
      return link;
    };
    let deferred = 0,
      failed = 0;
    const recordFailure = (error: unknown) => {
      const delay = this.delay(error);
      if (!delay) failed++;
      deferred = Math.max(deferred, delay);
    };
    for (const workspaceId of this.workspaces.length ? this.workspaces : [undefined]) {
      try {
        const jobs = new Map<string, CopyJob | null>();
        let offset = 0;
        for (;;) {
          const page = await this.store.listAllExecutions({
            status: 'running',
            workspaceId,
            offset,
            limit: 100,
          });
          for (const exec of page.items) {
            let job = jobs.get(exec.jobId);
            if (job === undefined) {
              job = exec.workspaceId
                ? await this.store.getJob(exec.jobId, exec.workspaceId)
                : await this.store.getJobById(exec.jobId);
              jobs.set(exec.jobId, job);
            }
            const ws = exec.workspaceId ?? job?.workspaceId,
              book = exec.notebookId ?? job?.notebookItemId;
            if (!ws || !book || (workspaceId && ws !== workspaceId) || (job && job.workspaceId !== ws))
              continue;
            const link = scope(ws, book, exec.jobId, job?.notebookName);
            if (exec.fabricJobInstanceId) link.tracked.set(exec.fabricJobInstanceId, exec);
          }
          offset += page.items.length;
          if (!page.items.length || offset >= page.total) break;
        }
        for (const job of await this.store.listJobs(workspaceId)) {
          if (job.notebookItemId && (!workspaceId || job.workspaceId === workspaceId))
            scope(job.workspaceId, job.notebookItemId, job.id, job.notebookName);
        }
        if (workspaceId) {
          try {
            for (const book of await this.fabric!.listWorkspaceItems(workspaceId)) {
              const match = /^FabricPRA\/2 ([a-f0-9-]{36}) ([a-f0-9]{64})$/i.exec(book.description ?? '');
              if (book.workspaceId !== workspaceId || !match || !guid.test(match[1]) || !guid.test(book.id))
                continue;
              const link = scope(workspaceId, book.id, match[1], book.displayName);
              Object.assign(link, { planId: match[1], signature: match[2], notebookName: book.displayName });
            }
          } catch (e) {
            recordFailure(e);
          }
        }
      } catch (e) {
        recordFailure(e);
      }
    }
    for (const link of links.values()) {
      try {
        await this.sync(link);
      } catch (e) {
        recordFailure(e);
      }
    }
    this.backoffMs = deferred;
    // A throttled workspace never blocks a healthy workspace in this pass.
    if (deferred) await this.pause(deferred);
    if (failed)
      throw new Error(
        `${failed} reconciliation scope${failed === 1 ? '' : 's'} failed. Check workspace access and the Cosmos configuration.`
      );
  }
  private delay(error: unknown) {
    if (error instanceof FabricApiError && (error.statusCode === 429 || error.statusCode >= 500)) {
      const fallback = Math.min((this.backoffMs || 30000) * 2, 1800000);
      return Math.max(fallback, error.retryAfterMs ?? 0);
    }
    logger.warn('One reconciliation scope failed', { code: (error as { code?: number })?.code });
    return 0;
  }
  private async sync(link: Link) {
    const { workspaceId: ws, notebookId: book } = link;
    let cursor = await this.store.claim(ws, book, this.worker);
    if (!cursor) return;
    try {
      const ingest = async (rows: FabricJobInstance[], next?: string) => {
        for (const job of rows) {
          if (job.itemId !== book || job.jobType !== 'RunNotebook' || !job.id) continue;
          await this.ingest(link, job);
        }
        cursor = await this.store.checkpoint(cursor!, next);
      };
      const list = await this.fabric!.listJobInstances(ws, book, ingest, cursor.continuation);
      if (list.length) await ingest(list);
    } catch (e) {
      if (e instanceof FabricApiError && e.statusCode === 400) cursor.continuation = undefined;
      throw e;
    } finally {
      await this.store.checkpoint(cursor, cursor.continuation, true);
    }
  }
  private async ingest(link: Link, job: FabricJobInstance) {
    const { workspaceId, notebookId, jobId } = link;
    const id = instanceKey(workspaceId, notebookId, job.id);
    const prior = link.tracked.get(job.id) ?? (await this.store.getExecution(id, jobId));
    const status = states[job.status] ?? 'unknown';
    if (
      prior &&
      (prior.notebookId !== notebookId ||
        (prior.workspaceId && prior.workspaceId !== workspaceId) ||
        prior.fabricJobInstanceId !== job.id)
    )
      return;
    if (prior && (terminal(prior.status) || prior.status === status)) {
      if (
        !(
          status === 'completed' &&
          prior.status === 'completed' &&
          link.signature &&
          (!prior.integrity || prior.integrity === 'unverified')
        )
      )
        return;
    }
    const startedAt = prior?.startedAt ?? date(job.startTimeUtc);
    if (!startedAt) return;
    const at = new Date().toISOString();
    const old = prior?.status ?? 'undiscovered';
    const record: Execution = {
      ...prior,
      id: prior?.id ?? id,
      jobId: prior?.jobId ?? jobId,
      workspaceId,
      notebookId,
      notebookName: link.notebookName,
      fabricJobInstanceId: job.id,
      planId: link.planId,
      startedAt,
      status,
      integrity: 'unverified',
      origin: prior?.origin ?? (job.invokeType === 'Scheduled' ? 'scheduled' : 'external'),
      logs: [...(prior?.logs ?? []), `[${at}] SyncService: ${old} -> ${status} (Fabric: ${job.id})`],
    };
    if (terminal(status)) {
      record.completedAt = date(job.endTimeUtc) ?? prior?.completedAt ?? at;
      record.durationMs = Math.max(0, Date.parse(record.completedAt) - Date.parse(startedAt));
      if (status === 'failed') {
        record.error = job.failureReason?.message ?? job.failureReason?.errorCode ?? 'Notebook failed';
        record.integrity = 'failed';
      }
      if (status === 'completed' && link.signature) {
        const detail =
          job.exitValue || job.properties?.exitValue
            ? job
            : await this.fabric!.jobDetail(workspaceId, notebookId, job.id).catch((error) => {
                if (error instanceof FabricApiError && error.statusCode === 404) return job;
                throw error;
              });
        if (detail.id === job.id && detail.itemId === notebookId) Object.assign(record, proof(detail, link));
        if (prior?.status === status && prior.integrity === record.integrity) return;
      }
    }
    try {
      if (prior) await this.store.updateExecution(record);
      else await this.store.createExecution(record);
    } catch (e) {
      if (conflict(e)) return;
      throw e;
    }
    link.tracked.set(job.id, record);
    await this.store.createAuditEntry({
      id: randomUUID(),
      workspaceId,
      jobId,
      action: prior ? 'sync.reconcile' : 'sync.orphan_detected',
      actor: 'SyncService',
      timestamp: at,
      details: {
        fromStatus: old,
        toStatus: status,
        fabricInstanceId: job.id,
        notebookId,
        origin: record.origin,
      },
    });
  }
}
