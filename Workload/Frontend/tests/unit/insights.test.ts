import { expect, it } from 'vitest';
import { DemoGateway, demoTime } from '../../src/clients/DemoGateway';
import { buildInsights } from '../../src/insights';
import { mapDocument, mapMarkdown } from '../../src/insightExport';
import { keyOf } from '../../src/model';

it('indexes every backup and distinct Delta table without treating a restore or partial run as a copy', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const inventory = await gateway.inventory(plan);
  const view = buildInsights(plan, inventory, demoTime);
  expect(view.backups).toHaveLength(11);
  expect(view.summary).toMatchObject({ finished: 8, successful: 6, active: 3, rate: 75 });
  expect(view.tables).toHaveLength(4);
  const partial = view.backups.find((b) => b.run.status === 'partial')!;
  const source = partial.run.book.sources.find((s) => s.path.endsWith('t_region'))!;
  const table = view.objects.get(keyOf(source))!;
  expect(table.entries.some((e) => e.backup === partial)).toBe(true);
  expect(table.latest?.backup.run.receipt?.asOf).toBe(new Date(demoTime - 7200000).toISOString());
  expect(table.latest?.backup.test?.elapsed).toBe(23 * 60000);
  expect(table.age).toBe(7200000);
  expect(table.withinRpo).toBe(false);
  expect(view.tables.every((t) => t.latest?.backup.usable)).toBe(true);
});

it('exports the exact revision and legacy storage path, never another table, owner or guessed point', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const inventory = await gateway.inventory(plan);
  const view = buildInsights(plan, inventory, demoTime);
  const old = view.backups.find((b) => b.usable && b.run.book.layout !== 'named')!;
  const context = { plan, workspace: gateway.context.workspace, now: demoTime, demo: true };
  const backup = mapDocument(context, old);
  expect(backup.type).toBe('backup');
  expect(backup.backups[0].objects[0].backupPath).toBe('data/0');
  expect(mapMarkdown(backup)).toContain(`/fabricpra/${plan.itemId}/${old.run.receipt!.point}/data/0`);
  const table = view.tables.find((row) => row.source.path === 'Tables/dbo/t_region')!;
  const result = mapDocument(context, table);
  expect(result.type).toBe('table');
  expect(result.backups.length).toBeGreaterThan(1);
  expect(
    result.backups.every((b) => b.objects.length === 1 && b.objects[0].sourcePath === table.source.path)
  ).toBe(true);
  expect(result.backups.find((b) => b.status === 'running')).toMatchObject({
    point: null,
    objects: [{ adlsPath: null }],
  });
  expect(JSON.stringify(result)).not.toContain('t_supplier');
  expect(mapMarkdown(result)).toContain('Tables/dbo/t_region');
  expect(mapMarkdown(result)).not.toContain('t_supplier');
  expect(mapMarkdown(result)).toContain('```mermaid\nflowchart LR');
  expect(mapMarkdown(result)).toContain('origin --> object0 --> target0');
  result.backups[0].notebook.name = 'x"]\n```\n[other](https://example.org)|z';
  expect(mapMarkdown(result)).not.toContain('\n[other]');
  expect(mapMarkdown(result)).not.toContain('x"]\n```');
});

it('keeps same-named tables separate and excludes expired points, stale books and mismatched tests', async () => {
  const gateway = await DemoGateway.create();
  const plan = await gateway.load();
  const inventory = await gateway.inventory(plan);
  const [main, old, other, restore] = plan.notebooks;
  const original = main.sources.find((s) => s.kind === 'delta')!;
  const moved = { ...original, lake: { id: crypto.randomUUID(), name: 'Another lake' } };
  old.sources = [moved];
  inventory.runs = inventory.runs.filter((r) => r.book.id !== old.id);
  inventory.staleBooks = [other.id];
  const latest = inventory.runs.find((r) => r.receipt?.point === restore.restore?.point)!;
  const test = inventory.runs.find((r) => r.book.restore)!;
  test.book.restore!.digest = 'b'.repeat(64);
  const view = buildInsights(plan, inventory, demoTime);
  expect(view.incomplete).toBe(true);
  expect(view.tables).toHaveLength(5);
  expect(view.objects.get(keyOf(moved))?.entries).toEqual([]);
  expect(view.backups.some((b) => b.run.book.id === other.id)).toBe(false);
  expect(view.tested).toBe(0);
  latest.receipt!.expiresAt = new Date(demoTime).toISOString();
  const refreshed = buildInsights(plan, inventory, demoTime);
  expect(refreshed.backups.find((b) => b.run === latest)).toMatchObject({ expired: true, usable: false });
  expect(refreshed.objects.get(keyOf(original))?.age).toBeGreaterThan(7200000);
});
