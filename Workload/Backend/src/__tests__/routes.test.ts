import request from 'supertest';

// Mock CosmosDbService before any imports that use it
const mockCosmosService = {
  createSchedule: jest.fn(),
  getScheduleById: jest.fn(),
  listSchedules: jest.fn(),
  updateSchedule: jest.fn(),
  deleteSchedule: jest.fn(),
  createExecution: jest.fn(),
  getExecutionById: jest.fn(),
  listAllExecutions: jest.fn(),
  updateExecution: jest.fn(),
  getDashboardStats: jest.fn(),
  createJob: jest.fn(),
  getJobById: jest.fn(),
  getJob: jest.fn(),
  listJobs: jest.fn(),
  updateJob: jest.fn(),
  listJobsByNotebookItemId: jest.fn(),
};

jest.mock('../services/cosmos.service', () => ({
  CosmosDbService: jest.fn().mockImplementation(() => mockCosmosService),
}));

jest.mock('../services/storage.service', () => ({
  StorageService: jest.fn().mockImplementation(() => ({
    copyFiles: jest.fn(),
  })),
}));

// Mock FabricApiService
const mockFabricApiService = {
  createSchedule: jest.fn(),
  updateSchedule: jest.fn(),
  deleteSchedule: jest.fn(),
  triggerRunNow: jest.fn(),
  listWorkspaceItems: jest.fn(),
  listItemSchedules: jest.fn(),
};

jest.mock('../services/fabric-api.service', () => ({
  FabricApiService: jest.fn().mockImplementation(() => mockFabricApiService),
  FabricApiError: class FabricApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.name = 'FabricApiError';
      this.statusCode = statusCode;
    }
  },
}));

import { app } from '../index';
import { JobService } from '../services/job.service';

beforeEach(() => {
  jest.clearAllMocks();
});

it('persists a job without starting the development storage worker', async () => {
  mockCosmosService.createJob.mockImplementationOnce(async (job) => job);
  const job = await new JobService().createJob(['Files/sample'], {
    accountName: 'sample',
    containerName: 'backup',
    path: 'pra',
    useManagedIdentity: true,
  });
  expect(job.status).toBe('queued');
  expect(mockCosmosService.getJob).not.toHaveBeenCalled();
  expect(mockCosmosService.updateJob).not.toHaveBeenCalled();
});

// ── Schedule routes ─────────────────────────────────────────────────────────

