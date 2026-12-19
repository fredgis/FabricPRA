import { afterEach, expect, it, vi } from 'vitest';
import type { WorkloadClientAPI } from '@ms-fabric/workload-client';
import { initialize } from '../../src/index.worker';
import { FabricGateway } from '../../src/clients/FabricGateway';
import { emptyPlan } from '../../src/model';

const hooks = vi.hoisted(() => ({ open: vi.fn(), notify: vi.fn(), register: vi.fn() }));
vi.mock('@ms-fabric/workload-client', () => ({
  NotificationType: { Warning: 5, Success: 4, Error: 2 },
  Permissions: { Read: 1, Write: 2 },
  PayloadType: { InlineBase64: 'InlineBase64' },
  createWorkloadClient: () => ({
    action: { onAction: hooks.register },
    page: { open: hooks.open },
    notification: { open: hooks.notify },
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['app.fabric.microsoft.com', 'app.powerbi.com'])(
  'handles cancellation, duplicate creation events and reopening with an isolated SDK on %s',
  async (host) => {
    vi.stubGlobal('location', new URL(`https://${host}/`));
    await initialize();
    const action = hooks.register.mock.calls[0][0],
      itemId = crypto.randomUUID();
    await action({ action: 'item.onCreationCancelled' });
    expect(hooks.open).not.toHaveBeenCalled();
    const event = {
      action: 'item.onCreationSuccess',
      data: { item: { objectId: itemId, itemType: 'Org.PRAZoneManager.PRAZoneConfig' } },
    };
    hooks.open.mockResolvedValue({});
    await Promise.all([action(event), action(event)]);
    expect(hooks.open).toHaveBeenCalledTimes(1);
    expect(hooks.open.mock.calls[0][0].route.path).toBe(`/PRAZoneConfig-editor/${itemId}`);
    await action({ action: 'pra.openObjectives', data: { itemId } });
    expect(hooks.open.mock.calls[1][0].route.queryParams).toEqual({ view: 'objectives' });
    await action({ action: 'item.onCreationFailure' });
    expect(hooks.notify).toHaveBeenCalledOnce();
  }
);

it('isolates two item definitions, denies a revoked action before a mutation, and recovers access', async () => {
  const definitions = new Map();
  let rights = 3,
    workspaceRights = 3;
  const workspaces = [crypto.randomUUID(), crypto.randomUUID()];
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const writes = vi.fn(async ({ itemId, payload }) => {
    definitions.set(itemId, payload);
  });
  const sdk = {
    auth: { acquireFrontendAccessToken: async () => ({ token: 'mock' }) },
    itemCrud: {
      getItem: async ({ itemId }: { itemId: string }) => ({
        item: {
          id: itemId,
          type: 'Org.PRAZoneManager.PRAZoneConfig',
          workspaceId: workspaces[ids.indexOf(itemId as (typeof ids)[number])],
        },
      }),
      getItemDefinition: async ({ itemId }: { itemId: string }) =>
        definitions.get(itemId) ?? { definition: { parts: [] } },
      updateItemDefinition: writes,
    },
    permission: {
      getPermissionsOfItem: async () => ({ permissions: rights }),
      getPermissionsOfWorkspace: async () => ({ permissions: workspaceRights }),
    },
  } as unknown as WorkloadClientAPI;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL) => Response.json({ id: url.pathname.split('/').pop(), displayName: 'WS' }))
  );
  const [a, b] = await Promise.all(
    ids.map((id) =>
      FabricGateway.connect(sdk, new URL(`https://pra.example.test/PRAZoneConfig-editor/${id}`))
    )
  );
  const first = await a.save({ ...emptyPlan(a.context), rpo: 120 });
  expect((await b.load()).rpo).toBe(60);
  expect((await a.load()).rpo).toBe(120);
  await expect(b.save(first)).rejects.toThrow(/different item/);
  workspaceRights = 1;
  expect((await a.refreshPermissions()).canExecute).toBe(false);
  await expect(
    a.putSchedule(crypto.randomUUID(), {
      enabled: false,
      configuration: { type: 'Daily', startDateTime: '', endDateTime: '', localTimeZoneId: 'UTC' },
    })
  ).rejects.toThrow(/Workspace write/);
  rights = 0;
  await expect(a.save(first)).rejects.toThrow(/access/);
  expect(writes).toHaveBeenCalledTimes(1);
  rights = 3;
  workspaceRights = 3;
  expect((await a.refreshPermissions()).canExecute).toBe(true);
  expect(await a.load()).toEqual(first);
});
