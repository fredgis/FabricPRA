import { CosmosClient, Database, Container } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import { CopyJob, Schedule, Execution, AuditEntry, ExecutionQuery } from '../types';
import { executionFilter } from './execution-query';
import { logger } from './logger';

const DATABASE_NAME = process.env.COSMOS_DATABASE_NAME || 'pra-workload';
let sharedClient: CosmosClient | undefined;
export interface Cursor {
  id: string;
  workspaceId: string;
  _etag?: string;
  owner: string;
  expires: number;
  continuation?: string;
  kind: 'sync-cursor';
}
export const conflict = (error: unknown) => [409, 412].includes(Number((error as { code?: number })?.code));
export function disposeCosmos() {
  sharedClient?.dispose();
  sharedClient = undefined;
}

const CONTAINERS = {
  jobs: { id: 'jobs', partitionKey: '/workspaceId' },
  schedules: { id: 'schedules', partitionKey: '/workspaceId' },
  executions: { id: 'executions', partitionKey: '/jobId', defaultTtl: 7776000 /* 90 days */ },
  auditLog: { id: 'audit-log', partitionKey: '/workspaceId' },
} as const;

export class CosmosDbService {
  private client: CosmosClient;
  private database: Database | null = null;
  private containers: Record<string, Container> = {};
  private initPromise: Promise<void> | null = null;

  constructor(
    client?: CosmosClient,
    private readonly databaseId = DATABASE_NAME
  ) {
    if (client) {
      this.client = client;
      return;
    }
    const endpoint = process.env.COSMOS_ENDPOINT;
    if (!endpoint) {
      throw new Error('COSMOS_ENDPOINT environment variable is required');
    }

    this.client = sharedClient ??= new CosmosClient({
      endpoint,
      aadCredentials: new DefaultAzureCredential(),
    });
  }

  private async initialize(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this._initialize().catch((err) => {
      // Clear the cached promise so the next call retries
      this.initPromise = null;
      throw err;
    });
    return this.initPromise;
  }

  private async _initialize(): Promise<void> {
    // RBAC data-plane identities use containers provisioned through ARM, not account keys.
    this.database = this.client.database(this.databaseId);
    for (const config of Object.values(CONTAINERS)) {
      this.containers[config.id] = this.database.container(config.id);
    }
  }

  private async getContainer(name: string): Promise<Container> {
    await this.initialize();
    return this.containers[name];
  }

  // ── Jobs ──────────────────────────────────────────────────────────────────

  async createJob(job: CopyJob): Promise<CopyJob> {
    const container = await this.getContainer('jobs');
    const { resource } = await container.items.create<CopyJob>(job);
    return resource as CopyJob;
  }

  async getJob(id: string, workspaceId: string): Promise<CopyJob | null> {
    const container = await this.getContainer('jobs');
    const { resource } = await container.item(id, workspaceId).read<CopyJob>();
    return resource ?? null;
  }

  async getJobById(id: string): Promise<CopyJob | null> {
    const container = await this.getContainer('jobs');
    const query = {
      query: 'SELECT * FROM c WHERE c.id = @id',
      parameters: [{ name: '@id', value: id }],
    };
    const { resources } = await container.items.query<CopyJob>(query).fetchAll();
    return resources[0] ?? null;
  }

  async listJobs(workspaceId?: string): Promise<CopyJob[]> {
    const container = await this.getContainer('jobs');
    const query = workspaceId
      ? {
          query: 'SELECT * FROM c WHERE c.workspaceId = @workspaceId ORDER BY c.createdAt DESC',
          parameters: [{ name: '@workspaceId', value: workspaceId }],
        }
      : { query: 'SELECT * FROM c ORDER BY c.createdAt DESC' };
    const pages = container.items.query<CopyJob>(query, {
      ...(workspaceId ? { partitionKey: workspaceId } : {}),
      maxItemCount: 100,
    });
    const jobs: CopyJob[] = [];
    while (pages.hasMoreResults()) {
      const page = await pages.fetchNext();
      jobs.push(...page.resources);
      logger.info('Jobs page', { count: page.resources.length, ru: page.requestCharge });
    }
    return jobs;
  }

  async getJobByCallbackToken(token: string): Promise<CopyJob | null> {
    const container = await this.getContainer('jobs');
    const query = {
      query: 'SELECT * FROM c WHERE c.callbackToken = @token',
      parameters: [{ name: '@token', value: token }],
    };
    const { resources } = await container.items.query<CopyJob>(query).fetchAll();
    return resources[0] ?? null;
  }

