// Unit tests for SyncService — status reconciliation and error handling.
// All external I/O (CosmosDB, Fabric API) is mocked.

import { SyncService } from '../services/sync.service';
import { createHash, randomUUID } from 'node:crypto';
import { CosmosDbService } from '../services/cosmos.service';
import { FabricApiService, FabricApiError } from '../services/fabric-api.service';
import { Execution, CopyJob } from '../types';

// ── Mocks ─────────────────────────────────────────────────────────────────────

jest.mock('../services/cosmos.service');

// Keep FabricApiError as the real class so instanceof checks work in SyncService;
// only mock the FabricApiService constructor.
jest.mock('../services/fabric-api.service', () => {
  const actual = jest.requireActual<typeof import('../services/fabric-api.service')>(
    '../services/fabric-api.service'
  );
  return {
    ...actual,
    FabricApiService: jest.fn().mockImplementation(() => ({
      listJobInstances: jest.fn(),
    })),
  };
});

jest.mock('../services/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeExecution(overrides: Partial<Execution> = {}): Execution {
  return {
    id: 'exec-1',
    jobId: 'job-1',
    notebookId: 'notebook-1',
    fabricJobInstanceId: 'fi-1',
    status: 'running',
    startedAt: new Date('2024-01-01T10:00:00Z').toISOString(),
    logs: [],
    ...overrides,
  };
}

