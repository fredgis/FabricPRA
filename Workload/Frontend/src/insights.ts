import { backupPaths, count, keyOf, manifestPath, metrics } from './model';
import { exerciseEnd, expiredEvidence } from './recoveryEvidence';
import type { Check, Inventory, Item, Plan, Run, Source } from './types';

export type MapSelection = { kind: 'backup' | 'source'; key: string };
export const backupKey = (run: Run) => `${run.book.workspaceId}/${run.book.id}/${run.id}`;
export const sourceLabel = (s: Source) =>
  s.kind === 'delta' ? s.path.split('/').slice(1).join('.') : s.path;

type TestResult = { id: string; checkedAt: string; elapsed: number };
export type MappedObject = { source: Source; check?: Check; path?: string };
export type Backup = {
  key: string;
  run: Run;
  name: string;
  usable: boolean;
  expired: boolean;
  objects: MappedObject[];
  manifest?: string;
  test?: TestResult;
};
export type Occurrence = MappedObject & { backup: Backup };
export type ObjectHistory = {
  source: Source;
  notebooks: Item[];
  entries: Occurrence[];
  copies: number;
  volume: number;
  latest?: Occurrence;
  age?: number;
  withinRpo?: boolean;
};

function restoreTests(runs: Run[], plan: Plan, now: number) {
  const tests = new Map<string, TestResult>();
  for (const run of runs) {
    const restore = run.book.restore;
    const checkedAt = exerciseEnd(run);
    if (
      !restore ||
      !run.ended ||
      !checkedAt ||
      run.status !== 'verified' ||
      !run.receipt ||
      expiredEvidence(run, now)
    )
      continue;
    const end = Date.parse(checkedAt);
    const elapsed = end - Date.parse(restore.confirmedAt ?? run.started);
    if (!(elapsed >= 0 && end <= now && now - end <= (plan.maxExerciseDays ?? 30) * 86400000)) continue;
    const key = `${restore.point}/${restore.digest}`;
    const previous = tests.get(key);
    if (!previous || Date.parse(previous.checkedAt) < end) tests.set(key, { id: run.id, checkedAt, elapsed });
  }
  return tests;
}

/** The inventory already contains validated receipts bound to their original notebook revisions. */
export function buildInsights(plan: Plan, inventory: Inventory, now: number) {
  const stale = new Set(inventory.staleBooks);
  const names = new Map(inventory.available.map((b) => [b.id, b.name]));
  const readable = (id: string) =>
    !stale.has(id) && (inventory.notebookStates?.[id] ?? 'available') === 'available';
  const linked = new Set(plan.notebooks.filter((b) => readable(b.id)).map((b) => b.id));
  const incomplete = !!inventory.problems.length || linked.size !== plan.notebooks.length;
  const runs = inventory.runs.filter((r) => linked.has(r.book.id));
  const tests = restoreTests(runs, plan, now);
  const backups: Backup[] = [];
  const objects = new Map<string, ObjectHistory>();
  function history(source: Source) {
    const key = keyOf(source);
    let row = objects.get(key);
    if (!row) {
      row = { source, notebooks: [], entries: [], copies: 0, volume: 0 };
      objects.set(key, row);
    }
    return row;
  }
  for (const book of plan.notebooks) {
    if (book.restore || book.retry || !linked.has(book.id)) continue;
    const item = { id: book.id, name: names.get(book.id) ?? book.name };
    for (const s of book.sources) history(s).notebooks.push(item);
  }
  for (const run of runs) {
    const { book, receipt } = run;
    if (book.restore) continue;
    const expired = expiredEvidence(run, now);
    const usable = run.status === 'verified' && !!receipt && !expired;
    const paths = receipt ? backupPaths(book) : [];
    const backup: Backup = {
      key: backupKey(run),
      run,
      name: names.get(book.id) ?? book.name,
      expired,
      usable,
      manifest: receipt && manifestPath(book.destination, plan.itemId, receipt.point),
      test: receipt && usable ? tests.get(`${receipt.point}/${receipt.hash}`) : undefined,
      objects: book.sources.map((source, i) => ({ source, check: receipt?.checks[i], path: paths[i] })),
    };
    backups.push(backup);
    for (const object of backup.objects) {
      const row = history(object.source);
      const entry = { ...object, backup };
      row.entries.push(entry);
      if (!usable || !receipt || !object.check?.ok) continue;
      row.copies++;
      row.volume += object.check.bytes;
      // A late retry may have an older source time than a backup that finished first.
      const age = now - Date.parse(receipt.asOf);
      if (age >= 0 && (row.age === undefined || age < row.age)) {
        row.latest = entry;
        row.age = age;
        row.withinRpo = plan.rpo ? age <= plan.rpo * 60000 : undefined;
      }
    }
  }
  const sources = Array.from(objects.values());
  const tables = sources.filter((row) => row.source.kind === 'delta');
  const usable = backups.filter((b) => b.usable);
  return {
    backups,
    objects,
    tables,
    incomplete,
    summary: metrics(runs, now),
    volume: sources.reduce((n, row) => n + row.volume, 0),
    files: usable.reduce((n, b) => n + (count(b.run, 'verified') ?? 0), 0),
    points: usable.length,
    tested: usable.filter((b) => b.test).length,
  };
}

export type Insights = ReturnType<typeof buildInsights>;