  async updateJob(job: CopyJob): Promise<CopyJob> {
    const container = await this.getContainer('jobs');
    const { resource } = await container.items.upsert<CopyJob>(job);
    return resource as CopyJob;
  }

  async listJobsByNotebookItemId(notebookItemId: string): Promise<CopyJob[]> {
    const container = await this.getContainer('jobs');
    const query = {
      query: 'SELECT * FROM c WHERE c.notebookItemId = @notebookItemId ORDER BY c.createdAt DESC',
      parameters: [{ name: '@notebookItemId', value: notebookItemId }],
    };
    const { resources } = await container.items.query<CopyJob>(query).fetchAll();
    return resources;
  }

  // ── Schedules ─────────────────────────────────────────────────────────────

  async createSchedule(schedule: Schedule): Promise<Schedule> {
    const container = await this.getContainer('schedules');
    const { resource } = await container.items.create<Schedule>(schedule);
    return resource as Schedule;
  }

  async getSchedule(id: string, workspaceId: string): Promise<Schedule | null> {
    const container = await this.getContainer('schedules');
    const { resource } = await container.item(id, workspaceId).read<Schedule>();
    return resource ?? null;
  }

  async listSchedules(workspaceId?: string): Promise<Schedule[]> {
    const container = await this.getContainer('schedules');
    const query = workspaceId
      ? {
          query: 'SELECT * FROM c WHERE c.workspaceId = @workspaceId',
          parameters: [{ name: '@workspaceId', value: workspaceId }],
        }
      : { query: 'SELECT * FROM c' };
    const { resources } = await container.items.query<Schedule>(query).fetchAll();
    return resources;
  }

  async getScheduleById(id: string): Promise<Schedule | null> {
    const container = await this.getContainer('schedules');
    const query = {
      query: 'SELECT * FROM c WHERE c.id = @id',
      parameters: [{ name: '@id', value: id }],
    };
    const { resources } = await container.items.query<Schedule>(query).fetchAll();
    return resources[0] ?? null;
  }

  async updateSchedule(schedule: Schedule): Promise<Schedule> {
    const container = await this.getContainer('schedules');
    const { resource } = await container.items.upsert<Schedule>(schedule);
    return resource as Schedule;
  }

  async deleteSchedule(id: string, workspaceId: string): Promise<void> {
    const container = await this.getContainer('schedules');
    await container.item(id, workspaceId).delete();
  }

  // ── Executions ────────────────────────────────────────────────────────────

  async createExecution(execution: Execution): Promise<Execution> {
    const container = await this.getContainer('executions');
    const { resource } = await container.items.create<Execution>(execution);
    return resource as Execution;
  }

  async getExecution(id: string, jobId: string): Promise<Execution | null> {
    const container = await this.getContainer('executions');
    const { resource } = await container.item(id, jobId).read<Execution>();
    return resource ?? null;
  }

  async getExecutionById(id: string): Promise<Execution | null> {
    const container = await this.getContainer('executions');
    const query = {
      query: 'SELECT * FROM c WHERE c.id = @id',
      parameters: [{ name: '@id', value: id }],
    };
    const { resources } = await container.items.query<Execution>(query).fetchAll();
    return resources[0] ?? null;
  }

  async listExecutions(jobId: string): Promise<Execution[]> {
    const container = await this.getContainer('executions');
    const { resources } = await container.items
      .query<Execution>({
        query: 'SELECT * FROM c WHERE c.jobId = @jobId ORDER BY c.startedAt DESC',
        parameters: [{ name: '@jobId', value: jobId }],
      })
      .fetchAll();
    return resources;
  }

  async updateExecution(execution: Execution): Promise<Execution> {
    const container = await this.getContainer('executions');
    if (!execution._etag) throw new Error('Execution update requires a current revision.');
    const { resource } = await container.item(execution.id, execution.jobId).replace<Execution>(execution, {
      accessCondition: { type: 'IfMatch', condition: execution._etag },
    });
    return resource as Execution;
  }

