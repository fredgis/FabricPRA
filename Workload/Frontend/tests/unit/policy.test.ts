import { describe, expect, it } from 'vitest';
import { advanceInbox, acknowledge, claimDelivery, type Inbox, type Store } from '../../src/alertInbox';
import { DemoGateway, demoTime } from '../../src/clients/DemoGateway';
import { metrics, objectives } from '../../src/model';
import { assess, transition } from '../../src/policy';
import { recoverySelection, monitoredPlan, keepMonitoring } from '../../src/recoveryScope';
import { recoveryReport } from '../../src/recoveryReport';
import { exportTemplate, parseTemplate, bindTemplate } from '../../src/portable';
import { historyRows, initialHistory } from '../../src/components/executionHistory';

describe('recovery policy', () => {
  it('keeps evidence scoped to the verified deployment on save, reopen, or upgrading an unmeasured plan', async () => {
    const gateway = await DemoGateway.create();
    const saved = await gateway.load();
    const { runs } = await gateway.inventory(saved);
    const original = saved.notebooks[0];
    const sources = saved.sources.slice(0, 2);
    const other = { ...original, id: crypto.randomUUID(), signature: 'c'.repeat(64), name: 'Other', sources };
    const changed = { ...saved, sources, notebooks: [other, ...saved.notebooks] };
    const persisted = await gateway.save(keepMonitoring(saved, changed));
    expect(persisted.sources).toHaveLength(2);
    expect(monitoredPlan(await gateway.load()).sources).toEqual(original.sources);
    const view = recoverySelection(persisted, runs, demoTime);
    expect(view.book?.id).toBe(original.id);
    expect(recoveryReport(view.plan, runs, demoTime, true)).toMatchObject({
      ageMs: 7200000,
      restoreMs: 1380000,
      scope: original.sources.map((s) => s.path),
    });
    const fresh = recoverySelection(persisted, runs, demoTime, other.id);
    expect(objectives(fresh.plan, runs, demoTime)).toMatchObject({ latest: undefined, elapsed: undefined });
    const oldView = recoverySelection(changed, runs, demoTime);
    expect(oldView.book?.id).toBe(original.id);
    expect(oldView.fallback).toBe(true);
    expect(objectives(monitoredPlan(changed), runs, demoTime).latest).toBeUndefined();
    expect(recoverySelection(changed, [], demoTime).book?.id).toBe(other.id);
    expect(recoverySelection(changed, runs, demoTime, undefined, false).fallback).toBe(false);
    expect(recoverySelection(changed, runs, demoTime, other.id).book?.id).toBe(other.id);
    const third = {
      ...other,
      id: crypto.randomUUID(),
      signature: 'd'.repeat(64),
      sources: saved.sources.slice(0, 1),
    };
    const yetAnother = keepMonitoring(changed, {
      ...changed,
      sources: third.sources,
      notebooks: [third, ...changed.notebooks],
    });
    expect(recoverySelection(yetAnother, runs, demoTime).book?.id).toBe(original.id);
    expect(monitoredPlan(yetAnother).sources).toEqual(other.sources);
  });
  it('delivers once per channel across workers and devices, preserves acknowledgements and ignores late evidence', async () => {
    let snapshot: Inbox | undefined;
    let revision = 0;
    const store: Store = {
      read: async () => ({ inbox: structuredClone(snapshot), etag: String(revision) }),
      save: async (next, tag) => {
        if (tag !== String(revision)) return false;
        snapshot = structuredClone(next);
        revision++;
        return true;
      },
    };
    const over = { rpo: 'over', rto: 'unknown' } as const;
    await Promise.all([advanceInbox(store, over, 1000), advanceInbox(store, over, 1001)]);
    const original = snapshot!.alerts.rpo!;
    const mails = await Promise.all([
      claimDelivery(store, 'rpo', original, 'mail'),
      claimDelivery(store, 'rpo', original, 'mail'),
    ]);
    expect(mails.filter(Boolean)).toHaveLength(1);
    expect(await claimDelivery(store, 'rpo', original, 'fabric')).toBe(true);
    expect(await claimDelivery(store, 'rpo', original, 'fabric')).toBe(false);
    await acknowledge(store, 'rpo', original, 2000);
    const next = await advanceInbox(store, { ...over, rpo: 'unknown' }, 3000);
    expect(next.alerts.rpo?.acknowledgedAt).toBe(2000);
    expect((await advanceInbox(store, { ...over, rpo: 'met' }, 4000)).alerts.rpo?.resolvedAt).toBe(4000);
    expect((await advanceInbox(store, over, 2500)).alerts.rpo?.resolvedAt).toBe(4000);
    const fresh = await advanceInbox(store, over, 5000);
    await expect(acknowledge(store, 'rpo', original, 6000)).rejects.toThrow(/changed/);
    expect(await claimDelivery(store, 'rpo', fresh.alerts.rpo!, 'mail')).toBe(true);
  });
  it('measures to the last object check, excluding Spark shutdown', async () => {
    const g = await DemoGateway.create();
    const plan = await g.load();
    const { runs } = await g.inventory(plan);
    const exercise = runs.find((r) => r.book.restore)!;
    exercise.ended = new Date(Date.parse(exercise.ended!) + 120000).toISOString();
    expect(objectives(plan, runs, demoTime).elapsed).toBe(23 * 60000);
  });
  it('keeps expired successes in the rate, not in the usable point or the RPO and RTO', async () => {
    const g = await DemoGateway.create();
    const plan = await g.load();
    const { runs } = await g.inventory(plan);
    const { latest, exercise } = objectives(plan, runs, demoTime);
    latest.receipt!.expiresAt = new Date(demoTime).toISOString();
    expect(metrics([latest], demoTime).rate).toBe(100);
    expect(objectives(plan, [latest, exercise!], demoTime)).toMatchObject({
      latest: undefined,
      age: undefined,
      elapsed: undefined,
    });
    expect(objectives(plan, runs, demoTime).age).toBeGreaterThan(7200000);
  });

  it('filters 21 results across a daylight saving change, by exact plan scope and current name before counting', async () => {
    const g = await DemoGateway.create();
    const plan = await g.load();
    const inventory = await g.inventory(plan);
    const copy = metrics(inventory.runs).latest;
    const before = Date.parse('2026-03-28T23:59:59.999Z');
    const runs = Array.from({ length: 23 }, (_, i) => ({
      ...copy,
      id: crypto.randomUUID(),
      started: new Date(i === 22 ? before + 86400001 : before + i).toISOString(),
    }));
    inventory.runs = [...runs, inventory.runs.find((r) => r.book.restore)!];
    inventory.available = [{ id: copy.book.id, name: 'Renamed daily' }];
    const matches = historyRows(
      inventory,
      { ...initialHistory, workspace: plan.workspaceId, query: 'renAMED' },
      '2026-03-29',
      '2026-03-29'
    );
    expect(matches).toEqual(runs.slice(1, 22));
    expect(metrics(matches).successful).toBe(21);
  });
  it('distinguishes disabled, unknown, expired, over and met at the exact limit', async () => {
    const g = await DemoGateway.create();
    const plan = await g.load();
    const { runs } = await g.inventory(plan);
    const now = objectives(plan, runs, demoTime);
    expect(assess(now.age, 0).state).toBe('unset');
    expect(assess(undefined, 30).state).toBe('unknown');
    expect(assess(now.age, 60)).toMatchObject({ state: 'over', deltaMs: 3600000 });
    expect(assess(now.age, 120).state).toBe('met');
    const stale = objectives({ ...plan, maxExerciseDays: 1 }, runs, demoTime + 86400000);
    expect(stale.stale).toBe(true);
    expect(assess(stale.elapsed, 30, stale.stale).state).toBe('expired');
  });
  it('deduplicates an incident, retains acknowledgement across a partial copy and signals recovery once', () => {
    const opened = transition(undefined, 'over', 1000);
    expect(opened.event).toBe('opened');
    const ack = { ...opened.incident!, acknowledgedAt: 1100 };
    expect(transition(ack, 'over', 2000)).toEqual({ incident: ack });
    expect(transition(ack, 'unknown', 2500)).toEqual({ incident: ack });
    const resolved = transition(ack, 'met', 4000);
    expect(resolved.event).toBe('resolved');
    expect(transition(resolved.incident, 'met', 5000).event).toBeUndefined();
    expect(transition(resolved.incident, 'over', 6000).incident?.openedAt).toBe(6000);
  });
});

it('round-trips portable intent, requires explicit rebinding and does not replace live links or remote schedules', async () => {
  const g = await DemoGateway.create();
  const plan = await g.load();
  const encoded = exportTemplate(plan);
  for (const id of [
    plan.itemId,
    plan.workspaceId,
    plan.notebooks[0].id,
    plan.sources[0].lake.id,
    plan.rules[0].remoteId!,
  ])
    expect(encoded).not.toContain(id);
  const parsed = parseTemplate(encoded);
  expect(() => bindTemplate(plan, parsed, {})).toThrow(/lakehouse/i);
  const lake = { id: crypto.randomUUID(), name: 'Rebound' };
  const result = bindTemplate(plan, parsed, { '1': lake });
  expect(result.sources.every((s) => s.lake.id === lake.id)).toBe(true);
  expect(result.notebooks).toEqual(plan.notebooks);
  expect(result.rules).toEqual(plan.rules);
  expect(result.revision).toBe(plan.revision);
  expect(() => parseTemplate(encoded.replace('Files/miniTPCH/', 'Files/../'))).toThrow();
  expect(() => parseTemplate(encoded.replace('retailrecovery', 'https://wrong.example'))).toThrow();
});
