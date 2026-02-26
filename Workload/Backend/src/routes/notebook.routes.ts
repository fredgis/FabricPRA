import { Router, Request, Response } from 'express';
import { CosmosDbService } from '../services/cosmos.service';
import { NotebookWithSchedules } from '../types';

const router = Router();
const cosmosService = new CosmosDbService();

/**
 * GET /api/notebooks?workspaceId=xxx
 *
 * Lists deployed notebooks from CosmosDB jobs that have a notebookItemId.
 * No Fabric API credentials needed — data comes from stored job records.
 */
router.get('/', async (req: Request, res: Response) => {
  const workspaceId = req.query.workspaceId as string | undefined;

  if (!workspaceId) {
    return res.status(400).json({ error: 'workspaceId query parameter is required' });
  }

  try {
    const jobs = await cosmosService.listJobs(workspaceId);

    // Filter jobs that have a notebookItemId and deduplicate by notebookItemId
    const notebookMap = new Map<string, NotebookWithSchedules>();
    for (const job of jobs) {
      if (!job.notebookItemId) continue;
      if (notebookMap.has(job.notebookItemId)) continue;
      notebookMap.set(job.notebookItemId, {
        notebookId: job.notebookItemId,
        displayName: job.notebookName || `Notebook ${job.notebookItemId.substring(0, 8)}`,
        fabricSchedules: [],
        linkedJob: { id: job.id, status: job.status },
      });
    }

    // Cross-reference with schedules stored in CosmosDB
    const schedules = await cosmosService.listSchedules(workspaceId);
    for (const schedule of schedules) {
      if (!schedule.notebookId) continue;
      const notebook = notebookMap.get(schedule.notebookId);
      if (notebook) {
        notebook.fabricSchedules.push({
          id: schedule.id,
          enabled: schedule.enabled,
          configuration: schedule.recurrence as unknown as Record<string, unknown>,
          nextRunTime: schedule.nextRunAt,
        });
      }
    }

    return res.json({ notebooks: Array.from(notebookMap.values()) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list notebooks';
    return res.status(500).json({ error: message });
  }
});

export default router;