  async claim(workspaceId: string, notebookId: string, owner: string): Promise<Cursor | null> {
    const c = await this.getContainer('audit-log');
    const id = `cursor-${notebookId}`;
    const item = c.item(id, workspaceId);
    const old = (await item.read<Cursor>()).resource;
    const now = Date.now();
    if (old && old.expires > now) return null;
    const next: Cursor = {
      id,
      workspaceId,
      owner,
      expires: now + 120000,
      kind: 'sync-cursor',
      continuation: old?.continuation,
    };
    try {
      const result = old
        ? await item.replace<Cursor>(next, { accessCondition: { type: 'IfMatch', condition: old._etag } })
        : await c.items.create<Cursor>(next);
      return result.resource!;
    } catch (e) {
      if (conflict(e)) return null;
      throw e;
    }
  }

  async checkpoint(cursor: Cursor, continuation?: string, release = false): Promise<Cursor> {
    const c = await this.getContainer('audit-log');
    if (!cursor._etag) throw new Error('Missing lease revision');
    const next = { ...cursor, continuation, expires: release ? 0 : Date.now() + 120000 };
    const result = await c
      .item(cursor.id, cursor.workspaceId)
      .replace<Cursor>(next, { accessCondition: { type: 'IfMatch', condition: cursor._etag } });
    return result.resource!;
  }

  // ── Audit Log ─────────────────────────────────────────────────────────────

  async createAuditEntry(entry: AuditEntry): Promise<AuditEntry> {
    const container = await this.getContainer('audit-log');
    const { resource } = await container.items.create<AuditEntry>(entry);
    return resource as AuditEntry;
  }

  async listAuditEntries(workspaceId: string): Promise<AuditEntry[]> {
    const container = await this.getContainer('audit-log');
    const { resources } = await container.items
      .query<AuditEntry>({
        query:
          'SELECT * FROM c WHERE c.workspaceId = @workspaceId AND IS_DEFINED(c.action) ORDER BY c.timestamp DESC',
        parameters: [{ name: '@workspaceId', value: workspaceId }],
      })
      .fetchAll();
    return resources;
  }

  // ── Paginated Executions ─────────────────────────────────────────────────

  async listAllExecutions(options?: ExecutionQuery): Promise<{ items: Execution[]; total: number }> {
    const container = await this.getContainer('executions');
    const { where, parameters } = executionFilter(options);
    const scope = options?.jobId ? { partitionKey: options.jobId } : {};

    // Count query
    const countQuery = { query: `SELECT VALUE COUNT(1) FROM c${where}`, parameters };
    const { resources: countRes, requestCharge: countRU } = await container.items
      .query<number>(countQuery, scope)
      .fetchAll();
    const total = countRes[0] ?? 0;

    // Data query with pagination
    const limit = options?.limit ?? 20;
    const offset = options?.offset ?? 0;
    const dataQuery = {
      query: `SELECT * FROM c${where} ORDER BY c.startedAt DESC, c.id ASC OFFSET @offset LIMIT @limit`,
      parameters: [...parameters, { name: '@offset', value: offset }, { name: '@limit', value: limit }],
    };
    const { resources: items, requestCharge: pageRU } = await container.items
      .query<Execution>(dataQuery, scope)
      .fetchAll();
    logger.info('Execution page', { count: items.length, ru: countRU + pageRU });

    return { items, total };
  }

  // ── Dashboard Stats ──────────────────────────────────────────────────────

  async getDashboardStats(options?: ExecutionQuery): Promise<{
    totalExecutions: number;
    successCount: number;
    failureCount: number;
    partialCount: number;
    runningCount: number;
    avgDurationMs: number;
  }> {
    const container = await this.getContainer('executions');

    const { where, parameters } = executionFilter(options);
    const aggregate = async (predicate = '', metric = 'COUNT(1)') => {
      const clause = predicate ? `${where ? ' AND ' : ' WHERE '}${predicate}` : '';
      const result = await container.items
        .query<number>(
          { query: `SELECT VALUE ${metric} FROM c${where}${clause}`, parameters },
          options?.jobId ? { partitionKey: options.jobId } : {}
        )
        .fetchAll();
      return result.resources[0] ?? 0;
    };
    const [totals, successes, failures, partial, running, avgDur] = await Promise.all([
      aggregate(),
      aggregate("c.integrity = 'verified'"),
      aggregate("(c.status='failed' OR c.integrity='failed')"),
      aggregate("c.integrity='partial'"),
      aggregate("c.status IN ('running','queued')"),
      aggregate('IS_DEFINED(c.durationMs)', 'AVG(c.durationMs)'),
    ]);

    return {
      totalExecutions: totals,
      successCount: successes,
      failureCount: failures,
      partialCount: partial,
      runningCount: running,
      avgDurationMs: avgDur,
    };
  }
}
