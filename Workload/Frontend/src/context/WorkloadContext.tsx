import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  currentGenerator,
  definitionKey,
  errorText,
  normalize,
  pendingFields,
  pendingRequests,
  reconcilePending,
} from '../model';
import { PlanCommands } from '../operations';
import {
  awaitingResult,
  monitoredPlan,
  recoveryReading,
  recoverySelection,
  type RecoveryReading,
} from '../recoveryScope';
import { initialHistory } from '../components/executionHistory';
import type { MapSelection } from '../insights';
import { RequestError } from '../clients/FabricClient';
import type { Deployment, Gateway, Inventory, Plan, Rule, Run, RunRequest, Selection } from '../types';

export type Page = 'Configuration' | 'Executions' | 'Insights' | 'Schedules' | 'Notebooks';
export type Panel =
  | { kind: 'deployed'; book: Deployment }
  | { kind: 'edit'; rule?: Rule; book?: Deployment; assign?: boolean }
  | { kind: 'delete'; rule: Rule }
  | { kind: 'detail' | 'restore'; run: Run }
  | { kind: 'map'; selection: MapSelection }
  | { kind: 'objectives'; monitored?: boolean }
  | { kind: 'reset' | 'updateNotebook' | 'help' | 'about' | 'requests' | 'alerts' | 'activity' }
  | { kind: 'release'; request: RunRequest }
  | { kind: 'execute'; book?: Deployment };
type Notice = { message: string; error?: boolean };
type Layer = { panel: Panel; trigger: Element | null };
const empty: Inventory = { runs: [], problems: [], available: [], schedules: {} };
export const Words = createContext((label: string) => label);
export const useWords = () => useContext(Words);

