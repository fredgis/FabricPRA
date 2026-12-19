import { pendingFor, validatePlan } from './model';
import type { Deployment, Gateway, Inventory, Item, Plan, Run } from './types';

export type WorkspaceNotebook = Item & { managed: boolean };
export type CatalogRead = { items: WorkspaceNotebook[]; at?: string; failed?: boolean; status?: number };
export type Observation = { name: string; at: string };
export type CatalogRow = WorkspaceNotebook & {
  key: string;
  workspaceId: string;
  book?: Deployment;
  state: NonNullable<Inventory['notebookStates']>[string];
  lastSeen?: string;
  runs: Run[];
  stale: boolean;
};

const keyOf = (workspace: string, item: string) => `${workspace}/${item}`;

/** Start with every saved link, including exercises in other workspaces. A listing is not proof of absence. */
export function notebookCatalog(
  plan: Plan,
  inventory: Inventory,
  catalog: CatalogRead,
  previous: Map<string, Observation> = new Map(),
  failed = false
) {
  const rows = new Map<string, CatalogRow>();
  const items = new Map(catalog.items.map((n) => [keyOf(plan.workspaceId, n.id), n]));
  const names = new Map(inventory.available.map((n) => [n.id, n.name]));
  const staleBooks = new Set(inventory.staleBooks);
  const histories = new Map<string, Run[]>();
  for (const run of inventory.runs) {
    const key = keyOf(run.book.workspaceId, run.book.id);
    const history = histories.get(key) ?? [];
    history.push(run);
    histories.set(key, history);
  }
  for (const book of plan.notebooks) {
    const key = keyOf(book.workspaceId, book.id);
    const prior = previous.get(key);
    const item = items.get(key);
    const state = failed
      ? 'unavailable'
      : (inventory.notebookStates?.[book.id] ?? (names.has(book.id) ? 'available' : 'unavailable'));
    const runs = histories.get(key)?.sort((a, b) => Date.parse(b.started) - Date.parse(a.started));
    const stale =
      state !== 'available' ||
      staleBooks.has(book.id) ||
      (!runs && !inventory.lastSeen?.[book.id] && inventory.problems.length > 0);
    rows.set(key, {
      book,
      key,
      id: book.id,
      workspaceId: book.workspaceId,
      name: names.get(book.id) ?? item?.name ?? prior?.name ?? book.name,
      managed: item?.managed ?? true,
      state,
      stale,
      lastSeen: inventory.lastSeen?.[book.id] ?? prior?.at,
      runs: runs ?? [],
    });
  }
  for (const [key, item] of items) {
    if (rows.has(key)) continue;
    rows.set(key, {
      ...item,
      key,
      workspaceId: plan.workspaceId,
      state: catalog.failed ? 'unavailable' : 'available',
      lastSeen: catalog.at,
      stale: !!catalog.failed,
      runs: [],
    });
  }
  return [...rows.values()];
}

export const pageSize = 20;

/** Filter after the full paged listing is merged. The stable ID, never a display name, selects the page. */
export function notebookPage(rows: CatalogRow[], all: boolean, search: string, selected: string) {
  const query = search.trim().toLocaleLowerCase();
  const matches = rows.filter(
    (r) =>
      (all || r.book || r.managed) &&
      [r.id, r.name, r.book?.name].some((s) => s?.toLocaleLowerCase().includes(query))
  );
  const index = Math.max(
    0,
    matches.findIndex((r) => r.key === selected)
  );
  const start = index - (index % pageSize);
  return { matches, start, active: matches[index], visible: matches.slice(start, start + pageSize) };
}

export function detachBlocker(plan: Plan, inventory: Inventory, book: Deployment) {
  if (
    pendingFor(plan, book.id) ||
    inventory.runs.some(
      (r) =>
        r.book.workspaceId === book.workspaceId &&
        r.book.id === book.id &&
        ['running', 'queued'].includes(r.status)
    )
  )
    return 'pending';
  if (plan.rules.some((r) => r.notebookId === book.id) || inventory.schedules[book.id]?.length)
    return 'schedule';
}

/** Called only by the explicit confirmation dialog. Re-read the authoritative plan and check absence again. */
export async function unlinkMissing(gateway: Gateway, plan: Plan, inventory: Inventory, book: Deployment) {
  if (
    !gateway.context.canWrite ||
    gateway.context.canExecute === false ||
    !gateway.confirmMissing ||
    book.restore ||
    book.workspaceId !== plan.workspaceId ||
    inventory.notebookStates?.[book.id] !== 'missing'
  )
    return;
  validatePlan(plan, gateway.context);
  const latest = await gateway.load();
  validatePlan(latest, gateway.context);
  const linked = latest.notebooks.find(
    (n) => n.id === book.id && n.workspaceId === book.workspaceId && n.signature === book.signature
  );
  if (!linked || latest.revision !== plan.revision || detachBlocker(latest, inventory, linked)) return;
  if (!(await gateway.confirmMissing(linked))) return;
  return gateway.save({
    ...latest,
    objectiveNotebookId: latest.objectiveNotebookId === linked.id ? undefined : latest.objectiveNotebookId,
    notebooks: latest.notebooks.filter((n) => n.id !== linked.id),
    previousNotebooks: latest.previousNotebooks?.filter((n) => n.id !== linked.id),
    detached: [...(latest.detached ?? []), { bookId: linked.id, at: new Date().toISOString() }],
  });
}
