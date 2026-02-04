import { Router, Request, Response } from 'express';
import { JobService } from '../services/job.service';
import { AzureStorageConfig } from '../types';

const router = Router();
const jobService = new JobService();

router.post('/', (req: Request, res: Response) => {
  try {
    const { sourcePaths, destination } = req.body as {
      sourcePaths: string[];
      destination: AzureStorageConfig;
    };

    if (!sourcePaths || !Array.isArray(sourcePaths) || sourcePaths.length === 0) {
      return res.status(400).json({ error: 'sourcePaths is required and must be a non-empty array' });
    }

    if (!destination || !destination.accountName || !destination.containerName) {
      return res.status(400).json({ error: 'destination configuration is required' });
    }

    const job = jobService.createJob(sourcePaths, destination);
    res.status(201).json(job);
  } catch (error) {
    console.error('Error creating job:', error);
    res.status(500).json({ error: 'Failed to create job' });
  }
});

router.get('/', (_req: Request, res: Response) => {
  try {
    const jobs = jobService.getJobs();
    res.json(jobs);
  } catch (error) {
    console.error('Error fetching jobs:', error);
    res.status(500).json({ error: 'Failed to fetch jobs' });
  }
});

router.get('/:id', (req: Request, res: Response) => {
  try {
    const job = jobService.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json(job);
  } catch (error) {
    console.error('Error fetching job:', error);
    res.status(500).json({ error: 'Failed to fetch job' });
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