export function useEditorState(gateway: Gateway, initial: Plan, modified: (value: boolean) => void) {
  const t = useWords();
  const [page, setPage] = useState<Page>(() =>
    gateway.demo && new URLSearchParams(location.search).get('view') === 'insights'
      ? 'Insights'
      : 'Configuration'
  );
  const currentPage = useRef<Page>(page);
  const selectPage = (tab: Page) => {
    currentPage.current = tab;
    setPage(tab);
  };
  const [history, setHistory] = useState(initialHistory);
  const [trends, setTrends] = useState(false);
  const [layers, setLayers] = useState<Layer[]>([]);
  const panel = layers.at(-1)?.panel;
  const previous = useRef(layers);
  const setPanel = useCallback((next?: Panel) => {
    const trigger = document.activeElement;
    setLayers((stack) => {
      if (!next) return [];
      const current = stack.at(-1);
      // Browsing the history strip changes the selection, not the depth of the drawer.
      if (next.kind === 'detail' && current?.panel.kind === 'detail')
        return [...stack.slice(0, -1), { ...current, panel: next }];
      return [...stack, { panel: next, trigger }];
    });
  }, []);
  useEffect(() => {
    const closed = previous.current[layers.length];
    previous.current = layers;
    if (!closed) return;
    const frame = requestAnimationFrame(() => {
      const { trigger } = closed;
      const target =
        trigger instanceof HTMLElement &&
        trigger !== document.body &&
        trigger.isConnected &&
        !trigger.matches(':disabled,[aria-disabled=true]')
          ? trigger
          : document.querySelector<HTMLElement>(
              layers.length ? '.sheet:not([inert])' : '.nav [role=tab][aria-selected=true]'
            );
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [layers]);
  const [saved, setSaved] = useState(initial);
  const [draft, setPlan] = useState(initial);
  const [selectionVisible, setSelectionVisible] = useState(false);
  const [inventory, setInventory] = useState(empty);
  const [observedAt, setObservedAt] = useState<number>();
  const [reading, setReading] = useState<RecoveryReading>();
  const [refreshFailed, setRefreshFailed] = useState(false);
  // Opening an item must not write to it. The next deliberate save persists the reconciled request.
  const basePlan = useMemo(() => reconcilePending(saved, inventory.runs), [saved, inventory.runs]);
  const [scope, setScope] = useState<string>();
  const policyPlan = useMemo(() => monitoredPlan(basePlan), [basePlan]);
  const recovery = useMemo(() => {
    const complete = !refreshFailed && !inventory.problems.length && !inventory.staleBooks?.length;
    const runs = reading?.runs ?? inventory.runs;
    const at = reading?.at ?? observedAt;
    return {
      ...recoverySelection(basePlan, runs, at ?? 0, scope, complete),
      runs,
      at,
      held: runs !== inventory.runs || at !== observedAt,
    };
  }, [basePlan, inventory, observedAt, scope, refreshFailed, reading]);
  const staged = useMemo(
    () => (draft === saved ? basePlan : reconcilePending(draft, inventory.runs)),
    [draft, saved, basePlan, inventory.runs]
  );
  const [edit, setEdit] = useState<{ id: string; signature: string; selection: Selection }>();
  const editing = edit && basePlan.notebooks.find((b) => b.id === edit.id && b.signature === edit.signature);
  const previewPlan = useMemo(
    () =>
      editing && edit
        ? { ...basePlan, ...edit.selection }
        : selectionVisible
          ? staged
          : { ...staged, sources: [] },
    [basePlan, editing, edit, selectionVisible, staged]
  );
  const plan = page === 'Configuration' ? previewPlan : basePlan;
  const [notice, notify] = useState<Notice>();
  const [working, setWorking] = useState('');
  const [deploymentResult, setDeploymentResult] = useState<{ book: Deployment } | { error: string }>();
  const [activity, setActivity] = useState<
    { actor: string; action: string; result: 'ok' | 'error'; at: string; reference: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [poll, setPoll] = useState<{ when: number; until: number }>();
  const [treeKey, setTreeKey] = useState(0);
  const lock = useRef(false);
  const request = useRef<{ controller: AbortController; background: boolean }>();
  const [visible, setVisible] = useState(!document.hidden);
  const [, setAccessRevision] = useState(0);
  const source = useRef(initial);
  const commands = useMemo(() => new PlanCommands(gateway), [gateway]);
  const readable = gateway.context.canRead !== false;
  const writable = readable && gateway.context.canWrite;
  const canExecute = writable && gateway.context.canExecute !== false;
  const refreshPermissions = useCallback(async () => {
    try {
      return (await gateway.refreshPermissions?.()) ?? gateway.context;
    } finally {
      setAccessRevision((version) => version + 1);
    }
  }, [gateway]);
  const busy = !!working;
  const editDirty =
    !!editing &&
    definitionKey(previewPlan) !==
      definitionKey({ ...basePlan, sources: editing.sources, destination: editing.destination });
  const upgradeAvailable = !!editing && editing.generator !== currentGenerator;
  const dirty = saved !== draft || editDirty;
  useEffect(() => {
    modified(dirty || busy);
    return () => modified(false);
  }, [dirty, busy, modified]);
  const commit = useCallback((p: Plan) => {
    source.current = p;
    setSaved(p);
    setPlan(p);
  }, []);
  const refresh = useCallback(
    async (refreshEvidence = false, { background = false, includeSchedules = true } = {}) => {
      if (gateway.context.canRead === false || (background && request.current)) return;
      request.current?.controller.abort();
      const controller = new AbortController();
      const { signal } = controller;
      request.current = { controller, background };
      setLoading(!background);
      try {
        const next = await gateway.inventory(source.current, {
          refreshEvidence,
          signal,
          includeSchedules,
        });
        if (signal.aborted) return;
        setLayers((stack) => {
          const inaccessible = stack.findIndex(
            ({ panel }) =>
              'run' in panel && ['denied', 'missing'].includes(next.notebookStates?.[panel.run.book.id] ?? '')
          );
          return inaccessible < 0 ? stack : stack.slice(0, inaccessible);
        });
        setInventory((last) => {
          if (includeSchedules) return next;
          const schedules = Object.fromEntries(
            Object.entries(last.schedules).filter(
              ([id]) => !['denied', 'missing'].includes(next.notebookStates?.[id] ?? '')
            )
          );
          return { ...next, schedules };
        });
        const now = gateway.sampleTime ?? Date.now();
        const current = source.current;
        setReading((last) => recoveryReading(last, current, next, now));
        setObservedAt(now);
        setRefreshFailed(false);
        return next;
      } catch (e) {
        if (!signal.aborted) {
          setRefreshFailed(true);
          setInventory((last) => ({ ...last, problems: [errorText(e)] }));
        }
      } finally {
        if (request.current?.controller === controller) {
          request.current = undefined;
          setLoading(false);
        }
      }
    },
    [gateway]
  );
  useEffect(() => {
    if (readable) void refresh();
    else setPanel();
    return () => request.current?.controller.abort();
  }, [readable, refresh, setPanel]);
  useEffect(() => {
    const changed = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);
  const watching = (page === 'Executions' || page === 'Insights') && visible && readable;
  const resume = useRef(false);
  useEffect(() => {
    if (!watching) {
      resume.current = true;
      if (request.current?.background) {
        request.current.controller.abort();
        request.current = undefined;
        setLoading(false);
      }
      return;
    }
    if (resume.current && !busy && !poll && !request.current) void refresh();
    resume.current = false;
  }, [watching, busy, poll, refresh]);
  useEffect(() => {
    if (!watching || busy || poll || loading || refreshFailed) return;
    if (!recovery.held && !inventory.runs.some((run) => awaitingResult(run, observedAt ?? 0))) return;
    const timer = setTimeout(() => void refresh(false, { background: true }), 30000);
    return () => clearTimeout(timer);
  }, [watching, busy, poll, loading, refreshFailed, inventory.runs, observedAt, recovery.held, refresh]);
  const perform = useCallback(
    async (label: string, action: () => Promise<void>, reportFailure?: (error: string) => void) => {
      if (lock.current) return;
      lock.current = true;
      notify(undefined);
      setWorking(label);
      let reference: string = crypto.randomUUID();
      let result: 'ok' | 'error' = 'ok';
      try {
        await action();
      } catch (e) {
        result = 'error';
        if (e instanceof RequestError) reference = e.reference;
        if (reportFailure) reportFailure(errorText(e));
        else notify({ message: errorText(e), error: true });
      } finally {
        const event = {
          actor: gateway.context.actor?.slice(-8) ?? 'session',
          action: label,
          result,
          at: new Date().toISOString(),
          reference,
        };
        setActivity((items) => [event, ...items].slice(0, 40));
        lock.current = false;
        setWorking('');
      }
    },
    [gateway]
  );
  function submitted(result: { instanceId?: string; retryAfter: number }) {
    setPanel(undefined);
    selectPage('Executions');
    if (!result.instanceId) notify({ message: t('No job ID returned. Review the history before retrying.') });
    const now = Date.now();
    setPoll((current) => ({
      when: Math.min(current?.when ?? Infinity, now + result.retryAfter * 1000),
      until: now + 15 * 60000,
    }));
  }
  const pollSchedules = page !== 'Configuration' || panel?.kind === 'deployed';
  useEffect(() => {
    if (!poll || busy || loading || !visible || !readable) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        if (lock.current) return;
        const previous = source.current;
        const next = await refresh(false, { background: true, includeSchedules: pollSchedules });
        if (cancelled || lock.current || previous !== source.current) return;
        const reconciled = next ? reconcilePending(previous, next.runs) : previous;
        const remaining = pendingRequests(reconciled);
        if (Date.now() >= poll.until || !remaining.some((r) => r.instanceId)) setPoll(undefined);
        else setPoll({ ...poll, when: Date.now() + (gateway.demo ? 1500 : 30000) });
        if (reconciled !== previous && gateway.context.canWrite) {
          await perform(t('Updating history'), async () => {
            const p = await gateway.save(reconciled);
            source.current = p;
            setSaved(p);
            setPlan((edited) =>
              edited === previous ? p : { ...edited, revision: p.revision, ...pendingFields(remaining) }
            );
          });
        }
      },
      Math.max(0, poll.when - Date.now())
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [poll, busy, loading, visible, readable, pollSchedules, refresh, perform, gateway, t]);
  const update = (changes: Partial<Plan>) => {
    if (!writable || busy) return;
    notify(undefined);
    if (editing && page === 'Configuration') {
      setEdit(
        (previous) =>
          previous && {
            ...previous,
            selection: {
              sources: changes.sources ?? previous.selection.sources,
              destination: changes.destination ?? previous.selection.destination,
            },
          }
      );
      return;
    }
    if (changes.sources?.length === 0 && !changes.destination && draft.destination === saved.destination) {
      setSelectionVisible(false);
      setPlan(saved);
      return;
    }
    setSelectionVisible(true);
    setPlan((p) => ({ ...p, sources: selectionVisible ? p.sources : [], ...changes }));
  };
  const loadSelection = () => {
    if (busy || dirty || editing || !readable) return;
    setSelectionVisible(true);
    setTreeKey((k) => k + 1);
  };
  const persist = (changes: Partial<Plan> = {}) =>
    perform(t('Saving plan'), async () => {
      if (dirty && !staged.sources.length && saved.sources.length)
        throw new Error(t('Select a source before replacing the saved selection.'));
      const next = { ...staged, ...changes, destination: normalize(staged.destination) };
      commit(await gateway.save(next));
      if ('objectiveNotebookId' in changes) setScope(changes.objectiveNotebookId ?? 'saved');
      setPanel(undefined);
      notify({
        message: gateway.demo ? t('Draft saved until you reload this demo.') : t('Plan saved in Fabric.'),
      });
    });
  const reload = () =>
    perform(t('Reloading the plan'), async () => {
      commit(await gateway.load());
      setEdit(undefined);
      setSelectionVisible(false);
      setTreeKey((k) => k + 1);
      setPanel(undefined);
      await refresh();
    });
  const deploy = (name: string) =>
    perform(
      `${t('Deploying notebook')} · ${name}`,
      async () => {
        setDeploymentResult(undefined);
        const linked = await commands.deploy(plan);
        commit(linked.plan);
        await refresh();
        if (currentPage.current === 'Configuration') setPanel({ kind: 'deployed', book: linked.book });
        else setDeploymentResult({ book: linked.book });
      },
      (error) => setDeploymentResult({ error })
    );
  const navigate = (tab: Page) => {
    selectPage(tab);
    setPanel(undefined);
    notify(undefined);
  };
  const editNotebook = (book?: Deployment) => {
    if (busy || dirty || !writable || book?.retry || book?.restore) return;
    setSelectionVisible(false);
    setEdit(
      book && {
        id: book.id,
        signature: book.signature,
        selection: { sources: book.sources, destination: book.destination },
      }
    );
    setTreeKey((k) => k + 1);
    navigate('Configuration');
  };
  const confirmUpdate = () =>
    perform('Updating notebook', async () => {
      if (!editing || !edit || (!editDirty && !upgradeAvailable))
        throw new Error('Choose a notebook and review the changes.');
      const next = await commands.updateNotebook(basePlan, editing, edit.selection);
      const book = next.notebooks.find((b) => b.id === editing.id)!;
      commit(next);
      setEdit({
        id: book.id,
        signature: book.signature,
        selection: { sources: book.sources, destination: book.destination },
      });
      setPanel();
      notify({ message: 'Notebook updated. Existing schedules and backups were kept. No job was started.' });
      await refresh(true);
    });
  const show = (next?: Panel) => {
    if (lock.current || !readable) return;
    if (!canExecute && (next?.kind === 'execute' || next?.kind === 'restore')) return;
    if (next) setPanel(next);
    else setLayers((stack) => stack.slice(0, -1));
    notify(undefined);
  };
  return {
    page,
    navigate,
    history,
    setHistory,
    trends,
    setTrends,
    layers,
    panelIndex: layers.length - 1,
    panel,
    show,
    setPanel,
    plan,
    basePlan,
    policyPlan,
    recovery,
    setScope,
    previewPlan,
    loadSelection,
    editing,
    editDirty,
    upgradeAvailable,
    editNotebook,
    confirmUpdate,
    update,
    persist,
    commit,
    reload,
    deploy,
    deploymentResult,
    dismissDeployment: () => setDeploymentResult(undefined),
    inventory,
    observedAt,
    refreshFailed,
    loading,
    refresh,
    treeKey,
    notice,
    notify,
    working,
    activity,
    readable,
    canExecute,
    refreshPermissions,
    writable,
    busy,
    dirty,
    perform,
    submitted,
    commands,
    gateway,
    polling: !!poll,
  };
}
export const WorkloadContext = createContext<ReturnType<typeof useEditorState> | null>(null);
export function useEditor() {
  const editor = useContext(WorkloadContext);
  if (!editor) throw new Error('No plan loaded.');
  return editor;
}
