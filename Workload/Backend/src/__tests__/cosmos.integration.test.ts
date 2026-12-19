import { randomUUID } from 'node:crypto';
import { AzureCliCredential } from '@azure/identity';
import { CosmosClient } from '@azure/cosmos';
import { CosmosDbService } from '../services/cosmos.service';
import { ExecutionService, instanceKey } from '../services/execution.service';
import { FabricApiError, FabricApiService, FabricJobInstance } from '../services/fabric-api.service';
import { SyncService } from '../services/sync.service';

const run = process.env.PRA_COSMOS_INTEGRATION === '1' ? it : it.skip;
run(
  'resumes a two-page job history after 429, with 205 live attempts, a concurrent worker and a scheduled job without callbacks',
  async () => {
    if (process.env.COSMOS_DATABASE_NAME !== 'integration' || !process.env.COSMOS_ENDPOINT)
      throw new Error('Use a dedicated integration database.');
    const client = new CosmosClient({
      endpoint: process.env.COSMOS_ENDPOINT,
      aadCredentials: new AzureCliCredential({ tenantId: process.env.AZURE_TENANT_ID }),
    });
    const db = new CosmosDbService(client, 'integration');
    const workspaceId = randomUUID(),
      book = randomUUID(),
      jobId = randomUUID();
    const start = '2026-01-01T09:00:00.000Z';
    const jobs: FabricJobInstance[] = Array.from({ length: 206 }, (_, i) => ({
      id: randomUUID(),
      itemId: book,
      invokeType: 'Scheduled',
      jobType: 'RunNotebook',
      status: i === 205 ? 'InProgress' : i === 204 ? 'Cancelled' : 'Completed',
      startTimeUtc: start,
      endTimeUtc: i === 205 ? undefined : '2026-01-01T09:04:00.000Z',
    }));
    try {
      await db.createJob({
        id: jobId,
        workspaceId,
        notebookItemId: book,
        status: 'running',
        sourcePaths: [],
        destination: {
          accountName: 'sample',
          containerName: 'backup',
          path: 'pra',
          useManagedIdentity: true,
        },
        progress: { totalFiles: 0, copiedFiles: 0, totalBytes: 0, copiedBytes: 0 },
        createdAt: start,
        updatedAt: start,
        logs: [],
      });
      for (let i = 0; i < 205; i += 12) {
        await Promise.all(
          jobs
            .slice(i, Math.min(i + 12, 205))
            .map((j) =>
              db.createExecution({
                id: instanceKey(workspaceId, book, j.id),
                workspaceId,
                jobId,
                notebookId: book,
                fabricJobInstanceId: j.id,
                status: 'running',
                startedAt: start,
                logs: [],
              })
            )
        );
      }
      const delays: number[] = [];
      const observed: (string | undefined)[] = [];
      const fabric = {
        listWorkspaceItems: async () => [],
        listJobInstances: async (
          ws: string,
          item: string,
          ingest: (rows: FabricJobInstance[], cursor?: string) => Promise<void>,
          cursor?: string
        ) => {
          expect([ws, item]).toEqual([workspaceId, book]);
          observed.push(cursor);
          if (!cursor) {
            await ingest(jobs.slice(0, 103), 'page-2');
            throw new FabricApiError('Throttled', 429, 75000);
          }
          await ingest(jobs.slice(103));
          return [];
        },
      } as unknown as FabricApiService;
      const worker = () =>
        new SyncService(db, fabric, [workspaceId], async (delay) => {
          delays.push(delay);
        });
      const first = worker();
      await Promise.all([first.reconcile(), first.reconcile(), worker().reconcile()]);
      expect(delays).toEqual([75000]);
      await worker().reconcile();
      expect(observed).toEqual([undefined, 'page-2']);
      const page = await db.listAllExecutions({ jobId, workspaceId, limit: 500 });
      expect(page.total).toBe(206);
      expect(new Set(page.items.map((e) => e.fabricJobInstanceId)).size).toBe(206);
      expect(page.items.filter((e) => e.status === 'completed' && e.integrity === 'unverified')).toHaveLength(
        204
      );
      expect(page.items.filter((e) => e.status === 'cancelled')).toHaveLength(1);
      const service = new ExecutionService(db);
      const request = { jobId, notebookId: book, fabricJobInstanceId: jobs[205].id };
      const replay = await service.startExecution(request);
      expect(replay.origin).toBe('scheduled');
      const finish = await service.endExecution({ executionId: replay.id, jobId, summary: { files: 2 } });
      const late = await service.errorExecution({ executionId: replay.id, jobId, error: 'stale' });
      expect(late).toMatchObject({ status: 'completed', summary: finish.summary });
      await expect(db.updateExecution({ ...replay, status: 'running' })).rejects.toMatchObject({ code: 412 });
      expect((await db.listAllExecutions({ jobId, workspaceId, limit: 1 })).total).toBe(206);
      const stats = await service.getStats({ jobId, workspaceId });
      expect(stats.successRate).toBeNull();
    } finally {
      client.dispose();
    }
  },
  300000
);
