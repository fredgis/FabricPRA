import { v4 as uuidv4 } from 'uuid';
import { CosmosDbService } from './cosmos.service';
import { FabricApiService, FabricApiError, FabricJobInstance } from './fabric-api.service';
import { logger } from './logger';
import { Execution, AuditEntry } from '../types';

// ── Constants ────────────────────────────────────────────────────────────────

const DEFAULT_POLLING_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const BASE_BACKOFF_MS = 60_000; // 1 minute base for exponential backoff
const MAX_BACKOFF_MS = 30 * 60 * 1000; // 30 minutes maximum backoff

/** Tolerance window (ms) used when matching executions to Fabric instances by start time. */
const START_TIME_TOLERANCE_MS = 10 * 60 * 1000; // ±10 minutes

// ── Status mapping ───────────────────────────────────────────────────────────

/**
 * Maps Fabric job instance status values to CosmosDB execution status values.
 * Fabric statuses: NotStarted | InProgress | Completed | Failed | Cancelled
 */
const FABRIC_TO_COSMOS_STATUS: Record<string, Execution['status'] | undefined> = {
  NotStarted: 'running',
  InProgress: 'running',
  Completed: 'completed',
  Failed: 'failed',
  Cancelled: 'failed',
};

/** Fabric statuses that represent an active (not yet finished) job. */
const ACTIVE_FABRIC_STATUSES = new Set(['NotStarted', 'InProgress']);

// ── SyncService ──────────────────────────────────────────────────────────────

/**
 * Periodically polls the Fabric REST API and reconciles execution statuses
 * in CosmosDB.  Acts as a safety net when notebook callbacks fail to fire.
 *
 * Configuration (environment variables):
 *   SYNC_POLLING_ENABLED        — set to 'false' to disable (default: enabled)
 *   SYNC_POLLING_INTERVAL_MS    — polling frequency in ms (default: 300000 = 5 min)
 */
export class SyncService {
  private readonly cosmosService: CosmosDbService;
  private readonly fabricApiService: FabricApiService | null;
  private timer: NodeJS.Timeout | null = null;
  private backoffMs = 0;

