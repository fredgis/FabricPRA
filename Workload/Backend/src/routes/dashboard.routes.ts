import { Router, Request, Response } from 'express';
import { ExecutionService } from '../services/execution.service';
import { executionQuery } from '../services/execution-query';

const router = Router();
const executionService = new ExecutionService();

// GET /api/dashboard/stats — KPIs
router.get('/stats', async (req: Request, res: Response) => {
  try {
    let query;
    try {
      query = executionQuery(req.query);
    } catch {
      return res.status(400).json({ error: 'Invalid execution filter', code: 'invalid_filter' });
    }
    const stats = await executionService.getStats(query);
    res.json(stats);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get dashboard stats';
    res.status(500).json({ error: message });
  }
});

export default router;
