import { afterEach, expect, it, vi } from 'vitest';
import type { WorkloadClientAPI } from '@ms-fabric/workload-client';
import { FabricClient, jobId } from '../../src/clients/FabricClient';
import { FabricGateway, resolveItem } from '../../src/clients/FabricGateway';
import { OneLakeClient } from '../../src/clients/OneLakeClient';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { deployment, digest, emptyPlan, metrics, receiptStatus, reconcilePending } from '../../src/model';
import type { Receipt } from '../../src/types';
import { base64, ipynb, notebook } from '../../src/notebook';

vi.mock('@ms-fabric/workload-client', () => ({
  Permissions: { Read: 1, Write: 2 },
  PayloadType: { InlineBase64: 'InlineBase64' },
}));
const workspace = crypto.randomUUID(),
  itemId = crypto.randomUUID(),
  instance = crypto.randomUUID();
const route = new URL(`https://pra.example.test/PRAZoneConfig-editor/${itemId}`);
const auth = { acquireFrontendAccessToken: vi.fn(async () => ({ token: 'mock' })) };
const client = () => new FabricClient({ auth } as unknown as WorkloadClientAPI);
const response = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(data == null ? null : JSON.stringify(data), { status, headers });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('extracts only an exact job instance for this notebook from a bodyless 202', () => {
  const location = `https://api.fabric.microsoft.com/v1/workspaces/${workspace}/items/${itemId}/jobs/instances/${instance}`;
  const read = (value: string) => jobId(response(null, 202, { location: value }), workspace, itemId);
  expect(read(location)).toBe(instance);
  expect(read(location.replace('api.fabric.microsoft.com', 'not-fabric.example'))).toBeUndefined();
  expect(read(location.replace(itemId, workspace))).toBeUndefined();
  expect(read(location.replace('/' + instance, '?jobType=RunNotebook'))).toBeUndefined();
  expect(resolveItem(route)).toBe(itemId);
  expect(() => resolveItem(new URL(route + '?itemId=' + workspace))).toThrow();
});

it('honors throttling for reads, validates origins, paginates and does not blindly retry writes', async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(null, 429, { 'Retry-After': '3' }))
    .mockResolvedValueOnce(response({ value: [1], continuationToken: 'a+b' }))
    .mockResolvedValueOnce(response({ value: [2] }))
    .mockResolvedValueOnce(response(null, 429));
  vi.stubGlobal('fetch', fetch);
  const api = client();
  await expect(api.request('https://example.invalid/')).rejects.toThrow('origin');
  expect(auth.acquireFrontendAccessToken).not.toHaveBeenCalled();
  const list = api.pages('workspaces?role=Admin');
  await vi.advanceTimersByTimeAsync(2999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(await list).toEqual([1, 2]);
  expect(fetch.mock.calls[2][0].searchParams.get('continuationToken')).toBe('a+b');
  await expect(api.request('items', 'POST', {})).rejects.toThrow('429');
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('polls a create operation without resubmitting the notebook', async () => {
  vi.useFakeTimers();
  const op = crypto.randomUUID();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(null, 202, { 'x-ms-operation-id': op, 'retry-after': '1' }))
    .mockResolvedValueOnce(response({ status: 'Succeeded' }))
    .mockResolvedValueOnce(response({ id: itemId, displayName: 'PRA' }));
  vi.stubGlobal('fetch', fetch);
  const created = client().createItem(workspace, { type: 'Notebook' });
  await vi.advanceTimersByTimeAsync(1000);
  expect((await created).id).toBe(itemId);
  expect(fetch.mock.calls.map((c) => c[1].method)).toEqual(['POST', 'GET', 'GET']);
  expect(fetch.mock.calls[2][0].pathname).toBe(`/v1/operations/${op}/result`);
});

it('stops a throttled history read when the editor changes workspace', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValue(response(null, 429, { 'Retry-After': '8' }));
  vi.stubGlobal('fetch', fetch);
  const controller = new AbortController();
  const history = client().pages('workspaces', controller.signal);
  await vi.advanceTimersByTimeAsync(20);
  controller.abort();
  await expect(history).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(9000);
  expect(fetch).toHaveBeenCalledOnce();
});

