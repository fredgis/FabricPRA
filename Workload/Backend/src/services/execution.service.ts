import { v4 as uuidv4 } from 'uuid';
import { Execution } from '../types';
import { CosmosDbService } from './cosmos.service';
import { logger } from './logger';

export class ExecutionService {
  private cosmosService: CosmosDbService;

  constructor() {
    this.cosmosService = new CosmosDbService();
  }

  // ── Callback helpers ─────────────────────────────────────────────────────

  async startExecution(data: {
    jobId: string;
    notebookId?: string;
    scheduleId?: string;
  }): Promise<Execution> {
    // Look up the CopyJob to inherit workspaceId
    const job = await this.cosmosService.getJobById(data.jobId);

    const execution: Execution = {
      id: uuidv4(),
      jobId: data.jobId,
      workspaceId: job?.workspaceId,
      notebookId: data.notebookId,
      scheduleId: data.scheduleId,
      status: 'running',
      startedAt: new Date().toISOString(),
      logs: [`[${new Date().toISOString()}] Execution started`],
    };

    const created = await this.cosmosService.createExecution(execution);
    logger.info(`Execution started: ${created.id} for job ${data.jobId}`);
    return created;
  }

  async endExecution(data: {
    executionId: string;
    summary?: Record<string, unknown>;
    jobId?: string;
  }): Promise<Execution> {
    const execution = await this.cosmosService.getExecutionById(data.executionId);
    if (!execution) {
      throw new Error(`Execution ${data.executionId} not found`);
    }

    const completedAt = new Date().toISOString();
    execution.status = 'completed';
    execution.completedAt = completedAt;
    execution.summary = data.summary;
    execution.durationMs =
      new Date(completedAt).getTime() - new Date(execution.startedAt).getTime();
    execution.logs.push(`[${completedAt}] Execution completed`);

    const updated = await this.cosmosService.updateExecution(execution);
    logger.info(`Execution completed: ${data.executionId}`);
    return updated;
  }

  async errorExecution(data: {
    executionId: string;
    error: string;
    jobId?: string;
  }): Promise<Execution> {
    const execution = await this.cosmosService.getExecutionById(data.executionId);
    if (!execution) {
      throw new Error(`Execution ${data.executionId} not found`);
    }

    const completedAt = new Date().toISOString();
    execution.status = 'failed';
    execution.completedAt = completedAt;
    execution.error = data.error;
    execution.durationMs =
      new Date(completedAt).getTime() - new Date(execution.startedAt).getTime();
    execution.logs.push(`[${completedAt}] Execution failed: ${data.error}`);

    const updated = await this.cosmosService.updateExecution(execution);
    logger.error(`Execution failed: ${data.executionId} — ${data.error}`);
    return updated;
  }

  // ── Query helpers ────────────────────────────────────────────────────────

  async listExecutions(options?: {
    status?: string;
    jobId?: string;
    workspaceId?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Execution[]; total: number }> {
    return this.cosmosService.listAllExecutions(options);
  }

  async getExecution(id: string): Promise<Execution | null> {
    return this.cosmosService.getExecutionById(id);
  }

  async getExecutionLogs(id: string): Promise<string[]> {
    const execution = await this.cosmosService.getExecutionById(id);
    if (!execution) {
      throw new Error(`Execution ${id} not found`);
    }
    return execution.logs;
  }

  // ── Dashboard ────────────────────────────────────────────────────────────

  async getStats(options?: { workspaceId?: string }): Promise<{
    totalExecutions: number;
    successCount: number;
    failureCount: number;
    runningCount: number;
    successRate: number;
    avgDurationMs: number;
  }> {
    const stats = await this.cosmosService.getDashboardStats(options);
    const successRate =
      stats.totalExecutions > 0
        ? Math.round((stats.successCount / stats.totalExecutions) * 10000) / 100
        : 0;
    return { ...stats, successRate };
  }
}
