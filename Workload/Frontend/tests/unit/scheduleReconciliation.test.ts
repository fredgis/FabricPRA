import { expect, it, vi } from 'vitest';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { RequestError } from '../../src/clients/FabricClient';
import {
  asNative,
  blankRule,
  changeSchedule,
  readOnlySchedules,
  reconcile,
  upcoming,
} from '../../src/schedules';

it('reconciles a lost paused POST after throttling, without a second POST, an orphan or a double start', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const [source, target] = plan.notebooks;
  const move = { ...plan.rules[0], notebookId: target.id };
  const list = gateway.listSchedules.bind(gateway);
  const put = gateway.putSchedule.bind(gateway);
  let stagedId: string | undefined;
  let throttled = false;
  const writes = vi.spyOn(gateway, 'putSchedule').mockImplementation(async (book, body, id) => {
    if (book === target.id && body.enabled) {
      expect((await list(source.id)).find((s) => s.id === move.remoteId)?.enabled).toBe(false);
    }
    const result = await put(book, body, id);
    if (!id) {
      stagedId = result;
      throttled = true;
      throw new Error('Reply lost after remote creation');
    }
    return result;
  });
  vi.spyOn(gateway, 'listSchedules').mockImplementation(async (book) => {
    if (book === target.id && throttled) {
      throttled = false;
      throw new RequestError(429, 'Quota');
    }
    return list(book);
  });
  await expect(changeSchedule(gateway, plan, move)).rejects.toThrow(/unconfirmed/);
  expect((await list(source.id))[0].enabled).toBe(true);
  expect(await gateway.load()).toEqual(plan);
  const saved = await changeSchedule(gateway, plan, move);
  expect(writes.mock.calls.filter(([, , id]) => !id)).toHaveLength(1);
  expect(saved.rules.find((r) => r.id === move.id)).toMatchObject({
    notebookId: target.id,
    remoteId: stagedId,
  });
  expect(await list(source.id)).toEqual([]);
  expect((await list(target.id)).find((s) => s.id === stagedId)?.enabled).toBe(true);
  expect(reconcile(saved, await gateway.inventory(saved)).unlinked).toEqual([]);
});

it('recovers lost creation, activation and plan save replies by reading back the same native binding', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const book = plan.notebooks[0].id;
  const rule = { ...blankRule(), notebookId: book, name: 'Regional check' };
  const put = gateway.putSchedule.bind(gateway);
  const save = gateway.save.bind(gateway);
  const writes = vi.spyOn(gateway, 'putSchedule').mockImplementation(async (...args) => {
    await put(...args);
    throw new Error('Timeout');
  });
  vi.spyOn(gateway, 'save').mockImplementationOnce(async (value) => {
    await save(value);
    throw new Error('Save timed out');
  });
  const first = changeSchedule(gateway, plan, rule);
  await expect(changeSchedule(gateway, plan, rule)).rejects.toThrow(/in progress/);
  const saved = await first;
  await expect(changeSchedule(gateway, plan, rule)).rejects.toThrow(/Reload/);
  expect(writes.mock.calls).toHaveLength(2);
  expect(writes.mock.calls[1][2]).toBe(saved.rules.at(-1)?.remoteId);
  expect(saved).toEqual(await gateway.load());
  expect(reconcile(saved, await gateway.inventory(saved)).unlinked).toHaveLength(0);
});

it('never adopts or deletes a pre-existing paused trigger, even with exactly matching settings', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const book = plan.notebooks[0].id;
  const rule = { ...blankRule(), name: 'Different owner', notebookId: book };
  await gateway.putSchedule(book, { ...asNative(rule), enabled: false });
  const before = await gateway.listSchedules(book);
  const put = vi.spyOn(gateway, 'putSchedule');
  const remove = vi.spyOn(gateway, 'deleteSchedule');
  await expect(changeSchedule(gateway, plan, rule)).rejects.toThrow(/already exists/);
  expect(put).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(await gateway.listSchedules(book)).toEqual(before);
});

it('rejects wrong bindings, failed reads and revoked execution permission before any native mutation', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const old = plan.rules[0];
  const put = vi.spyOn(gateway, 'putSchedule');
  const remove = vi.spyOn(gateway, 'deleteSchedule');
  await expect(changeSchedule(gateway, { ...plan, workspaceId: crypto.randomUUID() }, old)).rejects.toThrow();
  await expect(changeSchedule(gateway, { ...plan, itemId: crypto.randomUUID() }, old)).rejects.toThrow();
  await expect(changeSchedule(gateway, plan, { ...old, remoteId: old.id }, true)).rejects.toThrow();
  await expect(changeSchedule(gateway, plan, { ...old, notebookId: crypto.randomUUID() })).rejects.toThrow();
  vi.spyOn(gateway, 'listNotebooks').mockResolvedValueOnce([
    { id: old.notebookId!, name: 'External', managed: false },
  ]);
  await expect(changeSchedule(gateway, plan, old, true)).rejects.toThrow(/linked backup/);
  vi.spyOn(gateway, 'listSchedules').mockRejectedValueOnce(new RequestError(404, 'Notebook not found'));
  await expect(changeSchedule(gateway, plan, old)).rejects.toThrow(/not found/);
  gateway.context.canExecute = false;
  await expect(changeSchedule(gateway, plan, old, true)).rejects.toThrow(/permission/);
  const draft = { ...blankRule(), name: 'Still allowed' };
  expect((await changeSchedule(gateway, plan, draft)).rules).toContainEqual(draft);
  expect(put).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it('keeps a timed-out create blocked when more than one paused addition could be the requested trigger', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const target = plan.notebooks[1].id;
  const move = { ...plan.rules[0], notebookId: target };
  const put = gateway.putSchedule.bind(gateway);
  const write = vi.spyOn(gateway, 'putSchedule').mockImplementationOnce(async (id, body) => {
    await put(id, body);
    await put(id, body);
    throw new Error('Concurrent write and timeout');
  });
  const remove = vi.spyOn(gateway, 'deleteSchedule');
  await expect(changeSchedule(gateway, plan, move)).rejects.toThrow(/unconfirmed/);
  await expect(changeSchedule(gateway, plan, move)).rejects.toThrow(/unconfirmed/);
  expect(write).toHaveBeenCalledTimes(1);
  expect(remove).not.toHaveBeenCalled();
  expect((await gateway.listSchedules(plan.notebooks[0].id))[0].enabled).toBe(true);
  expect(await gateway.load()).toEqual(plan);
});

it('separates unavailable from absent and never forecasts unsupported or paused native triggers', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const [a, b, c] = plan.notebooks;
  const inventory = await gateway.inventory(plan);
  const other = inventory.schedules[a.id]![0];
  inventory.schedules[a.id] = undefined;
  inventory.schedules[b.id] = [{ ...other, enabled: false }];
  const native = inventory.schedules[c.id]![0];
  native.configuration.type = 'Cron';
  const { rows, unlinked } = reconcile(plan, inventory);
  expect(rows.map((r) => r.status)).toEqual(['unknown', 'missing', 'unsupported', 'draft']);
  expect(unlinked).toMatchObject([{ notebookId: b.id, id: other.id }]);
  const outside = readOnlySchedules(unlinked);
  expect(outside[0]).toMatchObject({ external: true, status: 'paused' });
  expect(upcoming([...rows, ...outside], Date.now())).toEqual([]);
  inventory.schedules[a.id] = [other];
  inventory.notebookStates = { [a.id]: 'denied' };
  expect(reconcile(plan, inventory).rows[0].status).toBe('unknown');
});
