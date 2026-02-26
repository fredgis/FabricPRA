import { CosmosClient, Database, Container } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import { CopyJob, Schedule, Execution, AuditEntry } from '../types';
import { logger } from './logger';

const DATABASE_NAME = process.env.COSMOS_DATABASE_NAME || 'pra-workload';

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

  constructor() {
    const endpoint = process.env.COSMOS_ENDPOINT;
    if (!endpoint) {
      throw new Error('COSMOS_ENDPOINT environment variable is required');
    }

    // Always use Managed Identity (DefaultAzureCredential)
    const credential = new DefaultAzureCredential();
    this.client = new CosmosClient({ endpoint, aadCredentials: credential });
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
    logger.info(`Initializing CosmosDB database: ${DATABASE_NAME}`);

    const { database } = await this.client.databases.createIfNotExists({ id: DATABASE_NAME });
    this.database = database;

    for (const config of Object.values(CONTAINERS)) {
      const { container } = await database.containers.createIfNotExists({
        id: config.id,
        partitionKey: { paths: [config.partitionKey] },
        ...(('defaultTtl' in config) ? { defaultTtl: config.defaultTtl } : {}),
      });
      this.containers[config.id] = container;
      logger.info(`Container ready: ${config.id}`);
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
    const { resources } = await container.items.query<CopyJob>(query).fetchAll();
    return resources;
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
    const { resource } = await container.items.upsert<Execution>(execution);
    return resource as Execution;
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
        query: 'SELECT * FROM c WHERE c.workspaceId = @workspaceId ORDER BY c.timestamp DESC',
        parameters: [{ name: '@workspaceId', value: workspaceId }],
      })
      .fetchAll();
    return resources;
  }

  // ── Paginated Executions ─────────────────────────────────────────────────

  async listAllExecutions(options?: {
    status?: string;
    jobId?: string;
    workspaceId?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Execution[]; total: number }> {
    const container = await this.getContainer('executions');

    const conditions: string[] = [];
    const parameters: { name: string; value: string | number }[] = [];

    if (options?.status) {
      conditions.push('c.status = @status');
      parameters.push({ name: '@status', value: options.status });
    }
    if (options?.jobId) {
      conditions.push('c.jobId = @jobId');
      parameters.push({ name: '@jobId', value: options.jobId });
    }
    if (options?.workspaceId) {
      conditions.push('c.workspaceId = @workspaceId');
      parameters.push({ name: '@workspaceId', value: options.workspaceId });
    }

    const where = conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';

    // Count query
    const countQuery = { query: `SELECT VALUE COUNT(1) FROM c${where}`, parameters };
    const { resources: countRes } = await container.items.query<number>(countQuery).fetchAll();
    const total = countRes[0] ?? 0;

    // Data query with pagination
    const limit = options?.limit ?? 20;
    const offset = options?.offset ?? 0;
    const dataQuery = {
      query: `SELECT * FROM c${where} ORDER BY c.startedAt DESC OFFSET @offset LIMIT @limit`,
      parameters: [...parameters, { name: '@offset', value: offset }, { name: '@limit', value: limit }],
    };
    const { resources: items } = await container.items.query<Execution>(dataQuery).fetchAll();

    return { items, total };
  }

  // ── Dashboard Stats ──────────────────────────────────────────────────────

  async getDashboardStats(options?: { workspaceId?: string }): Promise<{
    totalExecutions: number;
    successCount: number;
    failureCount: number;
    runningCount: number;
    avgDurationMs: number;
  }> {
    const container = await this.getContainer('executions');

    const wsParam = options?.workspaceId
      ? [{ name: '@workspaceId', value: options.workspaceId }]
      : [];

    /**
     * Build a WHERE clause that optionally includes a status condition and/or a
     * workspace condition, and optionally restricts to rows where durationMs is defined.
     */
    const buildWhere = (opts: { status?: string; requireDuration?: boolean }): string => {
      const parts: string[] = [];
      if (opts.status) parts.push(`c.status = '${opts.status}'`);
      if (opts.requireDuration) parts.push('IS_DEFINED(c.durationMs)');
      if (options?.workspaceId) parts.push('c.workspaceId = @workspaceId');
      return parts.length > 0 ? ` WHERE ${parts.join(' AND ')}` : '';
    };

    const [totals, successes, failures, running, avgDur] = await Promise.all([
      container.items.query<number>({ query: `SELECT VALUE COUNT(1) FROM c${buildWhere({})}`, parameters: wsParam }).fetchAll(),
      container.items.query<number>({ query: `SELECT VALUE COUNT(1) FROM c${buildWhere({ status: 'completed' })}`, parameters: wsParam }).fetchAll(),
      container.items.query<number>({ query: `SELECT VALUE COUNT(1) FROM c${buildWhere({ status: 'failed' })}`, parameters: wsParam }).fetchAll(),
      container.items.query<number>({ query: `SELECT VALUE COUNT(1) FROM c${buildWhere({ status: 'running' })}`, parameters: wsParam }).fetchAll(),
      container.items.query<number>({ query: `SELECT VALUE AVG(c.durationMs) FROM c${buildWhere({ requireDuration: true })}`, parameters: wsParam }).fetchAll(),
    ]);

    return {
      totalExecutions: totals.resources[0] ?? 0,
      successCount: successes.resources[0] ?? 0,
      failureCount: failures.resources[0] ?? 0,
      runningCount: running.resources[0] ?? 0,
      avgDurationMs: avgDur.resources[0] ?? 0,
    };
  }
}
