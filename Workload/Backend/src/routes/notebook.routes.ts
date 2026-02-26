import { Router, Request, Response } from 'express';
import { FabricApiService } from '../services/fabric-api.service';
import { CosmosDbService } from '../services/cosmos.service';
import { NotebookWithSchedules } from '../types';

const router = Router();

let fabricService: FabricApiService | null = null;
try {
  fabricService = new FabricApiService();
} catch {
  // Fabric credentials not configured — endpoint will return 503
}

const cosmosService = new CosmosDbService();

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

  if (!fabricService) {
    return res.status(503).json({ error: 'Fabric API credentials are not configured' });
  }

  try {
    // 1. Fetch notebooks from Fabric
    const items = await fabricService.listWorkspaceItems(workspaceId, 'Notebook');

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

export default router;
