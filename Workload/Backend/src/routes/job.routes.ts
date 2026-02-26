import { Router, Request, Response } from 'express';
import { JobService } from '../services/job.service';
import { AzureStorageConfig } from '../types';

const router = Router();
const jobService = new JobService();

router.post('/', async (req: Request, res: Response) => {
  try {
    const { sourcePaths, destination, workspaceId } = req.body as {
      sourcePaths: string[];
      destination: AzureStorageConfig;
      workspaceId?: string;
    };

    if (!sourcePaths || !Array.isArray(sourcePaths) || sourcePaths.length === 0) {
      return res.status(400).json({ error: 'sourcePaths is required and must be a non-empty array' });
    }

    if (!destination || !destination.accountName || !destination.containerName) {
      return res.status(400).json({ error: 'destination configuration is required' });
    }

    const job = await jobService.createJob(sourcePaths, destination, workspaceId);
    res.status(201).json(job);
  } catch (error) {
    console.error('Error creating job:', error);
    res.status(500).json({ error: 'Failed to create job' });
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const workspaceId = req.query.workspaceId as string | undefined;
    const jobs = await jobService.getJobs(workspaceId);
    res.json(jobs);
  } catch (error) {
    console.error('Error fetching jobs:', error);
    res.status(500).json({ error: 'Failed to fetch jobs' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const job = await jobService.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json(job);
  } catch (error) {
    console.error('Error fetching job:', error);
    res.status(500).json({ error: 'Failed to fetch job' });
  }
});

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { notebookItemId, notebookName } = req.body;
    const job = await jobService.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    if (notebookItemId !== undefined) job.notebookItemId = notebookItemId;
    if (notebookName !== undefined) job.notebookName = notebookName;
    job.updatedAt = new Date().toISOString();
    const updated = await jobService.updateJob(job);
    res.json(updated);
  } catch (error) {
    console.error('Error updating job:', error);
    res.status(500).json({ error: 'Failed to update job' });
  }
});

router.post('/:id/retry', async (req: Request, res: Response) => {
  try {
    const job = await jobService.retryJob(req.params.id);
    res.json(job);
  } catch (error) {
    console.error('Error retrying job:', error);
    const message = error instanceof Error ? error.message : 'Failed to retry job';
    res.status(400).json({ error: message });
  }
});

export default router;