it('requires write access on the isolated workspace and lakehouse before a recovery request', async () => {
  const demo = await DemoGateway.create(),
    plan = await demo.load();
  const { runs } = await demo.inventory(plan);
  const test = runs.find((r) => r.book.restore)!;
  const { target, attempt } = test.book.restore!;
  const { gateway, fetch, permission, update } = await host(true, plan.workspaceId, plan.itemId);
  const preflight = () => gateway.verifyRestore(metrics(runs).latest, target, attempt);
  permission.getPermissionsOfWorkspace = vi
    .fn()
    .mockResolvedValueOnce({ permissions: 3 })
    .mockResolvedValueOnce({ permissions: 1 });
  await expect(preflight()).rejects.toThrow(/recovery workspace/);
  permission.getPermissionsOfWorkspace = async () => ({ permissions: 3 });
  permission.getPermissionsOfItem = vi
    .fn()
    .mockResolvedValueOnce({ permissions: 3 })
    .mockResolvedValueOnce({ permissions: 1 });
  await expect(preflight()).rejects.toThrow(/recovery lakehouse/);
  expect(fetch).toHaveBeenCalledOnce();
  expect(update).not.toHaveBeenCalled();
});

it('reads both levels of a schema-enabled lakehouse and follows OneLake continuation headers', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      response({ value: [{ id: itemId, displayName: 'Test', properties: { defaultSchema: 'dbo' } }] })
    )
    .mockResolvedValueOnce(
      response({ paths: [{ name: `${itemId}/Tables/dbo`, isDirectory: 'true' }] }, 200, {
        'x-ms-continuation': 'more',
      })
    )
    .mockResolvedValueOnce(response({ paths: [{ name: `${itemId}/Tables/ny`, isDirectory: true }] }))
    .mockResolvedValueOnce(response({ paths: [{ name: `${itemId}/Tables/dbo/a`, isDirectory: true }] }));
  vi.stubGlobal('fetch', fetch);
  const lake = new OneLakeClient(client(), workspace);
  const roots = await lake.children();
  const [, tables] = await lake.children(roots[0]);
  const schemas = await lake.children(tables);
  expect(schemas.map((s) => s.kind)).toEqual(['schema', 'schema']);
  expect((await lake.children(schemas[0]))[0]).toMatchObject({ path: 'Tables/dbo/a', kind: 'delta' });
  expect(fetch.mock.calls[2][0].searchParams.get('continuation')).toBe('more');
});

async function host(write: boolean, workspaceId: string = workspace, planId: string = itemId) {
  type Definition = { format: string; parts: { payload: string; path: string; payloadType: string }[] };
  let definition: Definition = {
    format: 'custom',
    parts: [{ path: 'other.json', payloadType: 'InlineBase64', payload: base64('{}') }],
  };
  const update = vi.fn(async ({ payload }: { payload: { definition: Definition } }) => {
    definition = payload.definition;
  });
  const sdk = {
    auth,
    itemCrud: {
      getItem: async () => ({ item: { id: planId, type: 'Org.PRAZoneManager.PRAZoneConfig', workspaceId } }),
      getItemDefinition: async () => ({ definition }),
      updateItemDefinition: update,
    },
    permission: {
      getPermissionsOfItem: async () => ({ permissions: write ? 3 : 1 }),
      getPermissionsOfWorkspace: async () => ({ permissions: write ? 3 : 1 }),
    },
  };
  const fetch = vi.fn().mockResolvedValueOnce(response({ id: workspaceId, displayName: 'Workspace' }));
  vi.stubGlobal('fetch', fetch);
  const gateway = await FabricGateway.connect(
    sdk as unknown as WorkloadClientAPI,
    new URL(`https://pra.example.test/?itemId=${planId}`)
  );
  return { gateway, update, fetch, permission: sdk.permission };
}

it('keeps a readable plan but blocks a job if workspace permissions cannot be confirmed', async () => {
  const { gateway, permission, fetch } = await host(true);
  permission.getPermissionsOfWorkspace = async () => {
    throw new Error('Unavailable');
  };
  await expect(gateway.refreshPermissions()).resolves.toMatchObject({
    canRead: true,
    canWrite: true,
    canExecute: false,
  });
  await expect(gateway.deleteSchedule(crypto.randomUUID(), crypto.randomUUID())).rejects.toThrow(
    /Workspace write/
  );
  expect(fetch).toHaveBeenCalledOnce();
});

