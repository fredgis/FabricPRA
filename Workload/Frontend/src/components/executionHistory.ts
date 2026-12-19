import { filterRuns, keyOf } from '../model';
import { reconcile, upcoming } from '../schedules';
import type { Inventory, Item, Plan, Run } from '../types';
import type { ExecutionQuery } from '../../../contracts';

export const initialHistory = {
  query: '',
  status: '',
  workspace: '',
  source: '',
  integrity: '',
  exercise: '',
  dataDate: false,
  start: undefined as string | undefined,
  end: undefined as string | undefined,
  expanded: false,
  page: 1,
  pageSize: 20,
};
export type HistoryFilters = typeof initialHistory;

const date = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);
export function period(filters: HistoryFilters, now: number) {
  return {
    start: filters.start ?? date(now - 6 * 86400000),
    end: filters.end ?? date(now),
  };
}

export function choices(plan: Plan, workspace: Item) {
  const workspaces = new Map([[workspace.id, workspace.name]]);
  const sources = new Map<string, string>();
  for (const book of [...plan.notebooks, ...(plan.previousNotebooks ?? [])]) {
    const target = book.restore?.target.workspace;
    if (target) workspaces.set(target.id, target.name);
    for (const source of book.sources) sources.set(keyOf(source), `${source.lake.name}/${source.path}`);
  }
  return { workspaces, sources };
}

export function historyRows(inventory: Inventory, filters: HistoryFilters, start: string, end: string) {
  const { query, status, workspace, source, integrity, exercise, dataDate } = filters;
  const scope: ExecutionQuery = {
    workspaceId: workspace,
    status,
    search: query.trim().toLowerCase(),
    from: start ? `${start}T00:00:00.000Z` : undefined,
    until: end ? new Date(Date.parse(`${end}T00:00:00Z`) + 86400000).toISOString() : undefined,
  };
  const names = new Map(inventory.available.map((b) => [b.id, b.name.toLowerCase()]));
  const dataDates = new Map<string, string>();
  const exercises = new Map<string, Run['status']>();
  // Resolve the exact backup/test pair before filtering. A newer test may run in a different workspace.
  if (exercise || dataDate) {
    for (const run of inventory.runs) {
      const { restore } = run.book;
      if (restore) {
        const key = `${restore.point}/${restore.digest}`;
        if (!exercises.has(key)) exercises.set(key, run.status);
      } else if (run.receipt) {
        dataDates.set(`${run.receipt.point}/${run.receipt.hash}`, run.receipt.asOf);
      }
    }
  }
  const rows = filterRuns(
    inventory.runs,
    dataDate ? { ...scope, from: undefined, until: undefined } : scope,
    names
  );
  return rows.filter(({ book, receipt, status }) => {
    if (source && !book.sources.some((s) => keyOf(s) === source)) return false;
    if (integrity && (receipt ? status : 'missing') !== integrity) return false;
    if (exercise) {
      if (book.restore || !receipt || status !== 'verified') return false;
      if ((exercises.get(`${receipt.point}/${receipt.hash}`) ?? 'none') !== exercise) return false;
    }
    if (dataDate) {
      const asOf = book.restore
        ? dataDates.get(`${book.restore.point}/${book.restore.digest}`)
        : receipt?.asOf;
      if (!asOf) return false;
      const instant = new Date(asOf).toISOString();
      if ((scope.from && instant < scope.from) || (scope.until && instant >= scope.until)) return false;
    }
    return true;
  });
}

export function nextBackup(plan: Plan, inventory: Inventory, now: number) {
  const { rows } = reconcile(plan, inventory, now);
  if (rows.some(({ status }) => status === 'unknown' || status === 'unsupported')) return undefined;
  return upcoming(rows, now, 1)[0] ?? null;
}

export function historyCsv(inventory: Inventory, filters: HistoryFilters, now: number, workspace: Item) {
  const { start, end } = period(filters, now);
  const rows = historyRows(inventory, filters, start, end);
  const names = new Map(inventory.available.map((n) => [n.id, n.name]));
  const quote = (input: string | undefined) => {
    const text = input ?? '';
    const safe = /^\s*[=+@-]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    [
      'Execution ID',
      'Status',
      'Notebook',
      'Workspace',
      'Started (UTC)',
      'Ended (UTC)',
      'Notebook ID',
      'Job',
      'Recovery point',
      'Manifest SHA-256',
    ],
    ...rows.map((r) => [
      r.id,
      r.status,
      names.get(r.book.id) ?? r.book.name,
      r.book.restore?.target.workspace.name ?? workspace.name,
      r.started,
      r.ended,
      r.book.id,
      r.book.restore ? 'Restore test' : 'Backup',
      r.receipt?.point,
      r.receipt?.hash,
    ]),
  ]
    .map((row) => row.map(quote).join(','))
    .join('\r\n');
}
