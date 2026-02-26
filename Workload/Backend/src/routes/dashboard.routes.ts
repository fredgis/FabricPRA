import { Router, Request, Response } from 'express';
import { ExecutionService } from '../services/execution.service';

const router = Router();
const executionService = new ExecutionService();

// GET /api/dashboard/stats — KPIs
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const workspaceId = req.query.workspaceId as string | undefined;
    const stats = await executionService.getStats({ workspaceId });
    res.json(stats);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get dashboard stats';
    res.status(500).json({ error: message });
  }
});

export default router;