it('updates only the generated code on the same notebook and reads its earlier receipt against the prior version', async () => {
  const demo = await DemoGateway.create();
  const plan = await demo.load();
  const copy = metrics((await demo.inventory(plan)).runs).latest;
  const before = copy.book;
  const after = {
    ...(await deployment({ ...plan, sources: before.sources.slice(1) })),
    id: before.id,
    name: before.name,
  };
  const { gateway, fetch } = await host(true, plan.workspaceId, plan.itemId);
  const original = JSON.parse(atob(ipynb(notebook(before, plan.itemId, plan.workspaceId))));
  original.metadata.custom = 'preserve-me';
  original.cells.unshift({ cell_type: 'markdown', source: ['operator notes'] });
  const descriptor = {
    id: before.id,
    type: 'Notebook',
    displayName: 'Renamed',
    description: `FabricPRA/2 ${plan.itemId} ${before.signature}`,
  };
  const contents = () =>
    response({
      definition: { parts: [{ path: 'notebook-content.ipynb', payload: base64(JSON.stringify(original)) }] },
    });
  const op = crypto.randomUUID();
  fetch
    .mockResolvedValueOnce(response(descriptor))
    .mockResolvedValueOnce(contents())
    .mockResolvedValueOnce(response({ value: [] }))
    .mockResolvedValueOnce(response(null, 202, { 'x-ms-operation-id': op, 'Retry-After': '1' }))
    .mockResolvedValueOnce(response({ status: 'Succeeded' }))
    .mockResolvedValueOnce(
      response({ ...descriptor, description: `FabricPRA/2 ${plan.itemId} ${after.signature}` })
    );
  vi.useFakeTimers();
  const change = gateway.replaceNotebook(before, after);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  await vi.advanceTimersByTimeAsync(1100);
  await change;
  vi.useRealTimers();
  const writes = fetch.mock.calls.filter(([url]) => url.pathname.endsWith('/updateDefinition'));
  expect(writes).toHaveLength(1);
  expect(writes[0][0].pathname).toBe(
    `/v1/workspaces/${plan.workspaceId}/notebooks/${before.id}/updateDefinition`
  );
  const updated = JSON.parse(
    Buffer.from(JSON.parse(writes[0][1].body).definition.parts[0].payload, 'base64').toString()
  );
  expect(updated.metadata.custom).toBe('preserve-me');
  expect(updated.cells[0]).toEqual(original.cells[0]);
  expect(updated.cells[1].source.join('')).toContain(after.signature);
  expect(fetch.mock.calls.some(([url]) => url.pathname.endsWith('/result'))).toBe(false);
  fetch
    .mockResolvedValueOnce(response(descriptor))
    .mockResolvedValueOnce(
      response({
        value: [
          {
            id: copy.id,
            itemId: before.id,
            status: 'Completed',
            startTimeUtc: copy.started,
            exitValue: JSON.stringify(copy.receipt),
          },
        ],
      })
    )
    .mockResolvedValueOnce(response({ value: [] }));
  const inventory = await gateway.inventory({
    ...plan,
    notebooks: [after],
    previousNotebooks: [before],
    rules: [],
  });
  expect(inventory.runs[0]).toMatchObject({ book: before, status: 'verified' });
  original.cells[1].source = ['changed by operator'];
  fetch.mockResolvedValueOnce(response(descriptor)).mockResolvedValueOnce(contents());
  await expect(gateway.replaceNotebook(before, after)).rejects.toThrow(/code changed/);
  expect(fetch.mock.calls.filter(([url]) => url.pathname.endsWith('/updateDefinition'))).toHaveLength(1);
});

it('keeps all authorized instances before filtering and preserves only transient observations', async () => {
  const demo = await DemoGateway.create(),
    plan = await demo.load();
  const book = plan.notebooks[0];
  plan.notebooks = [book];
  plan.rules = [];
  const { gateway, fetch, permission, update } = await host(true, plan.workspaceId, plan.itemId);
  const jobs = Array.from({ length: 221 }, (_, i) => ({
    id: crypto.randomUUID(),
    itemId: book.id,
    invokeType: 'Scheduled',
    status: 'InProgress',
    startTimeUtc: new Date(Date.UTC(2026, 1, 1, 0, i)).toISOString(),
  }));
  fetch
    .mockResolvedValueOnce(response({ type: 'Notebook', id: book.id, displayName: 'Renamed' }))
    .mockResolvedValueOnce(response({ value: jobs.slice(0, 180), continuationToken: 'next' }))
    .mockResolvedValueOnce(response({ value: [] }))
    .mockResolvedValueOnce(response({ value: [jobs[0], ...jobs.slice(180)] }));
  const ok = await gateway.inventory(plan);
  expect(ok.available[0].name).toBe('Renamed');
  expect(ok.runs[0].book).toEqual(plan.notebooks[0]);
  expect(ok.runs).toHaveLength(221);
  expect(ok.runs[0].invokeType).toBe('Scheduled');
  expect(ok.lastSeen?.[book.id]).toBeTruthy();
  fetch.mockRejectedValue(new TypeError('Offline'));
  const stale = await gateway.inventory(plan);
  expect(stale.staleBooks).toEqual([book.id]);
  expect(stale.runs).toHaveLength(221);
  expect(stale.lastSeen).toEqual(ok.lastSeen);
  fetch.mockImplementation(async () => response(null, 403));
  expect((await gateway.inventory(plan)).runs).toEqual([]);
  permission.getPermissionsOfItem = async () => ({ permissions: 1 });
  await expect(gateway.save(plan)).rejects.toThrow(/read-only/i);
  permission.getPermissionsOfItem = async () => ({ permissions: 0 });
  await expect(gateway.inventory(plan)).rejects.toThrow(/access/);
  expect(update).not.toHaveBeenCalled();
});

