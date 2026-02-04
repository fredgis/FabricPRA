import { v4 as uuidv4 } from 'uuid';
import { CopyJob, AzureStorageConfig } from '../types';
import { StorageService } from './storage.service';
import { logger } from './logger';

export class JobService {
  private jobs: Map<string, CopyJob> = new Map();
  private storageService: StorageService;

  constructor() {
    this.storageService = new StorageService();
  }

  createJob(sourcePaths: string[], destination: AzureStorageConfig): CopyJob {
    const job: CopyJob = {
      id: uuidv4(),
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
    };

    this.jobs.set(job.id, job);
    logger.info(`Created job ${job.id} for ${sourcePaths.length} path(s)`);

    // Start execution asynchronously
    this.executeJob(job.id);

    return job;
  }

  getJobs(): CopyJob[] {
    return Array.from(this.jobs.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  getJob(id: string): CopyJob | undefined {
    return this.jobs.get(id);
  }

  async retryJob(id: string): Promise<CopyJob> {
    const job = this.jobs.get(id);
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

    this.jobs.set(id, job);

    // Restart execution
    this.executeJob(id);

    return job;
  }

  private async executeJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) {
      logger.error(`Job ${jobId} not found for execution`);
      return;
    }

    try {
      job.status = 'running';
      job.updatedAt = new Date().toISOString();
      job.logs.push(`[${new Date().toISOString()}] Job execution started`);
      this.jobs.set(jobId, job);

      logger.info(`Executing job ${jobId}`);

      await this.storageService.copyFiles(
        job.destination,
        job.sourcePaths,
        (fileIndex, bytesUploaded) => {
          const currentJob = this.jobs.get(jobId);
          if (currentJob) {
            currentJob.progress.copiedFiles = fileIndex + 1;
            currentJob.progress.copiedBytes += bytesUploaded;
            currentJob.updatedAt = new Date().toISOString();
            this.jobs.set(jobId, currentJob);
          }
        }
      );

      // Mark as completed
      job.status = 'completed';
      job.progress.copiedFiles = job.progress.totalFiles;
      job.updatedAt = new Date().toISOString();
      job.logs.push(`[${new Date().toISOString()}] Job completed successfully`);
      this.jobs.set(jobId, job);

      logger.info(`Job ${jobId} completed successfully`);
    } catch (error) {
      logger.error(`Job ${jobId} failed:`, error);

      job.status = 'failed';
      job.error = error instanceof Error ? error.message : 'Unknown error';
      job.updatedAt = new Date().toISOString();
      job.logs.push(`[${new Date().toISOString()}] Job failed: ${job.error}`);
      this.jobs.set(jobId, job);
    }
  }
}
