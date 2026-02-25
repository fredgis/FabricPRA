import { Router, Request, Response } from 'express';
import { ExecutionService } from '../services/execution.service';

const router = Router();
const executionService = new ExecutionService();

// GET /api/executions — Paginated and filterable execution history
router.get('/', async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const jobId = req.query.jobId as string | undefined;
    const workspaceId = req.query.workspaceId as string | undefined;
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
    const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;

    const result = await executionService.listExecutions({ status, jobId, workspaceId, limit, offset });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list executions';
    res.status(500).json({ error: message });
  }
});

// GET /api/executions/:id — Execution detail
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const execution = await executionService.getExecution(req.params.id);
    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }
    res.json(execution);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get execution';
    res.status(500).json({ error: message });
  }
});

// GET /api/executions/:id/logs — Execution logs
router.get('/:id/logs', async (req: Request, res: Response) => {
  try {
    const logs = await executionService.getExecutionLogs(req.params.id);
    res.json({ executionId: req.params.id, logs });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get execution logs';
    const status = message.includes('not found') ? 404 : 500;
    res.status(status).json({ error: message });
  }
});

export default router;
