import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '../context/WorkloadContext';
import { notebookCatalog, type CatalogRead, type CatalogRow, type Observation } from '../notebookCatalog';
import type { Gateway, NativeSchedule } from '../types';

const statusOf = (error: unknown) => Number((error as { status?: number })?.status) || undefined;

// A run navigates to Executions. Keep the user's place only for this open editor, never in the saved plan.
const sessions = new WeakMap<
  Gateway,
  {
    scope: string;
    selected: string;
    query: string;
    all: boolean;
    last: Map<string, Observation>;
  }
>();

export function useNotebookCatalog() {
  const { gateway, treeKey, plan, inventory, refreshFailed, loading, observedAt } = useEditor();
  const scope = `${gateway.context.workspace.id}/${gateway.context.itemId}`;
  const cached = sessions.get(gateway);
  const initial = cached?.scope === scope ? cached : undefined;
  const [selected, select] = useState(initial?.selected ?? '');
  const [query, search] = useState(initial?.query ?? '');
  const [all, setAll] = useState(initial?.all ?? false);
  const [attempt, setAttempt] = useState(0);
  const [reading, setReading] = useState(!!gateway.listNotebooks);
  const [catalog, setCatalog] = useState<CatalogRead>({ items: [] });
  const last = useRef(initial?.last ?? new Map<string, Observation>()).current;
  useEffect(() => {
    sessions.set(gateway, { scope, selected, query, all, last });
  }, [gateway, scope, selected, query, all, last]);
  useEffect(() => {
    if (!gateway.listNotebooks) return;
    let active = true;
    setReading(true);
    gateway
      .listNotebooks()
      .then(
        (items) => {
          if (active) setCatalog({ items, at: new Date(gateway.sampleTime ?? Date.now()).toISOString() });
        },
        (error) => {
          if (active) setCatalog((previous) => ({ ...previous, failed: true, status: statusOf(error) }));
        }
      )
      .finally(() => {
        if (active) setReading(false);
      });
    return () => {
      active = false;
    };
  }, [gateway, attempt, treeKey]);
  const rows = useMemo(
    () => notebookCatalog(plan, inventory, catalog, last, refreshFailed),
    [plan, inventory, catalog, last, refreshFailed]
  );
  useEffect(() => {
    if (loading || refreshFailed || !observedAt) return;
    for (const row of rows) {
      if (row.book && !row.stale)
        last.set(row.key, {
          name: row.name,
          at: inventory.lastSeen?.[row.id] ?? new Date(observedAt).toISOString(),
        });
    }
  }, [last, rows, inventory, observedAt, loading, refreshFailed]);
  return {
    rows,
    reading,
    catalog,
    selected,
    select,
    query,
    search,
    all,
    setAll,
    retryCatalog: () => setAttempt((n) => n + 1),
  };
}

type ScheduleRead = { items?: NativeSchedule[]; at?: string; failed?: boolean; status?: number };

/** Only the selected, unlinked workspace item needs an extra scheduler read. Serialize rapid selection changes. */
export function useWorkspaceSchedules(selected?: CatalogRow) {
  const { gateway, treeKey } = useEditor();
  const [attempt, setAttempt] = useState(0);
  const [cache, setCache] = useState<Record<string, ScheduleRead>>({});
  const [reading, setReading] = useState<string>();
  const queue = useRef(Promise.resolve());
  const id = selected && !selected.book && !selected.stale ? selected.id : undefined;
  useEffect(() => {
    setReading(id);
    if (!id) return;
    let active = true;
    queue.current = queue.current.then(async () => {
      if (!active) return;
      try {
        const items = await gateway.listSchedules(id);
        const at = new Date(gateway.sampleTime ?? Date.now()).toISOString();
        if (active) setCache((last) => ({ ...last, [id]: { items, at } }));
      } catch (error) {
        if (active)
          setCache((last) => ({
            ...last,
            [id]: { at: last[id]?.at, failed: true, status: statusOf(error) },
          }));
      } finally {
        if (active) setReading(undefined);
      }
    });
    return () => {
      active = false;
    };
  }, [gateway, treeKey, id, attempt]);
  return { cache, reading, retrySchedules: () => setAttempt((n) => n + 1) };
}