describe('POST /api/schedules', () => {
  it('should create a schedule', async () => {
    mockCosmosService.createSchedule.mockImplementation(async (s: unknown) => s);

    const res = await request(app).post('/api/schedules').send({
      jobId: 'job-1',
      workspaceId: 'ws-1',
      cronExpression: '0 * * * *',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      jobId: 'job-1',
      workspaceId: 'ws-1',
      cronExpression: '0 * * * *',
      enabled: true,
    });
    expect(res.body.id).toBeDefined();
  });

  it('should create a schedule with daily recurrence and call Fabric API', async () => {
    mockCosmosService.createSchedule.mockImplementation(async (s: unknown) => s);
    mockFabricApiService.createSchedule.mockResolvedValue('fabric-sched-123');

    const res = await request(app)
      .post('/api/schedules')
      .send({
        jobId: 'job-1',
        workspaceId: 'ws-1',
        notebookId: 'nb-item-1',
        cronExpression: '0 9 * * *',
        recurrence: { type: 'daily', interval: 1, startDateTime: '2024-06-01T09:00:00' },
      });

    expect(res.status).toBe(201);
    expect(mockFabricApiService.createSchedule).toHaveBeenCalledWith(
      'ws-1',
      'nb-item-1',
      expect.objectContaining({ type: 'daily', interval: 1 }),
      true
    );
    expect(res.body.fabricScheduleId).toBe('fabric-sched-123');
  });

  it('should create a schedule without calling Fabric API when notebookId is absent', async () => {
    mockCosmosService.createSchedule.mockImplementation(async (s: unknown) => s);

    const res = await request(app).post('/api/schedules').send({
      jobId: 'job-1',
      workspaceId: 'ws-1',
      cronExpression: '0 9 * * *',
    });

    expect(res.status).toBe(201);
    expect(mockFabricApiService.createSchedule).not.toHaveBeenCalled();
  });

  it('should return 400 when required fields are missing', async () => {
    const res = await request(app).post('/api/schedules').send({ jobId: 'job-1' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });
});

describe('GET /api/schedules', () => {
  it('should list schedules', async () => {
    const schedules = [{ id: 's-1', jobId: 'j-1', workspaceId: 'ws-1' }];
    mockCosmosService.listSchedules.mockResolvedValue(schedules);

    const res = await request(app).get('/api/schedules');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(schedules);
  });
});

describe('PATCH /api/schedules/:id', () => {
  it('should update a schedule', async () => {
    const existing = {
      id: 's-1',
      jobId: 'j-1',
      workspaceId: 'ws-1',
      cronExpression: '0 * * * *',
      enabled: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
    };
    mockCosmosService.getScheduleById.mockResolvedValue(existing);
    mockCosmosService.updateSchedule.mockImplementation(async (s: unknown) => s);

    const res = await request(app).patch('/api/schedules/s-1').send({ enabled: false });

    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(false);
  });

  it('should sync with Fabric API when fabricScheduleId is set', async () => {
    const existing = {
      id: 's-1',
      jobId: 'j-1',
      workspaceId: 'ws-1',
      notebookId: 'nb-item-1',
      fabricScheduleId: 'fabric-sched-123',
      cronExpression: '0 * * * *',
      enabled: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
    };
    mockCosmosService.getScheduleById.mockResolvedValue(existing);
    mockCosmosService.updateSchedule.mockImplementation(async (s: unknown) => s);
    mockFabricApiService.updateSchedule.mockResolvedValue(undefined);

    const res = await request(app).patch('/api/schedules/s-1').send({ enabled: false });

    expect(res.status).toBe(200);
    expect(mockFabricApiService.updateSchedule).toHaveBeenCalledWith(
      'ws-1',
      'nb-item-1',
      'fabric-sched-123',
      undefined,
      false
    );
  });

  it('should return 404 for non-existent schedule', async () => {
    mockCosmosService.getScheduleById.mockResolvedValue(null);

    const res = await request(app).patch('/api/schedules/missing').send({ enabled: false });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/schedules/:id', () => {
  it('should delete a schedule', async () => {
    mockCosmosService.getScheduleById.mockResolvedValue({
      id: 's-1',
      workspaceId: 'ws-1',
    });
    mockCosmosService.deleteSchedule.mockResolvedValue(undefined);

    const res = await request(app).delete('/api/schedules/s-1');

    expect(res.status).toBe(204);
  });

  it('should delete Fabric schedule when fabricScheduleId is set', async () => {
    mockCosmosService.getScheduleById.mockResolvedValue({
      id: 's-1',
      workspaceId: 'ws-1',
      notebookId: 'nb-item-1',
      fabricScheduleId: 'fabric-sched-123',
    });
    mockCosmosService.deleteSchedule.mockResolvedValue(undefined);
    mockFabricApiService.deleteSchedule.mockResolvedValue(undefined);

    const res = await request(app).delete('/api/schedules/s-1');

    expect(res.status).toBe(204);
    expect(mockFabricApiService.deleteSchedule).toHaveBeenCalledWith('ws-1', 'nb-item-1', 'fabric-sched-123');
  });

  it('should return 404 for non-existent schedule', async () => {
    mockCosmosService.getScheduleById.mockResolvedValue(null);

    const res = await request(app).delete('/api/schedules/missing');

    expect(res.status).toBe(404);
  });
});

describe('POST /api/schedules/:id/trigger', () => {
  it('should trigger a schedule', async () => {
    const existing = {
      id: 's-1',
      jobId: 'j-1',
      workspaceId: 'ws-1',
      cronExpression: '0 * * * *',
      enabled: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
    };
    mockCosmosService.getScheduleById.mockResolvedValue(existing);
    mockCosmosService.updateSchedule.mockImplementation(async (s: unknown) => s);

    const res = await request(app).post('/api/schedules/s-1/trigger');

    expect(res.status).toBe(200);
    expect(res.body.lastRunAt).toBeDefined();
  });

  it('should call triggerRunNow via Fabric API when notebookId is set', async () => {
    const existing = {
      id: 's-1',
      jobId: 'j-1',
      workspaceId: 'ws-1',
      notebookId: 'nb-item-1',
      cronExpression: '0 * * * *',
      enabled: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
    };
    mockCosmosService.getScheduleById.mockResolvedValue(existing);
    mockCosmosService.updateSchedule.mockImplementation(async (s: unknown) => s);
    mockFabricApiService.triggerRunNow.mockResolvedValue('run-instance-1');

    const res = await request(app).post('/api/schedules/s-1/trigger');

    expect(res.status).toBe(200);
    expect(mockFabricApiService.triggerRunNow).toHaveBeenCalledWith('ws-1', 'nb-item-1');
    expect(res.body.lastRunAt).toBeDefined();
  });
});

describe('PATCH /api/schedules/:id/assign', () => {
  it('should assign an existing schedule to a new notebook', async () => {
    const existing = {
      id: 's-1',
      jobId: 'j-1',
      workspaceId: 'ws-1',
      notebookId: 'nb-old',
      fabricScheduleId: 'fabric-old',
      cronExpression: '0 9 * * *',
      enabled: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
    };
    mockCosmosService.getScheduleById.mockResolvedValue(existing);
    mockCosmosService.updateSchedule.mockImplementation(async (s: unknown) => s);
    mockFabricApiService.deleteSchedule.mockResolvedValue(undefined);
    mockFabricApiService.createSchedule.mockResolvedValue('fabric-new-123');

    const res = await request(app)
      .patch('/api/schedules/s-1/assign')
      .send({ notebookId: 'nb-new', jobId: 'j-2' });

    expect(res.status).toBe(200);
    expect(res.body.notebookId).toBe('nb-new');
    expect(res.body.jobId).toBe('j-2');
    expect(res.body.fabricScheduleId).toBe('fabric-new-123');
    expect(mockFabricApiService.deleteSchedule).toHaveBeenCalledWith('ws-1', 'nb-old', 'fabric-old');
    expect(mockFabricApiService.createSchedule).toHaveBeenCalledWith(
      'ws-1',
      'nb-new',
      expect.any(Object),
      true
    );
  });

  it('should assign a schedule without updating jobId when not provided', async () => {
    const existing = {
      id: 's-1',
      jobId: 'j-1',
      workspaceId: 'ws-1',
      cronExpression: '0 9 * * *',
      enabled: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
    };
    mockCosmosService.getScheduleById.mockResolvedValue(existing);
    mockCosmosService.updateSchedule.mockImplementation(async (s: unknown) => s);
    mockFabricApiService.createSchedule.mockResolvedValue('fabric-new-456');

    const res = await request(app).patch('/api/schedules/s-1/assign').send({ notebookId: 'nb-new' });

    expect(res.status).toBe(200);
    expect(res.body.notebookId).toBe('nb-new');
    expect(res.body.jobId).toBe('j-1');
  });

  it('should return 400 when notebookId is missing', async () => {
    const res = await request(app).patch('/api/schedules/s-1/assign').send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('should return 404 for non-existent schedule', async () => {
    mockCosmosService.getScheduleById.mockResolvedValue(null);

    const res = await request(app).patch('/api/schedules/missing/assign').send({ notebookId: 'nb-new' });

    expect(res.status).toBe(404);
  });
});

describe('POST /api/jobs', () => {
  it('should create a job and include a callbackToken', async () => {
    mockCosmosService.createJob.mockImplementation(async (j: unknown) => j);
    mockCosmosService.getJob.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/jobs')
      .send({
        sourcePaths: ['ws/lh/Files/data'],
        destination: {
          accountName: 'myaccount',
          containerName: 'mycontainer',
          path: 'backup/',
          useManagedIdentity: true,
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.callbackToken).toBeDefined();
    expect(typeof res.body.callbackToken).toBe('string');
    expect(res.body.callbackToken.length).toBeGreaterThan(0);
  });
});

// ── Callback routes ─────────────────────────────────────────────────────────

describe('POST /api/callbacks/execution-start', () => {
  it('should start an execution', async () => {
    mockCosmosService.createExecution.mockImplementation(async (e: unknown) => e);

    const res = await request(app)
      .post('/api/callbacks/execution-start')
      .send({ jobId: 'job-1', notebookId: 'nb-1' });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('running');
    expect(res.body.jobId).toBe('job-1');
  });

  it('should return 400 when jobId is missing', async () => {
    const res = await request(app).post('/api/callbacks/execution-start').send({});

    expect(res.status).toBe(400);
  });
});

describe('POST /api/callbacks/execution-end', () => {
  it('should end an execution', async () => {
    const existing = {
      id: 'exec-1',
      jobId: 'job-1',
      status: 'running',
      startedAt: new Date(Date.now() - 5000).toISOString(),
      logs: [],
    };
    mockCosmosService.getExecutionById.mockResolvedValue(existing);
    mockCosmosService.updateExecution.mockImplementation(async (e: unknown) => e);

    const res = await request(app)
      .post('/api/callbacks/execution-end')
      .send({ executionId: 'exec-1', summary: { rows: 100 } });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
    expect(res.body.summary).toEqual({ rows: 100 });
  });

  it('should return 400 when executionId is missing', async () => {
    const res = await request(app).post('/api/callbacks/execution-end').send({});

    expect(res.status).toBe(400);
  });
});

describe('POST /api/callbacks/execution-error', () => {
  it('should mark execution as failed', async () => {
    const existing = {
      id: 'exec-1',
      jobId: 'job-1',
      status: 'running',
      startedAt: new Date(Date.now() - 5000).toISOString(),
      logs: [],
    };
    mockCosmosService.getExecutionById.mockResolvedValue(existing);
    mockCosmosService.updateExecution.mockImplementation(async (e: unknown) => e);

    const res = await request(app)
      .post('/api/callbacks/execution-error')
      .send({ executionId: 'exec-1', error: 'Something broke' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.error).toBe('Something broke');
  });

  it('should return 400 when required fields are missing', async () => {
    const res = await request(app).post('/api/callbacks/execution-error').send({ executionId: 'exec-1' });

    expect(res.status).toBe(400);
  });
});

// ── Execution routes ────────────────────────────────────────────────────────

describe('GET /api/executions', () => {
  it('uses the same UTC interval and workspace for history and rates, rejecting invalid calendar days', async () => {
    mockCosmosService.listAllExecutions.mockResolvedValue({ items: [], total: 0 });
    mockCosmosService.getDashboardStats.mockResolvedValue({
      totalExecutions: 0,
      successCount: 0,
      failureCount: 0,
      runningCount: 0,
      avgDurationMs: 0,
    });
    const filter = {
      workspaceId: 'source',
      planId: 'plan',
      search: 'second',
      from: '2026-03-29T00:00:00+01:00',
      until: '2026-03-30T00:00:00+02:00',
    };
    const expected = { ...filter, from: '2026-03-28T23:00:00.000Z', until: '2026-03-29T22:00:00.000Z' };
    for (const path of ['/api/executions', '/api/dashboard/stats']) {
      await request(app).get(path).query(filter).expect(200);
      const invalid = await request(app).get(path).query({ from: '2026-02-30' }).expect(400);
      expect(invalid.body).toMatchObject({
        code: 'invalid_filter',
        reference: invalid.headers['x-ms-client-request-id'],
      });
    }
    expect(mockCosmosService.listAllExecutions).toHaveBeenCalledWith(expected);
    expect(mockCosmosService.getDashboardStats).toHaveBeenCalledWith(expected);
  });

  it('should return paginated executions', async () => {
    const result = {
      items: [{ id: 'e-1', jobId: 'j-1', status: 'completed' }],
      total: 1,
    };
    mockCosmosService.listAllExecutions.mockResolvedValue(result);

    const res = await request(app).get('/api/executions?limit=10&offset=0');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.total).toBe(1);
  });
});

describe('GET /api/executions/:id', () => {
  it('should return execution detail', async () => {
    const execution = { id: 'e-1', jobId: 'j-1', status: 'completed' };
    mockCosmosService.getExecutionById.mockResolvedValue(execution);

    const res = await request(app).get('/api/executions/e-1');

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('e-1');
  });

  it('should return 404 for non-existent execution', async () => {
    mockCosmosService.getExecutionById.mockResolvedValue(null);

    const res = await request(app).get('/api/executions/missing');

    expect(res.status).toBe(404);
  });
});

describe('GET /api/executions/:id/logs', () => {
  it('should return execution logs', async () => {
    const execution = { id: 'e-1', logs: ['log line 1', 'log line 2'] };
    mockCosmosService.getExecutionById.mockResolvedValue(execution);

    const res = await request(app).get('/api/executions/e-1/logs');

    expect(res.status).toBe(200);
    expect(res.body.logs).toHaveLength(2);
    expect(res.body.executionId).toBe('e-1');
  });

  it('should return 404 for non-existent execution', async () => {
    mockCosmosService.getExecutionById.mockResolvedValue(null);

    const res = await request(app).get('/api/executions/missing/logs');

    expect(res.status).toBe(404);
  });
});

// ── Dashboard routes ────────────────────────────────────────────────────────

describe('GET /api/dashboard/stats', () => {
  it('should return dashboard stats with success rate', async () => {
    mockCosmosService.getDashboardStats.mockResolvedValue({
      totalExecutions: 100,
      successCount: 80,
      failureCount: 15,
      runningCount: 5,
      avgDurationMs: 3500,
    });

    const res = await request(app).get('/api/dashboard/stats');

    expect(res.status).toBe(200);
    expect(res.body.totalExecutions).toBe(100);
    expect(res.body.successRate).toBe(84.2);
    expect(res.body.avgDurationMs).toBe(3500);
  });
});

// ── Callback auth middleware ────────────────────────────────────────────────

describe('Callback authentication', () => {
  it('should allow requests when no CALLBACK_AUTH_TOKEN is configured', async () => {
    // The token env var is not set in test, so auth is disabled
    mockCosmosService.createExecution.mockImplementation(async (e: unknown) => e);

    const res = await request(app).post('/api/callbacks/execution-start').send({ jobId: 'job-1' });

    expect(res.status).toBe(201);
  });

  it('should reject requests with wrong token when CALLBACK_AUTH_TOKEN is set', async () => {
    process.env.CALLBACK_AUTH_TOKEN = 'secret-token';

    const res = await request(app)
      .post('/api/callbacks/execution-start')
      .set('Authorization', 'Bearer wrong-token')
      .send({ jobId: 'job-1' });

    delete process.env.CALLBACK_AUTH_TOKEN;

    expect(res.status).toBe(403);
  });

  it('should accept requests with correct global CALLBACK_AUTH_TOKEN', async () => {
    process.env.CALLBACK_AUTH_TOKEN = 'secret-token';
    mockCosmosService.createExecution.mockImplementation(async (e: unknown) => e);

    const res = await request(app)
      .post('/api/callbacks/execution-start')
      .set('Authorization', 'Bearer secret-token')
      .send({ jobId: 'job-1' });

    delete process.env.CALLBACK_AUTH_TOKEN;

    expect(res.status).toBe(201);
  });

  it('should accept requests with a valid per-job callbackToken', async () => {
    process.env.CALLBACK_AUTH_TOKEN = 'global-token';
    const perJobToken = 'per-job-token-abc';

    mockCosmosService.getJobById.mockResolvedValue({
      id: 'job-1',
      callbackToken: perJobToken,
    });
    mockCosmosService.createExecution.mockImplementation(async (e: unknown) => e);

    const res = await request(app)
      .post('/api/callbacks/execution-start')
      .set('Authorization', `Bearer ${perJobToken}`)
      .send({ jobId: 'job-1' });

    delete process.env.CALLBACK_AUTH_TOKEN;

    expect(res.status).toBe(201);
  });
});

// ── Notebook routes ─────────────────────────────────────────────────────────

describe('GET /api/notebooks', () => {
  it('should return 400 when workspaceId is missing', async () => {
    const res = await request(app).get('/api/notebooks');

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('should list notebooks from CosmosDB jobs with schedules', async () => {
    mockCosmosService.listJobs.mockResolvedValue([
      {
        id: 'job-1',
        workspaceId: 'ws-1',
        status: 'completed',
        notebookItemId: 'nb-1',
        notebookName: 'PRA_backup_daily',
        sourcePaths: [],
        destination: {},
        progress: {},
        createdAt: '',
        updatedAt: '',
        logs: [],
      },
    ]);
    mockCosmosService.listSchedules.mockResolvedValue([
      {
        id: 'sched-1',
        workspaceId: 'ws-1',
        notebookId: 'nb-1',
        enabled: true,
        cronExpression: '0 9 * * *',
        recurrence: { type: 'daily' },
        createdAt: '',
        updatedAt: '',
      },
    ]);

    const res = await request(app).get('/api/notebooks?workspaceId=ws-1');

    expect(res.status).toBe(200);
    expect(res.body.notebooks).toHaveLength(1);
    expect(res.body.notebooks[0].notebookId).toBe('nb-1');
    expect(res.body.notebooks[0].displayName).toBe('PRA_backup_daily');
    expect(res.body.notebooks[0].fabricSchedules).toHaveLength(1);
    expect(res.body.notebooks[0].linkedJob).toEqual({ id: 'job-1', status: 'completed' });
  });

  it('should return notebooks without schedules', async () => {
    mockCosmosService.listJobs.mockResolvedValue([
      {
        id: 'job-1',
        workspaceId: 'ws-1',
        status: 'running',
        notebookItemId: 'nb-1',
        notebookName: 'PRA_backup_daily',
        sourcePaths: [],
        destination: {},
        progress: {},
        createdAt: '',
        updatedAt: '',
        logs: [],
      },
    ]);
    mockCosmosService.listSchedules.mockResolvedValue([]);

    const res = await request(app).get('/api/notebooks?workspaceId=ws-1');

    expect(res.status).toBe(200);
    expect(res.body.notebooks[0].fabricSchedules).toEqual([]);
    expect(res.body.notebooks[0].linkedJob).toEqual({ id: 'job-1', status: 'running' });
  });

  it('should return empty notebooks array when no jobs have notebooks', async () => {
    mockCosmosService.listJobs.mockResolvedValue([]);
    mockCosmosService.listSchedules.mockResolvedValue([]);

    const res = await request(app).get('/api/notebooks?workspaceId=ws-1');

    expect(res.status).toBe(200);
    expect(res.body.notebooks).toEqual([]);
  });

  it('should return 500 when CosmosDB throws', async () => {
    mockCosmosService.listJobs.mockRejectedValue(new Error('CosmosDB error'));

    const res = await request(app).get('/api/notebooks?workspaceId=ws-1');

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('CosmosDB error');
  });
});
