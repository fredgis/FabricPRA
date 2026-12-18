import { expect, it, vi } from 'vitest';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { asNative, blankRule, changeSchedule, nextTimes, previewTimes, reconcile } from '../../src/schedules';
import type { Rule } from '../../src/types';

it('previews the exact UTC trigger across the weekend and clock changes', () => {
  const now = Date.parse('2026-03-23T12:00:00Z');
  const rule: Rule = { ...blankRule(), name: 'UTC', cadence: 'Weekly', days: ['Monday', 'Wednesday'] };
  expect(previewTimes(rule, now).map((t) => t.toISOString())).toEqual([
    '2026-03-25T09:00:00.000Z',
    '2026-03-30T09:00:00.000Z',
    '2026-04-01T09:00:00.000Z',
  ]);
  expect(asNative(rule, now).configuration).toMatchObject({
    startDateTime: '2026-03-25T09:00:00',
    type: 'Weekly',
    weekdays: rule.days,
  });
  expect(nextTimes({ ...rule, end: '2026-03-24T23:59:59' }, now)).toEqual([]);
  expect(() => asNative({ ...rule, cadence: 'once' as Rule['cadence'] })).toThrow(/Unsupported/);
  const interval = { ...rule, cadence: 'Cron' as const, minutes: 10 };
  expect(previewTimes(interval, now)[0].toISOString()).toBe('2026-03-23T12:10:00.000Z');
});

it('never writes drafts to Fabric, then stages paused, activates and verifies the real ID', async () => {
  const port = await DemoGateway.create();
  const write = vi.spyOn(port, 'putSchedule');
  const draft = { ...blankRule(), name: 'No trigger' };
  const saved = await changeSchedule(port, await port.load(), draft);
  expect(write).not.toHaveBeenCalled();
  const next = await changeSchedule(port, saved, { ...draft, notebookId: saved.notebooks[0].id });
  const last = next.rules.at(-1)!;
  expect(last.remoteId).not.toBe(last.id);
  expect(write.mock.calls.map((c) => [c[1].enabled, c[2]])).toEqual([
    [false, undefined],
    [true, last.remoteId],
  ]);
  const paused = await changeSchedule(port, next, { ...last, enabled: false });
  expect(reconcile(paused, await port.inventory(paused)).rows.at(-1)?.status).toBe('paused');
  await changeSchedule(port, paused, last, true);
  expect((await port.listSchedules(last.notebookId!)).some((s) => s.id === last.remoteId)).toBe(false);
});

it('compensates a failed move without leaving two active triggers', async () => {
  const port = await DemoGateway.create();
  const plan = await port.load();
  const old = plan.rules[0],
    target = plan.notebooks[1].id;
  const oldList = await port.listSchedules(old.notebookId!),
    targetList = await port.listSchedules(target);
  const original = port.putSchedule.bind(port);
  const writes = vi.spyOn(port, 'putSchedule').mockImplementation(async (book, body, id) => {
    if (book === target && body.enabled) throw new Error('Quota');
    return original(book, body, id);
  });
  await expect(changeSchedule(port, plan, { ...old, notebookId: target })).rejects.toThrow('Quota');
  expect(writes.mock.calls.map(([book, c]) => [book, c.enabled])).toEqual([
    [target, false],
    [old.notebookId, false],
    [target, true],
    [old.notebookId, true],
  ]);
  expect(await port.listSchedules(old.notebookId!)).toEqual(oldList);
  expect(await port.listSchedules(target)).toEqual(targetList);
  expect(await port.load()).toEqual(plan);
});