it('preserves other item parts, round-trips UTF-8 and refuses stale or read-only writes', async () => {
  const { gateway, update } = await host(true);
  const plan = await gateway.load();
  plan.destination = { account: 'sample', container: 'backup', prefix: 'recovery/Åland' };
  const saved = await gateway.save(plan);
  expect(saved.destination).toEqual(plan.destination);
  expect(update.mock.calls[0][0].payload.definition.parts[0].path).toBe('other.json');
  await expect(gateway.save(plan)).rejects.toThrow('another session');
  expect(update).toHaveBeenCalledTimes(1);
  const readOnly = await host(false);
  await expect(readOnly.gateway.save(emptyPlan(readOnly.gateway.context))).rejects.toThrow('read-only');
  expect(readOnly.update).not.toHaveBeenCalled();
});

it('refreshes evidence for an existing job without saving the plan or equating terminal with verified', async () => {
  const demo = await DemoGateway.create();
  const plan = await demo.load();
  const run = metrics((await demo.inventory(plan)).runs).latest;
  const { gateway, fetch, update } = await host(true, plan.workspaceId, plan.itemId);
  plan.notebooks = [run.book];
  plan.rules = [];
  plan.pending = { notebookId: run.book.id, requested: run.started, instanceId: run.id };
  const job = {
    id: run.id,
    itemId: run.book.id,
    status: 'Completed',
    startTimeUtc: run.started,
    endTimeUtc: run.ended,
  };
  for (const returned of [run.receipt, null]) {
    fetch
      .mockResolvedValueOnce(response({ id: run.book.id, type: 'Notebook', displayName: run.book.name }))
      .mockResolvedValueOnce(response({ value: [job] }))
      .mockResolvedValueOnce(response({ value: [] }))
      .mockResolvedValueOnce(response({ ...job, exitValue: JSON.stringify(returned) }));
  }
  expect((await gateway.inventory(plan)).runs[0].status).toBe('verified');
  const fresh = await gateway.inventory(plan, { refreshEvidence: true });
  expect(fresh.runs[0].status).toBe('unverified');
  expect(reconcilePending(plan, fresh.runs).pending).toBeUndefined();
  expect(update).not.toHaveBeenCalled();
});