function makeJob(overrides: Partial<CopyJob> = {}): CopyJob {
  return {
    id: 'job-1',
    workspaceId: 'ws-1',
    notebookItemId: 'notebook-1',
    status: 'running',
    sourcePaths: [],
    destination: { accountName: 'acc', containerName: 'con', path: '/', useManagedIdentity: true },
    progress: { totalFiles: 0, copiedFiles: 0, totalBytes: 0, copiedBytes: 0 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    logs: [],
    ...overrides,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('SyncService', () => {
  let cosmos: jest.Mocked<CosmosDbService>;
  let fabric: jest.Mocked<FabricApiService>;
  let svc: SyncService;

  beforeEach(() => {
    jest.clearAllMocks();

    // Build typed mocks from the auto-mocked constructors
    cosmos = new (CosmosDbService as jest.MockedClass<
      typeof CosmosDbService
    >)() as jest.Mocked<CosmosDbService>;
    cosmos.claim.mockImplementation(async (workspaceId, id, owner) => ({
      id,
      workspaceId,
      owner,
      expires: Date.now() + 120000,
      kind: 'sync-cursor',
    }));
    cosmos.checkpoint.mockImplementation(async (c, continuation) => ({ ...c, continuation }));
    cosmos.listJobs.mockResolvedValue([]);
    cosmos.getExecution.mockResolvedValue(null);
    cosmos.createExecution.mockImplementation(async (e) => e);
    cosmos.createAuditEntry.mockImplementation(async (e) => e);
    fabric = new (FabricApiService as jest.MockedClass<
      typeof FabricApiService
    >)() as jest.Mocked<FabricApiService>;

    svc = new SyncService(cosmos, fabric);
  });

  // ── isEnabled ─────────────────────────────────────────────────────────────

  describe('isEnabled', () => {
    it('returns true when FabricApiService is available and env var is not false', () => {
      delete process.env.SYNC_POLLING_ENABLED;
      expect(svc.isEnabled).toBe(true);
    });

    it('returns false when SYNC_POLLING_ENABLED=false', () => {
      process.env.SYNC_POLLING_ENABLED = 'false';
      expect(svc.isEnabled).toBe(false);
      delete process.env.SYNC_POLLING_ENABLED;
    });

    it('returns false when FabricApiService is null', () => {
      const svcNoFabric = new SyncService(cosmos, null);
      expect(svcNoFabric.isEnabled).toBe(false);
    });
  });

  // ── start / stop ──────────────────────────────────────────────────────────

  describe('start / stop', () => {
    beforeEach(() => {
      delete process.env.SYNC_POLLING_ENABLED;
      jest.useFakeTimers();
    });

    afterEach(() => {
      svc.stop();
      jest.useRealTimers();
    });

    it('does not start when disabled', () => {
      process.env.SYNC_POLLING_ENABLED = 'false';
      const svcDisabled = new SyncService(cosmos, fabric);
      svcDisabled.start();
      // No timer should fire — reconcile never called
      jest.runAllTimers();
      expect(cosmos.listAllExecutions).not.toHaveBeenCalled();
      delete process.env.SYNC_POLLING_ENABLED;
    });

    it('calls reconcile after the polling interval', async () => {
      process.env.SYNC_POLLING_INTERVAL_MS = '60000';
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [], total: 0 });

      svc.start();
      jest.advanceTimersByTime(60000);
      // Allow microtasks to flush
      await Promise.resolve();

      expect(cosmos.listAllExecutions).toHaveBeenCalledTimes(1);
      delete process.env.SYNC_POLLING_INTERVAL_MS;
    });

    it('stop clears the timer', async () => {
      process.env.SYNC_POLLING_INTERVAL_MS = '60000';
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [], total: 0 });

      svc.start();
      svc.stop();

      jest.advanceTimersByTime(120000);
      await Promise.resolve();

      expect(cosmos.listAllExecutions).not.toHaveBeenCalled();
      delete process.env.SYNC_POLLING_INTERVAL_MS;
    });
  });

  // ── reconcile: no running executions ──────────────────────────────────────

  describe('reconcile', () => {
    it('matches the manifest counters including omissions and never promotes an inconsistent journal', async () => {
      const workspaceId = randomUUID(),
        book = randomUUID(),
        plan = randomUUID(),
        signature = 'a'.repeat(64);
      cosmos.listAllExecutions.mockResolvedValue({ items: [], total: 0 });
      fabric.listWorkspaceItems = jest
        .fn()
        .mockResolvedValue([
          { id: book, workspaceId, displayName: 'Daily', description: `FabricPRA/2 ${plan} ${signature}` },
        ]);
      const when = '2026-03-29T00:00:00.000Z';
      const counts = { bytes: 47, errors: 0, files: 48, omitted: 1, verified: 47 };
      const evidence = (omitted: number) => {
        const payload = {
          asOf: when,
          checks: [
            {
              bytes: 47,
              checkedAt: when,
              errors: 0,
              files: 48,
              ok: false,
              omitted: 1,
              source: 'lake/Files/example',
              verified: 47,
            },
          ],
          format: 'fabricpra/2',
          operation: 'backup',
          plan,
          point: randomUUID(),
          signature,
          totals: { ...counts, omitted },
        };
        const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
        return JSON.stringify({ ...payload, hash });
      };
      fabric.listJobInstances.mockResolvedValue(
        [1, 0].map((n) => ({
          id: randomUUID(),
          itemId: book,
          jobType: 'RunNotebook',
          invokeType: 'Scheduled',
          status: 'Completed',
          startTimeUtc: when,
          endTimeUtc: when,
          exitValue: evidence(n),
        }))
      );
      await new SyncService(cosmos, fabric, [workspaceId]).reconcile();
      const observed = cosmos.createExecution.mock.calls.map(([row]) => row);
      expect(observed[0]).toMatchObject({ integrity: 'partial', summary: counts });
      expect(observed[1].integrity).toBe('unverified');
    });

    it('reports a failed workspace after completing other workspaces without logging provider errors', async () => {
      const first = '00000000-0000-4000-8000-000000000001',
        second = '00000000-0000-4000-8000-000000000002';
      cosmos.listAllExecutions
        .mockRejectedValueOnce(new Error('Private tenant details'))
        .mockResolvedValue({ items: [], total: 0 });
      fabric.listWorkspaceItems = jest.fn().mockResolvedValue([]);
      const worker = new SyncService(cosmos, fabric, [first, second]);
      await expect(worker.reconcile()).rejects.toThrow('1 reconciliation scope failed');
      expect(fabric.listWorkspaceItems).toHaveBeenCalledWith(second);
    });

    it('does nothing when there are no running executions', async () => {
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [], total: 0 });

      await svc.reconcile();

      expect(fabric.listJobInstances).not.toHaveBeenCalled();
      expect(cosmos.updateExecution).not.toHaveBeenCalled();
    });

    it('skips executions without a notebookId or job info', async () => {
      const exec = makeExecution({ notebookId: undefined });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob({ notebookItemId: undefined }));

      await svc.reconcile();

      expect(fabric.listJobInstances).not.toHaveBeenCalled();
    });

    // ── Status reconciliation ──────────────────────────────────────────────

    it('updates execution to "completed" when Fabric reports Completed', async () => {
      const exec = makeExecution();
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        {
          id: 'fi-1',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: new Date('2024-01-01T10:00:30Z').toISOString(), // 30 s after exec start
          endTimeUtc: new Date('2024-01-01T10:05:00Z').toISOString(),
        },
      ]);
      cosmos.updateExecution = jest.fn().mockResolvedValue(exec);
      cosmos.createAuditEntry = jest.fn().mockResolvedValue({});

      await svc.reconcile();

      expect(cosmos.updateExecution).toHaveBeenCalledTimes(1);
      const updated = (cosmos.updateExecution as jest.Mock).mock.calls[0][0] as Execution;
      expect(updated.status).toBe('completed');
      expect(updated.completedAt).toBe(new Date('2024-01-01T10:05:00Z').toISOString());
      expect(updated.durationMs).toBeGreaterThan(0);
    });

    it('updates execution to "failed" and stores error when Fabric reports Failed', async () => {
      const exec = makeExecution({ fabricJobInstanceId: 'fi-2' });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        {
          id: 'fi-2',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Failed',
          startTimeUtc: new Date('2024-01-01T10:00:10Z').toISOString(),
          endTimeUtc: new Date('2024-01-01T10:02:00Z').toISOString(),
          failureReason: { errorCode: 'ERR_001', message: 'Notebook kernel crashed' },
        },
      ]);
      cosmos.updateExecution = jest.fn().mockResolvedValue(exec);
      cosmos.createAuditEntry = jest.fn().mockResolvedValue({});

      await svc.reconcile();

      const updated = (cosmos.updateExecution as jest.Mock).mock.calls[0][0] as Execution;
      expect(updated.status).toBe('failed');
      expect(updated.error).toBe('Notebook kernel crashed');
    });

    it('does NOT update execution when status is already up-to-date', async () => {
      const exec = makeExecution({ status: 'completed' });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        {
          id: 'fi-3',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: new Date('2024-01-01T10:00:30Z').toISOString(),
        },
      ]);

      await svc.reconcile();

      // Note: listAllExecutions returns a 'completed' exec in this scenario; in production the
      // query filters to 'running', but the service itself must not call updateExecution when
      // the mapped status equals the current status.
      expect(cosmos.updateExecution).not.toHaveBeenCalled();
    });

    it('matches Fabric instance by fabricJobInstanceId when present', async () => {
      const exec = makeExecution({ fabricJobInstanceId: 'fi-exact' });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        // Wrong start time — would not match by proximity, but should match by ID
        {
          id: 'fi-exact',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: new Date('2020-06-01T00:00:00Z').toISOString(),
          endTimeUtc: new Date('2020-06-01T00:01:00Z').toISOString(),
        },
      ]);
      cosmos.updateExecution = jest.fn().mockResolvedValue(exec);
      cosmos.createAuditEntry = jest.fn().mockResolvedValue({});

      await svc.reconcile();

      expect(cosmos.updateExecution).toHaveBeenCalledTimes(1);
      const updated = (cosmos.updateExecution as jest.Mock).mock.calls[0][0] as Execution;
      expect(updated.status).toBe('completed');
    });

    it('appends a log entry for each reconciliation', async () => {
      const exec = makeExecution({ fabricJobInstanceId: 'fi-log' });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        {
          id: 'fi-log',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: new Date('2024-01-01T10:00:05Z').toISOString(),
          endTimeUtc: new Date('2024-01-01T10:05:00Z').toISOString(),
        },
      ]);
      cosmos.updateExecution = jest.fn().mockResolvedValue(exec);
      cosmos.createAuditEntry = jest.fn().mockResolvedValue({});

      await svc.reconcile();

      const updated = (cosmos.updateExecution as jest.Mock).mock.calls[0][0] as Execution;
      expect(updated.logs.some((l) => l.includes('SyncService'))).toBe(true);
    });

    // ── Audit entries ──────────────────────────────────────────────────────

    it('writes a reconcile audit entry after updating an execution', async () => {
      const exec = makeExecution({ fabricJobInstanceId: 'fi-audit' });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        {
          id: 'fi-audit',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: new Date('2024-01-01T10:00:15Z').toISOString(),
          endTimeUtc: new Date('2024-01-01T10:03:00Z').toISOString(),
        },
      ]);
      cosmos.updateExecution = jest.fn().mockResolvedValue(exec);
      cosmos.createAuditEntry = jest.fn().mockResolvedValue({});

      await svc.reconcile();

      expect(cosmos.createAuditEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'sync.reconcile',
          actor: 'SyncService',
          jobId: 'job-1',
          details: expect.objectContaining({ fromStatus: 'running', toStatus: 'completed' }),
        })
      );
    });

    // ── Orphan detection ──────────────────────────────────────────────────

    it('logs orphan Fabric instances and writes an audit entry', async () => {
      const exec = makeExecution({ fabricJobInstanceId: 'fi-known' });
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockResolvedValue([
        // Matches the known execution
        {
          id: 'fi-known',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: new Date('2024-01-01T10:00:05Z').toISOString(),
          endTimeUtc: new Date('2024-01-01T10:03:00Z').toISOString(),
        },
        // Unknown / orphan
        {
          id: 'fi-orphan',
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'InProgress',
          startTimeUtc: new Date('2024-01-01T09:00:00Z').toISOString(),
        },
      ]);
      cosmos.updateExecution = jest.fn().mockResolvedValue(exec);
      cosmos.createAuditEntry = jest.fn().mockResolvedValue({});

      await svc.reconcile();

      // Should write an orphan audit entry
      const orphanAuditCall = (cosmos.createAuditEntry as jest.Mock).mock.calls.find(
        (call) => call[0].action === 'sync.orphan_detected'
      );
      expect(orphanAuditCall).toBeDefined();
      expect(orphanAuditCall[0].details.fabricInstanceId).toBe('fi-orphan');
    });

    it('never guesses an instance by start time, even when two jobs start together', async () => {
      const exec = makeExecution({ fabricJobInstanceId: undefined });
      cosmos.listAllExecutions.mockResolvedValue({ items: [exec], total: 1 });
      cosmos.getJobById.mockResolvedValue(makeJob());
      fabric.listJobInstances.mockResolvedValue(
        ['one', 'two'].map((id) => ({
          id,
          itemId: 'notebook-1',
          jobType: 'RunNotebook',
          invokeType: 'Manual',
          status: 'Completed',
          startTimeUtc: exec.startedAt,
        }))
      );
      await svc.reconcile();
      expect(cosmos.updateExecution).not.toHaveBeenCalled();
      expect(exec.status).toBe('running');
    });

    // ── Exponential backoff ───────────────────────────────────────────────

    it('applies exponential backoff on 429 errors', async () => {
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [makeExecution()], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockRejectedValue(new FabricApiError('rate limited', 429));

      // Patch setTimeout so the test doesn't actually wait
      jest.useFakeTimers();
      const backoffSpy = jest.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        (fn as () => void)();
        return 0 as unknown as NodeJS.Timeout;
      });

      await svc.reconcile();

      // backoffMs should have been set to BASE value (60 000 ms)
      expect((svc as unknown as { backoffMs: number }).backoffMs).toBe(60_000);

      backoffSpy.mockRestore();
      jest.useRealTimers();
    });

    it('doubles backoff on consecutive transient errors up to the maximum', async () => {
      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [makeExecution()], total: 1 });
      cosmos.getJobById = jest.fn().mockResolvedValue(makeJob());
      fabric.listJobInstances = jest.fn().mockRejectedValue(new FabricApiError('server error', 503));

      jest.useFakeTimers();
      jest.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        (fn as () => void)();
        return 0 as unknown as NodeJS.Timeout;
      });

      // First error
      await svc.reconcile();
      expect((svc as unknown as { backoffMs: number }).backoffMs).toBe(60_000);

      // Second error
      await svc.reconcile();
      expect((svc as unknown as { backoffMs: number }).backoffMs).toBe(120_000);

      // Many more — should cap at MAX_BACKOFF_MS (30 minutes)
      for (let i = 0; i < 20; i++) await svc.reconcile();
      expect((svc as unknown as { backoffMs: number }).backoffMs).toBe(30 * 60 * 1000);

      jest.useRealTimers();
    });

    it('resets backoff after a successful reconcile pass', async () => {
      // Force initial backoff state
      (svc as unknown as { backoffMs: number }).backoffMs = 60_000;

      cosmos.listAllExecutions = jest.fn().mockResolvedValue({ items: [], total: 0 });

      await svc.reconcile();

      expect((svc as unknown as { backoffMs: number }).backoffMs).toBe(0);
    });
  });
});
