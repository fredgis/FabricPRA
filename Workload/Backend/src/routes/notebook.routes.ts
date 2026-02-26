import { Router, Request, Response } from 'express';
import { CosmosDbService } from '../services/cosmos.service';
import { FabricApiService, FabricApiError } from '../services/fabric-api.service';
import { NotebookWithSchedules, RecurrenceConfig } from '../types';
import { logger } from '../services/logger';

const router = Router();
const cosmosService = new CosmosDbService();

let fabricApiService: FabricApiService | null = null;
try {
  fabricApiService = new FabricApiService();
} catch {
  logger.warn('FabricApiService not configured — notebook schedule routes will return 503');
}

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

// POST /api/notebooks/:workspaceId/:notebookId/schedules — Create a Fabric schedule on a notebook
router.post('/:workspaceId/:notebookId/schedules', async (req: Request, res: Response) => {
  if (!fabricApiService) {
    return res.status(503).json({ error: 'Fabric API not configured' });
  }

  const { workspaceId, notebookId } = req.params;
  const { recurrence, enabled } = req.body as { recurrence: RecurrenceConfig; enabled?: boolean };

  if (!recurrence) {
    return res.status(400).json({ error: 'recurrence is required' });
  }

  try {
    const fabricScheduleId = await fabricApiService.createSchedule(
      workspaceId,
      notebookId,
      recurrence,
      enabled ?? true,
    );
    res.status(201).json({ id: fabricScheduleId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create schedule';
    res.status(500).json({ error: message });
  }
});

// PATCH /api/notebooks/:workspaceId/:notebookId/schedules/:scheduleId — Update a Fabric schedule
router.patch('/:workspaceId/:notebookId/schedules/:scheduleId', async (req: Request, res: Response) => {
  if (!fabricApiService) {
    return res.status(503).json({ error: 'Fabric API not configured' });
  }

  const { workspaceId, notebookId, scheduleId } = req.params;
  const { recurrence, enabled } = req.body as { recurrence?: Partial<RecurrenceConfig>; enabled?: boolean };

  try {
    await fabricApiService.updateSchedule(workspaceId, notebookId, scheduleId, recurrence, enabled);
    res.json({ id: scheduleId, updated: true });
  } catch (error) {
    if (error instanceof FabricApiError && error.statusCode === 404) {
      return res.status(404).json({ error: 'Fabric schedule not found' });
    }
    const message = error instanceof Error ? error.message : 'Failed to update schedule';
    res.status(500).json({ error: message });
  }
});

// DELETE /api/notebooks/:workspaceId/:notebookId/schedules/:scheduleId — Delete a Fabric schedule
router.delete('/:workspaceId/:notebookId/schedules/:scheduleId', async (req: Request, res: Response) => {
  if (!fabricApiService) {
    return res.status(503).json({ error: 'Fabric API not configured' });
  }

  const { workspaceId, notebookId, scheduleId } = req.params;

  try {
    await fabricApiService.deleteSchedule(workspaceId, notebookId, scheduleId);
    res.status(204).send();
  } catch (error) {
    if (error instanceof FabricApiError && error.statusCode === 404) {
      return res.status(204).send(); // Already gone — idempotent
    }
    const message = error instanceof Error ? error.message : 'Failed to delete schedule';
    res.status(500).json({ error: message });
  }
});

export default router;