it.each(['named', 'indexed'] as const)(
  'uses the %s layout for restore preflight, never a path supplied by an untrusted receipt',
  async (layout) => {
    const demo = await DemoGateway.create();
    const plan = await demo.load();
    const run = metrics((await demo.inventory(plan)).runs).latest;
    const target = plan.notebooks.find((b) => b.restore)!.restore!.target;
    run.book = { ...(await deployment(plan, undefined, layout)), id: run.book.id };
    const receipt = run.receipt!;
    receipt.signature = run.book.signature;
    if (layout === 'indexed') for (const check of receipt.checks) delete check.backupPath;
    const manifest = JSON.stringify({ ...receipt, hash: undefined });
    receipt.hash = await digest(manifest);
    const reads: string[] = [];
    const fetch = vi.fn(async (url: URL, init: RequestInit) => {
      if (url.hostname === 'api.fabric.microsoft.com') {
        if (url.pathname.endsWith('/shortcuts')) return response({ value: [] });
        if (url.pathname.endsWith(target.workspace.id))
          return response({ id: target.workspace.id, displayName: target.workspace.name });
        return response({
          id: target.lake.id,
          displayName: target.lake.name,
          properties: { defaultSchema: target.schema },
        });
      }
      if (url.pathname.endsWith('/manifest.json')) return new Response(manifest);
      if (url.searchParams.get('resource') === 'filesystem') {
        const directory = url.searchParams.get('directory')!;
        const check = receipt.checks.find((c, i) => directory.endsWith('/' + (c.backupPath ?? `data/${i}`)))!;
        return response({
          paths: Array.from({ length: check.files }, (_, i) => ({
            name: `${directory}/${i ? `part-${i}.parquet` : '_delta_log/00000000000000000000.json'}`,
            contentLength: i ? 0 : check.bytes,
          })),
        });
      }
      expect(init.method).toBe('HEAD');
      if (url.hostname === 'onelake.dfs.fabric.microsoft.com')
        return response(null, /\/(Files|Tables\/dbo)$/.test(url.pathname) ? 200 : 404);
      if (url.pathname.endsWith('/' + plan.itemId)) return response(null);
      if (!url.pathname.includes(receipt.point + '/')) return response(null, 404);
      reads.push(url.pathname.split(receipt.point + '/')[1]);
      return response(null, 200, { 'Content-Length': String(receipt.checks[0].bytes) });
    });
    vi.stubGlobal('fetch', fetch);
    const api = new OneLakeClient(client(), plan.workspaceId);
    await api.verifyRestore(run, target, plan.itemId, crypto.randomUUID());
    expect(reads).toContain(layout === 'named' ? 'Files/miniTPCH/orders.parquet' : 'data/0');
    expect(reads).toContain(layout === 'named' ? 'Tables/dbo/t_nation/_delta_log' : 'data/1/_delta_log');
    if (layout === 'named') {
      const changed: Receipt = structuredClone(receipt);
      changed.checks[0].backupPath = 'Files/other.csv';
      expect(receiptStatus(changed, run.book, plan.itemId)).toBe('unverified');
      await expect(
        api.verifyRestore({ ...run, receipt: changed }, target, plan.itemId, crypto.randomUUID())
      ).rejects.toThrow('No verified');
    }
  }
);

it('links evidence only to its own job, fails closed on incomplete reads and keeps all saved notebook links', async () => {
  const demo = await DemoGateway.create(),
    plan = await demo.load(),
    run = metrics((await demo.inventory(plan)).runs).latest;
  const { gateway, fetch } = await host(true, plan.workspaceId, plan.itemId);
  const book = run.book;
  plan.notebooks = [book];
  plan.rules = [];
  const info = { itemId: book.id, status: 'Completed', startTimeUtc: '2026-06-01T10:00:00', id: instance };
  for (const [mismatch, exitValue, status] of [
    [false, run.receipt, 'verified'],
    [true, run.receipt, 'unverified'],
    [false, { ...run.receipt, hash: '0'.repeat(64) }, 'unverified'],
  ] as const) {
    fetch
      .mockResolvedValueOnce(response({ id: book.id, type: 'Notebook', displayName: 'Renamed' }))
      .mockResolvedValueOnce(response({ value: [info] }))
      .mockResolvedValueOnce(response({ value: [] }))
      .mockResolvedValueOnce(
        response({
          ...info,
          id: mismatch ? itemId : info.id,
          properties: { exitValue: JSON.stringify(exitValue) },
        })
      );
    const inv = await gateway.inventory(plan);
    expect(inv.runs[0].status).toBe(status);
    if (status === 'verified') {
      const another = await host(true, plan.workspaceId, plan.itemId);
      const code = notebook(book, plan.itemId, plan.workspaceId);
      another.fetch
        .mockResolvedValueOnce(
          response({ definition: { parts: [{ path: 'notebook-content.ipynb', payload: ipynb(code) }] } })
        )
        .mockResolvedValueOnce(
          response(null, 202, {
            Location: `https://api.fabric.microsoft.com/v1/workspaces/${plan.workspaceId}/items/${book.id}/jobs/instances/${instance}`,
            'Retry-After': '60',
          })
        );
      expect(await another.gateway.run(book)).toEqual({ instanceId: instance, retryAfter: 60 });
      vi.stubGlobal('fetch', fetch);
    }
    info.id = crypto.randomUUID();
  }
  fetch.mockResolvedValue(response(null, 403));
  const inv = await gateway.inventory(plan);
  expect(inv.problems).toHaveLength(3);
  expect(plan.notebooks[0].id).toBe(book.id);
});
