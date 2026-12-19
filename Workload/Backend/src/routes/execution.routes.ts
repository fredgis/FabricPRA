import { Router, Request, Response } from 'express';
import { ExecutionService } from '../services/execution.service';
import { CosmosDbService } from '../services/cosmos.service';
import { executionQuery } from '../services/execution-query';

const router = Router();
const cosmosService = new CosmosDbService();
const executionService = new ExecutionService(cosmosService);

// GET /api/executions — Paginated and filterable execution history
router.get('/', async (req: Request, res: Response) => {
  try {
    let query;
    try {
      query = executionQuery(req.query);
    } catch {
      return res.status(400).json({ error: 'Invalid execution filter', code: 'invalid_filter' });
    }
    const result = await executionService.listExecutions(query);

    // Enrich executions with notebookName from linked CopyJobs
    const uniqueJobIds = [...new Set(result.items.filter((e) => !e.notebookName).map((e) => e.jobId))];
    const jobMap = new Map<string, { notebookName?: string }>();
    await Promise.all(
      uniqueJobIds.map(async (jid) => {
        try {
          const job = await cosmosService.getJobById(jid);
          if (job) jobMap.set(jid, { notebookName: job.notebookName });
        } catch {
          /* ignore */
        }
      })
    );

    const enrichedItems = result.items.map((exec) => ({
      ...exec,
      notebookName: exec.notebookName ?? jobMap.get(exec.jobId)?.notebookName,
    }));

    res.json({ items: enrichedItems, total: result.total });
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
