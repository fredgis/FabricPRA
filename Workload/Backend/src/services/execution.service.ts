import { v4 as uuidv4 } from 'uuid';
import { Execution, ExecutionQuery } from '../types';
import { CosmosDbService, conflict } from './cosmos.service';
import { createHash } from 'node:crypto';
import { logger } from './logger';

export const instanceKey = (workspace: string, notebook: string, instance: string) =>
  createHash('sha256')
    .update(JSON.stringify([workspace, notebook, instance]))
    .digest('hex');

export class ExecutionService {
  constructor(private readonly cosmosService: CosmosDbService = new CosmosDbService()) {}

  // ── Callback helpers ─────────────────────────────────────────────────────

  async startExecution(data: {
    jobId: string;
    notebookId?: string;
    scheduleId?: string;
    fabricJobInstanceId?: string;
  }): Promise<Execution> {
    // Look up the CopyJob to inherit workspaceId
    const job = await this.cosmosService.getJobById(data.jobId);

    if (job?.notebookItemId && data.notebookId && job.notebookItemId !== data.notebookId)
      throw new Error('Notebook mismatch');
    const notebook = data.notebookId ?? job?.notebookItemId;
    if (data.fabricJobInstanceId && (!job?.workspaceId || !notebook))
      throw new Error('Missing managed notebook');
    const key = data.fabricJobInstanceId
      ? instanceKey(job!.workspaceId, notebook!, data.fabricJobInstanceId)
      : uuidv4();
    const execution: Execution = {
      id: key,
      jobId: data.jobId,
      workspaceId: job?.workspaceId,
      notebookId: notebook,
      fabricJobInstanceId: data.fabricJobInstanceId,
      origin: 'callback',
      integrity: 'unverified',
      scheduleId: data.scheduleId,
      status: 'running',
      startedAt: new Date().toISOString(),
      logs: [`[${new Date().toISOString()}] Execution started`],
    };

    const created = await this.cosmosService.createExecution(execution).catch(async (error) => {
      if (conflict(error) && data.fabricJobInstanceId) {
        const existing = await this.cosmosService.getExecution(key, data.jobId);
        if (existing) return existing;
      }
      throw error;
    });
    logger.info(`Execution started: ${created.id} for job ${data.jobId}`);
    return created;
  }

  async endExecution(data: {
    executionId: string;
    summary?: Record<string, unknown>;
    jobId?: string;
  }): Promise<Execution> {
    const execution = data.jobId
      ? await this.cosmosService.getExecution(data.executionId, data.jobId)
      : await this.cosmosService.getExecutionById(data.executionId);
    if (!execution || (data.jobId && execution.jobId !== data.jobId)) {
      throw new Error(`Execution ${data.executionId} not found`);
    }
    if (!['running', 'queued', 'unknown'].includes(execution.status)) return execution;

    const completedAt = new Date().toISOString();
    execution.status = 'completed';
    execution.completedAt = completedAt;
    execution.summary = data.summary;
    execution.durationMs = new Date(completedAt).getTime() - new Date(execution.startedAt).getTime();
    execution.logs.push(`[${completedAt}] Execution completed`);

    const updated = await this.commit(execution);
    logger.info(`Execution completed: ${data.executionId}`);
    return updated;
  }

  async errorExecution(data: { executionId: string; error: string; jobId?: string }): Promise<Execution> {
    const execution = data.jobId
      ? await this.cosmosService.getExecution(data.executionId, data.jobId)
      : await this.cosmosService.getExecutionById(data.executionId);
    if (!execution || (data.jobId && execution.jobId !== data.jobId)) {
      throw new Error(`Execution ${data.executionId} not found`);
    }
    if (!['running', 'queued', 'unknown'].includes(execution.status)) return execution;

    const completedAt = new Date().toISOString();
    execution.status = 'failed';
    execution.completedAt = completedAt;
    execution.error = data.error;
    execution.durationMs = new Date(completedAt).getTime() - new Date(execution.startedAt).getTime();
    execution.logs.push(`[${completedAt}] Execution failed: ${data.error}`);

    const updated = await this.commit(execution);
    logger.error(`Execution failed: ${data.executionId} — ${data.error}`);
    return updated;
  }

  // ── Query helpers ────────────────────────────────────────────────────────

  private async commit(execution: Execution) {
    try {
      return await this.cosmosService.updateExecution(execution);
    } catch (e) {
      if (conflict(e)) {
        const saved = await this.cosmosService.getExecution(execution.id, execution.jobId);
        if (saved && !['running', 'queued', 'unknown'].includes(saved.status)) return saved;
      }
      throw e;
    }
  }

  async listExecutions(options?: ExecutionQuery): Promise<{ items: Execution[]; total: number }> {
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

  async getStats(options?: ExecutionQuery): Promise<{
    totalExecutions: number;
    successCount: number;
    failureCount: number;
    runningCount: number;
    successRate: number | null;
    avgDurationMs: number;
  }> {
    const stats = await this.cosmosService.getDashboardStats(options);
    const finished = stats.successCount + stats.failureCount + (stats.partialCount ?? 0);
    const successRate = finished ? Math.round((stats.successCount / finished) * 1000) / 10 : null;
    return { ...stats, successRate };
  }
}