  constructor(
    cosmosService?: CosmosDbService,
    fabricApiService?: FabricApiService | null,
  ) {
    this.cosmosService = cosmosService ?? new CosmosDbService();

    if (fabricApiService !== undefined) {
      this.fabricApiService = fabricApiService;
    } else {
      try {
        this.fabricApiService = new FabricApiService();
      } catch {
        logger.warn('SyncService: FabricApiService not configured — polling disabled');
        this.fabricApiService = null;
      }
    }
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  /** Whether the polling loop is enabled. */
  get isEnabled(): boolean {
    return process.env.SYNC_POLLING_ENABLED !== 'false' && this.fabricApiService !== null;
  }

  /** Start the periodic polling loop. No-op if already running or disabled. */
  start(): void {
    if (!this.isEnabled) {
      logger.info(
        'SyncService: polling disabled (SYNC_POLLING_ENABLED=false or Fabric API not configured)',
      );
      return;
    }

    if (this.timer) return; // Already started

    const intervalMs =
      parseInt(process.env.SYNC_POLLING_INTERVAL_MS ?? '', 10) || DEFAULT_POLLING_INTERVAL_MS;

    logger.info(`SyncService: starting — polling every ${intervalMs / 1000}s`);

    this.timer = setInterval(() => {
      this.reconcile().catch((err) =>
        logger.error('SyncService: unhandled error during reconcile:', err),
      );
    }, intervalMs);

    // Allow the Node.js process to exit even while the timer is active
    if (this.timer.unref) this.timer.unref();
  }

  /** Stop the polling loop. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('SyncService: stopped');
    }
  }

  // ── Reconciliation ────────────────────────────────────────────────────────

  /**
   * Perform one reconciliation pass:
   *   1. Fetch all 'running' executions from CosmosDB.
   *   2. Group them by (workspaceId, notebookItemId).
   *   3. For each group call the Fabric API and reconcile statuses.
   */
  async reconcile(): Promise<void> {
    if (!this.fabricApiService) return;

    logger.info('SyncService: reconciliation pass started');

    try {
      const { items: runningExecutions } = await this.cosmosService.listAllExecutions({
        status: 'running',
        limit: 200,
      });

      if (runningExecutions.length === 0) {
        logger.info('SyncService: no running executions — nothing to reconcile');
        this.backoffMs = 0;
        return;
      }

      logger.info(`SyncService: found ${runningExecutions.length} running execution(s)`);

      // Resolve job metadata (workspaceId, notebookItemId) for each execution
      const jobCache = new Map<string, { workspaceId: string; notebookItemId?: string }>();
      for (const execution of runningExecutions) {
        if (!jobCache.has(execution.jobId)) {
          const job = await this.cosmosService.getJobById(execution.jobId);
          if (job) {
            jobCache.set(execution.jobId, {
              workspaceId: job.workspaceId,
              notebookItemId: job.notebookItemId,
            });
          }
        }
      }

      // Group executions by (workspaceId::itemId), skipping those without a notebook link
      const groups = new Map<
        string,
        { workspaceId: string; itemId: string; executions: Execution[] }
      >();

      for (const execution of runningExecutions) {
        const jobInfo = jobCache.get(execution.jobId);
        const itemId = execution.notebookId ?? jobInfo?.notebookItemId;
        const workspaceId = jobInfo?.workspaceId;

        if (!itemId || !workspaceId) continue;

        const key = `${workspaceId}::${itemId}`;
        if (!groups.has(key)) {
          groups.set(key, { workspaceId, itemId, executions: [] });
        }
        groups.get(key)!.executions.push(execution);
      }

      // Reconcile each (workspaceId, itemId) pair
      let hasError = false;
      for (const { workspaceId, itemId, executions } of groups.values()) {
        try {
          await this.reconcileGroup(workspaceId, itemId, executions);
        } catch (err) {
          hasError = true;
          await this.handleError(err);
        }
      }

      if (!hasError) {
        this.backoffMs = 0;
        logger.info('SyncService: reconciliation pass complete');
      }
    } catch (err) {
      await this.handleError(err);
    }
  }

  // ── Per-pair reconciliation ───────────────────────────────────────────────

  private async reconcileGroup(
    workspaceId: string,
    itemId: string,
    executions: Execution[],
  ): Promise<void> {
    const fabricInstances = await this.fabricApiService!.listJobInstances(workspaceId, itemId);

    const matchedFabricIds = new Set<string>();

    for (const execution of executions) {
      const fi = this.matchFabricInstance(execution, fabricInstances);
      if (!fi) continue;

      matchedFabricIds.add(fi.id);

      const mappedStatus = FABRIC_TO_COSMOS_STATUS[fi.status];
      // Skip if status is unknown or unchanged
      if (!mappedStatus || mappedStatus === execution.status) continue;

      await this.applyStatusUpdate(execution, fi, workspaceId, mappedStatus);
    }

    // Detect orphan Fabric instances: active in Fabric but not tracked in CosmosDB
    for (const fi of fabricInstances) {
      if (ACTIVE_FABRIC_STATUSES.has(fi.status) && !matchedFabricIds.has(fi.id)) {
        logger.warn(
          `SyncService: orphan Fabric job instance — id=${fi.id} item=${itemId} status=${fi.status}`,
        );
        await this.writeOrphanAudit(fi, workspaceId, itemId);
      }
    }
  }

  // ── Matching ──────────────────────────────────────────────────────────────

  /**
   * Find the best-matching Fabric job instance for a CosmosDB execution.
   *
   * Strategy (in order):
   *   1. Exact ID match on `execution.fabricJobInstanceId` (when available).
   *   2. Time-proximity: pick the instance whose `startTimeUtc` is closest to
   *      `execution.startedAt` within START_TIME_TOLERANCE_MS.
   */
  private matchFabricInstance(
    execution: Execution,
    fabricInstances: FabricJobInstance[],
  ): FabricJobInstance | null {
    // 1. Exact match by fabricJobInstanceId
    if (execution.fabricJobInstanceId) {
      return fabricInstances.find((fi) => fi.id === execution.fabricJobInstanceId) ?? null;
    }

    // 2. Time-proximity match
    const execStartMs = new Date(execution.startedAt).getTime();
    let bestMatch: FabricJobInstance | null = null;
    let bestDelta = Infinity;

    for (const fi of fabricInstances) {
      if (!fi.startTimeUtc) continue;
      const delta = Math.abs(new Date(fi.startTimeUtc).getTime() - execStartMs);
      if (delta < START_TIME_TOLERANCE_MS && delta < bestDelta) {
        bestDelta = delta;
        bestMatch = fi;
      }
    }

    return bestMatch;
  }

  // ── Status update ─────────────────────────────────────────────────────────

  private async applyStatusUpdate(
    execution: Execution,
    fi: FabricJobInstance,
    workspaceId: string,
    newStatus: Execution['status'],
  ): Promise<void> {
    const now = new Date().toISOString();
    const oldStatus = execution.status;

    execution.status = newStatus;

    if (newStatus === 'completed' || newStatus === 'failed') {
      execution.completedAt = fi.endTimeUtc ?? now;
      if (execution.startedAt) {
        execution.durationMs =
          new Date(execution.completedAt).getTime() - new Date(execution.startedAt).getTime();
      }
      if (newStatus === 'failed' && fi.failureReason) {
        execution.error =
          fi.failureReason.message ?? fi.failureReason.errorCode ?? 'Unknown Fabric error';
      }
    }

    execution.logs.push(
      `[${now}] Status reconciled by SyncService: ${oldStatus} → ${newStatus} (Fabric instance: ${fi.id})`,
    );

    await this.cosmosService.updateExecution(execution);

    logger.info(
      `SyncService: execution ${execution.id} reconciled ${oldStatus} → ${newStatus}`,
    );

    await this.writeReconcileAudit(execution, workspaceId, oldStatus, newStatus, fi.id);
  }

  // ── Audit helpers ─────────────────────────────────────────────────────────

  private async writeReconcileAudit(
    execution: Execution,
    workspaceId: string,
    fromStatus: string,
    toStatus: string,
    fabricInstanceId: string,
  ): Promise<void> {
    const entry: AuditEntry = {
      id: uuidv4(),
      workspaceId,
      jobId: execution.jobId,
      action: 'sync.reconcile',
      actor: 'SyncService',
      timestamp: new Date().toISOString(),
      details: { executionId: execution.id, fromStatus, toStatus, fabricInstanceId },
    };
    await this.cosmosService.createAuditEntry(entry).catch((err) =>
      logger.error('SyncService: failed to write reconcile audit entry:', err),
    );
  }

  private async writeOrphanAudit(
    fi: FabricJobInstance,
    workspaceId: string,
    itemId: string,
  ): Promise<void> {
    const entry: AuditEntry = {
      id: uuidv4(),
      workspaceId,
      action: 'sync.orphan_detected',
      actor: 'SyncService',
      timestamp: new Date().toISOString(),
      details: {
        fabricInstanceId: fi.id,
        itemId,
        fabricStatus: fi.status,
        startTimeUtc: fi.startTimeUtc,
      },
    };
    await this.cosmosService.createAuditEntry(entry).catch((err) =>
      logger.error('SyncService: failed to write orphan audit entry:', err),
    );
  }

  // ── Error handling / backoff ──────────────────────────────────────────────

  /**
   * Applies exponential backoff for transient Fabric API errors (429 / 5xx).
   * Other errors are logged and swallowed so the polling loop continues.
   */
  async handleError(err: unknown): Promise<void> {
    if (err instanceof FabricApiError && (err.statusCode === 429 || err.statusCode >= 500)) {
      this.backoffMs =
        this.backoffMs === 0 ? BASE_BACKOFF_MS : Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
      logger.warn(
        `SyncService: transient Fabric error (HTTP ${err.statusCode}) — backing off ${this.backoffMs / 1000}s`,
      );
      await new Promise<void>((resolve) => setTimeout(resolve, this.backoffMs));
    } else {
      logger.error('SyncService: reconcile error:', err);
    }
  }
}
