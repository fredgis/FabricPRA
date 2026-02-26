import { v4 as uuidv4 } from 'uuid';
import { CopyJob, AzureStorageConfig } from '../types';
import { StorageService } from './storage.service';
import { CosmosDbService } from './cosmos.service';
import { logger } from './logger';

const DEFAULT_WORKSPACE_ID = process.env.DEFAULT_WORKSPACE_ID || 'default';

export class JobService {
  private storageService: StorageService;
  private cosmosService: CosmosDbService;

  constructor() {
    this.storageService = new StorageService();
    this.cosmosService = new CosmosDbService();
  }

  async createJob(sourcePaths: string[], destination: AzureStorageConfig, workspaceId?: string): Promise<CopyJob> {
    const job: CopyJob = {
      id: uuidv4(),
      workspaceId: workspaceId || DEFAULT_WORKSPACE_ID,
      status: 'queued',
      sourcePaths,
      destination,
      progress: {
        totalFiles: sourcePaths.length,
        copiedFiles: 0,
        totalBytes: sourcePaths.length * 1024, // Mock estimate
        copiedBytes: 0,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      logs: [],
      callbackToken: uuidv4(),
    };

    const created = await this.cosmosService.createJob(job);
    logger.info(`Created job ${created.id} for ${sourcePaths.length} path(s)`);

    // Start execution asynchronously
    this.executeJob(created.id, created.workspaceId);

    return created;
  }

  async getJobs(workspaceId?: string): Promise<CopyJob[]> {
    return this.cosmosService.listJobs(workspaceId);
  }

  async getJob(id: string): Promise<CopyJob | null> {
    return this.cosmosService.getJobById(id);
  }

  async updateJob(job: CopyJob): Promise<CopyJob> {
    return this.cosmosService.updateJob(job);
  }

  async retryJob(id: string): Promise<CopyJob> {
    const job = await this.cosmosService.getJobById(id);
    if (!job) {
      throw new Error(`Job ${id} not found`);
    }

    if (job.status !== 'failed') {
      throw new Error(`Job ${id} is not in failed state`);
    }

    // Reset job state
    job.status = 'queued';
    job.progress.copiedFiles = 0;
    job.progress.copiedBytes = 0;
    job.updatedAt = new Date().toISOString();
    job.error = undefined;
    job.logs.push(`[${new Date().toISOString()}] Job retried`);

    const updated = await this.cosmosService.updateJob(job);

    // Restart execution
    this.executeJob(updated.id, updated.workspaceId);

    return updated;
  }

  private async executeJob(jobId: string, workspaceId: string): Promise<void> {
    let job = await this.cosmosService.getJob(jobId, workspaceId);
    if (!job) {
      logger.error(`Job ${jobId} not found for execution`);
      return;
    }

    try {
      job.status = 'running';
      job.updatedAt = new Date().toISOString();
      job.logs.push(`[${new Date().toISOString()}] Job execution started`);
      job = await this.cosmosService.updateJob(job);

      logger.info(`Executing job ${jobId}`);

      await this.storageService.copyFiles(
        job.destination,
        job.sourcePaths,
        async (fileIndex, bytesUploaded) => {
          const currentJob = await this.cosmosService.getJob(jobId, workspaceId);
          if (currentJob) {
            currentJob.progress.copiedFiles = fileIndex + 1;
            currentJob.progress.copiedBytes += bytesUploaded;
            currentJob.updatedAt = new Date().toISOString();
            await this.cosmosService.updateJob(currentJob);
          }
        }
      );

      // Mark as completed
      job.status = 'completed';
      job.progress.copiedFiles = job.progress.totalFiles;
      job.updatedAt = new Date().toISOString();
      job.logs.push(`[${new Date().toISOString()}] Job completed successfully`);
      await this.cosmosService.updateJob(job);

      logger.info(`Job ${jobId} completed successfully`);
    } catch (error) {
      logger.error(`Job ${jobId} failed:`, error);

      const failedJob = await this.cosmosService.getJob(jobId, workspaceId);
      if (failedJob) {
        failedJob.status = 'failed';
        failedJob.error = error instanceof Error ? error.message : 'Unknown error';
        failedJob.updatedAt = new Date().toISOString();
        failedJob.logs.push(`[${new Date().toISOString()}] Job failed: ${failedJob.error}`);
        await this.cosmosService.updateJob(failedJob);
      }
    }
  }
}
