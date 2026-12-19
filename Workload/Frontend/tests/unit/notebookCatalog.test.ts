import { expect, it, vi } from 'vitest';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { notebookCatalog, notebookPage, pageSize, unlinkMissing } from '../../src/notebookCatalog';
import type { Inventory } from '../../src/types';

it('joins workspace and notebook IDs across pages, not display names or PRA prefixes', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const inventory = await gateway.inventory(plan);
  const [book] = plan.notebooks;
  const restore = plan.notebooks.find((n) => n.restore)!;
  const save = vi.spyOn(gateway, 'save');
  const name = 'PRA_same_name';
  inventory.available[0].name = name;
  const items = Array.from({ length: pageSize }, () => ({ id: crypto.randomUUID(), name, managed: true }));
  const external = { id: restore.id, name, managed: false };
  const rows = notebookCatalog(plan, inventory, {
    items: [...items, { id: book.id, name, managed: true }, external],
  });
  const pra = notebookPage(rows, false, name, '');
  expect(pra.matches).toHaveLength(pageSize + 1);
  expect(pra.active).toMatchObject({ book, name });
  expect(pra.visible).toHaveLength(pageSize);
  const page = notebookPage(rows, true, name, `${plan.workspaceId}/${external.id}`);
  expect(page.start).toBe(pageSize);
  expect(page.active.book).toBeUndefined();
  expect(page.active.runs).toEqual([]);
  expect(page.active.managed).toBe(false);
  expect(rows.find((r) => r.book?.id === restore.id)?.runs).not.toHaveLength(0);
  expect(notebookPage(rows, true, book.name, '').active).toMatchObject({ name });
  expect(save).not.toHaveBeenCalled();
});

it('preserves dated observations and never detaches on denial, throttling or a missing list entry', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const [book] = plan.notebooks;
  const check = vi.spyOn(gateway, 'confirmMissing');
  const save = vi.spyOn(gateway, 'save');
  const previous = { at: '2026-12-07T12:03:04Z', name: 'Renamed' };
  const last = new Map([[`${plan.workspaceId}/${book.id}`, previous]]);
  for (const state of ['unavailable', 'denied'] as const) {
    const inventory: Inventory = {
      runs: [],
      available: [],
      schedules: {},
      problems: ['Cannot read'],
      notebookStates: { [book.id]: state },
    };
    const rows = notebookCatalog(plan, inventory, { items: [], failed: true, status: 429 }, last);
    expect(rows).toHaveLength(plan.notebooks.length);
    expect(rows[0]).toMatchObject({ book, name: previous.name, lastSeen: previous.at, stale: true, state });
    expect(await unlinkMissing(gateway, plan, inventory, book)).toBeUndefined();
  }
  const fresh = notebookCatalog(plan, await gateway.inventory(plan), { items: [] }, last);
  expect(fresh[0]).toMatchObject({ book, state: 'available', stale: false });
  expect(check).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('blocks unlinking while referenced, then saves exactly one audited link removal after fresh confirmation', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const [book, other] = plan.notebooks;
  const inventory: Inventory = {
    runs: [],
    available: [],
    schedules: {},
    problems: [],
    notebookStates: { [book.id]: 'missing' },
  };
  const check = vi.spyOn(gateway, 'confirmMissing');
  const remove = vi.spyOn(gateway, 'deleteSchedule');
  const put = vi.spyOn(gateway, 'putSchedule');
  expect(await unlinkMissing(gateway, plan, inventory, book)).toBeUndefined();
  const pending = { notebookId: book.id, requested: new Date().toISOString() };
  const protectedPlan = await gateway.save({
    ...plan,
    pending,
    rules: plan.rules.filter((r) => r.notebookId !== book.id),
  });
  expect(await unlinkMissing(gateway, protectedPlan, inventory, book)).toBeUndefined();
  const safe = await gateway.save({ ...protectedPlan, pending: { ...pending, notebookId: other.id } });
  const save = vi.spyOn(gateway, 'save');
  const observed = { ...inventory, schedules: { [book.id]: await gateway.listSchedules(book.id) } };
  expect(await unlinkMissing(gateway, safe, observed, book)).toBeUndefined();
  expect(check).not.toHaveBeenCalled();
  expect(await unlinkMissing(gateway, safe, inventory, book)).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
  check.mockResolvedValueOnce(true);
  const result = await unlinkMissing(gateway, safe, inventory, book);
  expect(result).toMatchObject({
    pending: safe.pending,
    notebooks: safe.notebooks.slice(1),
    rules: safe.rules,
    detached: [{ bookId: book.id, at: expect.stringMatching(/Z$/) }],
  });
  expect(await unlinkMissing(gateway, safe, inventory, book)).toBeUndefined();
  expect(save).toHaveBeenCalledTimes(1);
  expect(remove).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});
