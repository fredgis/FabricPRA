import { Router, Request, Response } from 'express';
import { ExecutionService } from '../services/execution.service';
import { authenticateCallback } from '../middleware/auth';

const router = Router();
const executionService = new ExecutionService();

// All callback routes require authentication
router.use(authenticateCallback);

// POST /api/callbacks/execution-start
router.post('/execution-start', async (req: Request, res: Response) => {
  try {
    const { jobId, notebookId, scheduleId, fabricJobInstanceId } = req.body;

    if (!jobId) {
      return res.status(400).json({ error: 'jobId is required' });
    }

    const execution = await executionService.startExecution({
      jobId,
      notebookId,
      scheduleId,
      fabricJobInstanceId,
    });
    res.status(201).json(execution);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start execution';
    res.status(500).json({ error: message });
  }
});

// POST /api/callbacks/execution-end
router.post('/execution-end', async (req: Request, res: Response) => {
  try {
    const { executionId, summary, jobId } = req.body;

    if (!executionId) {
      return res.status(400).json({ error: 'executionId is required' });
    }

    const execution = await executionService.endExecution({ executionId, summary, jobId });
    res.json(execution);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to end execution';
    const status = message.includes('not found') ? 404 : 500;
    res.status(status).json({ error: message });
  }
});

// POST /api/callbacks/execution-error
router.post('/execution-error', async (req: Request, res: Response) => {
  try {
    const { executionId, error: errorMessage, jobId } = req.body;

    if (!executionId || !errorMessage) {
      return res.status(400).json({ error: 'executionId and error are required' });
    }

    const execution = await executionService.errorExecution({
      executionId,
      error: errorMessage,
      jobId,
    });
    res.json(execution);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to report error';
    const status = message.includes('not found') ? 404 : 500;
    res.status(status).json({ error: message });
  }
});

export default router;
