import { Router, Request, Response } from 'express';
import { FabricApiService } from '../services/fabric-api.service';
import { CosmosDbService } from '../services/cosmos.service';
import { NotebookWithSchedules, RecurrenceConfig } from '../types';

const router = Router();

let fabricService: FabricApiService | null = null;
try {
  fabricService = new FabricApiService();
} catch {
  // Fabric credentials not configured — endpoint will return 503
}

const cosmosService = new CosmosDbService();

function requireFabric(res: Response): boolean {
  if (!fabricService) {
    res.status(503).json({ error: 'Fabric API credentials are not configured' });
    return false;
  }
  return true;
}

/**
 * GET /api/notebooks?workspaceId=xxx
 *
 * Lists notebooks in a Fabric workspace with their Fabric schedules and
 * optionally cross-references with CosmosDB jobs via notebookItemId.
 */
router.get('/', async (req: Request, res: Response) => {
  const workspaceId = req.query.workspaceId as string | undefined;

  if (!workspaceId) {
    return res.status(400).json({ error: 'workspaceId query parameter is required' });
  }

  if (!requireFabric(res)) return;

  try {
    // 1. Fetch notebooks from Fabric
    const items = await fabricService!.listWorkspaceItems(workspaceId, 'Notebook');

    // 2. For each notebook, fetch schedules in parallel
    const schedulesResults = await Promise.all(
      items.map((item) => fabricService!.listItemSchedules(workspaceId, item.id)),
    );

    // 3. Cross-reference with CosmosDB jobs
    const jobsResults = await Promise.all(
      items.map((item) => cosmosService.listJobsByNotebookItemId(item.id)),
    );

    // 4. Build response
    const notebooks: NotebookWithSchedules[] = items.map((item, idx) => {
      const jobs = jobsResults[idx];
      const linkedJob = jobs.length > 0
        // Pick the most recently created job (query is ordered by createdAt DESC)
        ? { id: jobs[0].id, status: jobs[0].status }
        : undefined;

      return {
        notebookId: item.id,
        displayName: item.displayName,
        fabricSchedules: schedulesResults[idx],
        ...(linkedJob ? { linkedJob } : {}),
      };
    });

    return res.json({ notebooks });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list notebooks';
    return res.status(500).json({ error: message });
  }
});

/**
 * POST /api/notebooks/:workspaceId/:notebookId/schedules
 *
 * Creates a Fabric schedule for the given notebook item.
 */
router.post('/:workspaceId/:notebookId/schedules', async (req: Request, res: Response) => {
  const { workspaceId, notebookId } = req.params;
  const { recurrence, enabled = true } = req.body as {
    recurrence: RecurrenceConfig;
    enabled?: boolean;
  };

  if (!recurrence) {
    return res.status(400).json({ error: 'recurrence is required' });
  }

  if (!requireFabric(res)) return;

  try {
    const scheduleId = await fabricService!.createSchedule(workspaceId, notebookId, recurrence, enabled);
    return res.status(201).json({ id: scheduleId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create schedule';
    return res.status(500).json({ error: message });
  }
});

/**
 * PATCH /api/notebooks/:workspaceId/:notebookId/schedules/:scheduleId
 *
 * Updates a Fabric schedule (enabled flag and/or recurrence).
 */
router.patch('/:workspaceId/:notebookId/schedules/:scheduleId', async (req: Request, res: Response) => {
  const { workspaceId, notebookId, scheduleId } = req.params;
  const { recurrence, enabled } = req.body as {
    recurrence?: Partial<RecurrenceConfig>;
    enabled?: boolean;
  };

  if (!requireFabric(res)) return;

  try {
    await fabricService!.updateSchedule(workspaceId, notebookId, scheduleId, recurrence, enabled);
    return res.json({ id: scheduleId, updated: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update schedule';
    return res.status(500).json({ error: message });
  }
});

/**
 * DELETE /api/notebooks/:workspaceId/:notebookId/schedules/:scheduleId
 *
 * Deletes a Fabric schedule.
 */
router.delete('/:workspaceId/:notebookId/schedules/:scheduleId', async (req: Request, res: Response) => {
  const { workspaceId, notebookId, scheduleId } = req.params;

  if (!requireFabric(res)) return;

  try {
    await fabricService!.deleteSchedule(workspaceId, notebookId, scheduleId);
    return res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete schedule';
    return res.status(500).json({ error: message });
  }
});

/**
 * POST /api/notebooks/:workspaceId/:notebookId/run
 *
 * Triggers an immediate run of the given notebook.
 */
router.post('/:workspaceId/:notebookId/run', async (req: Request, res: Response) => {
  const { workspaceId, notebookId } = req.params;

  if (!requireFabric(res)) return;

  try {
    const jobInstanceId = await fabricService!.triggerRunNow(workspaceId, notebookId);
    return res.json({ jobInstanceId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to trigger run';
    return res.status(500).json({ error: message });
  }
});

export default router;
