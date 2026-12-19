import type {
  BackupLayout,
  Context,
  Deployment,
  Destination,
  Plan,
  Receipt,
  Run,
  RunRequest,
  Selection,
  Source,
  Status,
  Target,
} from './types';
import { expiredEvidence, exerciseEnd, journaledCheck, matchesTotals } from './recoveryEvidence';
import type { ExecutionQuery } from '../../contracts';

export const workloadName = 'Org.PRAZoneManager';
export const currentGenerator = '0.7.0';
export const itemName = 'PRAZoneConfig';
export const editorPath = '/PRAZoneConfig-editor';
export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const sha = /^[a-f0-9]{64}$/;

export function emptyPlan(context: Context): Plan {
  return {
    schema: 2,
    revision: '',
    workspaceId: context.workspace.id,
    itemId: context.itemId,
    destination: { account: '', container: '', prefix: 'pra' },
    sources: [],
    rules: [],
    notebooks: [],
    rpo: 60,
    rto: 30,
  };
}

export function validPath(path: string) {
  return (
    typeof path === 'string' &&
    path.length <= 1000 &&
    path.split('/').every((p) => !!p && p !== '.' && p !== '..' && !/[\\?#%\p{Cc}]/u.test(p))
  );
}

export function normalize(d: Destination): Destination {
  return {
    account: d.account.trim(),
    container: d.container.trim(),
    prefix: d.prefix.trim().replace(/^\/+|\/+$/g, ''),
  };
}

export function validateDestination(d: Destination) {
  if (!/^[a-z0-9]{3,24}$/.test(d.account))
    throw new Error('Use a storage account name with 3 to 24 lowercase letters or digits.');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(d.container) || d.container.includes('--'))
    throw new Error('Enter a valid ADLS Gen2 container name.');
  if (d.prefix && !validPath(d.prefix))
    throw new Error('Use a relative folder, without empty segments or traversal.');
}

export const keyOf = (src: Pick<Source, 'lake' | 'path'>) => `${src.lake.id}/${src.path}`;

export function toggleSource(all: Source[], src: Source, selected: boolean) {
  const key = keyOf(src);
  const next = all.filter((s) => keyOf(s) !== key && !keyOf(s).startsWith(key + '/'));
  if (!selected || next.some((s) => key.startsWith(keyOf(s) + '/'))) return next;
  return [...next, src];
}

export function validateSelection(spec: Selection) {
  validateDestination(spec.destination);
  validateSources(spec.sources);
}

export function validateSources(sources: Source[]) {
  if (!sources.length || sources.length > 100) throw new Error('Choose between 1 and 100 OneLake sources.');
  const keys: string[] = [];
  for (const source of sources) {
    const { path, lake, kind } = source;
    const supported =
      kind === 'delta'
        ? /^Tables\/[^/]+(?:\/[^/]+)?$/.test(path)
        : (kind === 'file' || kind === 'folder') &&
          (path.startsWith('Files/') || (kind === 'folder' && path === 'Files'));
    if (
      !supported ||
      !uuid.test(lake.id) ||
      typeof lake.name !== 'string' ||
      !validPath(path) ||
      path.toLowerCase().split('/').includes('_delta_log')
    )
      throw new Error('Select files, folders or complete Delta tables, not internal paths.');
    const key = keyOf(source);
    if (keys.some((k) => k === key || k.startsWith(key + '/') || key.startsWith(k + '/')))
      throw new Error('A parent and its descendants cannot both be selected.');
    keys.push(key);
  }
}

export function checkTarget(plan: Pick<Plan, 'workspaceId'>, target: Target) {
  if (
    !uuid.test(target.workspace.id) ||
    !uuid.test(target.lake.id) ||
    plan.workspaceId.toLowerCase() === target.workspace.id.toLowerCase() ||
    typeof target.schema !== 'string' ||
    (target.schema && !/^[\p{L}\p{N}_-]+$/u.test(target.schema))
  ) {
    throw new Error('Choose a lakehouse in a separate recovery workspace.');
  }
}

export function validateGeneration(
  book: Pick<Deployment, 'generator' | 'retry' | 'restore' | 'sources' | 'layout'>
) {
  const { generator, retry, restore, sources, layout } = book;
  const resume = restore?.resume;
  if (
    (generator !== undefined &&
      generator !== '0.4.0' &&
      generator !== '0.5.0' &&
      generator !== currentGenerator) ||
    (retry &&
      (!generator ||
        layout !== 'named' ||
        restore ||
        !uuid.test(retry.point) ||
        !sha.test(retry.signature) ||
        !sha.test(retry.digest))) ||
    (restore?.confirmedAt !== undefined &&
      (!generator ||
        typeof restore.confirmedAt !== 'string' ||
        !Number.isFinite(Date.parse(restore.confirmedAt)))) ||
    (resume &&
      (!generator ||
        !restore?.confirmedAt ||
        !uuid.test(resume.exercise) ||
        resume.exercise === restore.attempt ||
        !Array.isArray(resume.checkpoints) ||
        resume.checkpoints.length !== sources.length ||
        !resume.checkpoints.every((v) => v === null || (typeof v === 'string' && sha.test(v))))) ||
    (generator &&
      restore &&
      (restore.point === restore.attempt ||
        restore.point === resume?.exercise ||
        sources.some((s) => s.lake.id.toLowerCase() === restore.target.lake.id.toLowerCase())))
  )
    throw new Error('Invalid retry or isolated recovery link.');
}

export function validatePlan(plan: Plan, ctx: Context) {
  if (plan.schema !== 2 || plan.itemId !== ctx.itemId || plan.workspaceId !== ctx.workspace.id)
    throw new Error('This definition belongs to a different item or version. Rebind it before use.');
  if (
    typeof plan.revision !== 'string' ||
    !Array.isArray(plan.sources) ||
    !Array.isArray(plan.notebooks) ||
    (plan.previousNotebooks !== undefined && !Array.isArray(plan.previousNotebooks)) ||
    !Array.isArray(plan.rules) ||
    !plan.destination ||
    ![plan.rpo, plan.rto].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 5256000) ||
    ![plan.maxExerciseDays, plan.evidenceRetentionDays].every(
      (n) => n === undefined || (Number.isSafeInteger(n) && n >= 1 && n <= 3650)
    ) ||
    (plan.objectiveOwner !== undefined && !uuid.test(plan.objectiveOwner)) ||
    (plan.objectiveNotebookId !== undefined &&
      (!uuid.test(plan.objectiveNotebookId) ||
        !plan.notebooks.some(
          (book) => book.id === plan.objectiveNotebookId && !book.restore && !book.retry
        ))) ||
    (plan.sharedAlerts !== undefined &&
      (typeof plan.sharedAlerts !== 'boolean' || (plan.sharedAlerts && !plan.objectiveOwner)))
  )
    throw new Error('The saved plan is invalid.');
  const revisions = [...plan.notebooks, ...(plan.previousNotebooks ?? [])];
  const seen = new Set<string>();
  for (const book of revisions) {
    const key = `${book.id}/${book.signature}`;
    if (
      seen.has(key) ||
      !uuid.test(book.id) ||
      !sha.test(book.signature) ||
      (book.layout !== undefined && !['indexed', 'named'].includes(book.layout)) ||
      book.workspaceId !== (book.restore?.target.workspace.id ?? plan.workspaceId)
    )
      throw new Error('Invalid notebook link.');
    seen.add(key);
    if (book.restore) {
      checkTarget(plan, book.restore.target);
      if (
        (book.generator && !book.restore.confirmedAt) ||
        ![book.restore.point, book.restore.attempt].every((id) => uuid.test(id)) ||
        !sha.test(book.restore.digest)
      )
        throw new Error('Invalid recovery link.');
    }
    validateSelection(book);
    validateGeneration(book);
  }
  if (
    plan.previousNotebooks?.some(
      (b) => b.restore || b.retry || !plan.notebooks.some((n) => n.id === b.id && !n.restore && !n.retry)
    )
  )
    throw new Error('Invalid previous notebook revision.');
  if (plan.sources.length) validateSources(plan.sources);
  const { account, container, prefix } = plan.destination;
  if (![account, container, prefix].every((p) => typeof p === 'string'))
    throw new Error('Invalid destination.');
  if (account || container) validateDestination(plan.destination);
  if (
    new Set(plan.notebooks.map((b) => b.id)).size !== plan.notebooks.length ||
    new Set(plan.rules.map((s) => s.id)).size !== plan.rules.length
  )
    throw new Error('Duplicate plan links.');
  if (plan.additionalPending !== undefined && !Array.isArray(plan.additionalPending))
    throw new Error('Invalid run references.');
  const reserved = new Set<string>();
  for (const request of pendingRequests(plan)) {
    if (
      !request ||
      reserved.has(request.notebookId) ||
      !plan.notebooks.some((b) => b.id === request.notebookId) ||
      typeof request.requested !== 'string' ||
      !Number.isFinite(Date.parse(request.requested)) ||
      (request.instanceId !== undefined && !uuid.test(request.instanceId))
    )
      throw new Error('Invalid run reference.');
    reserved.add(request.notebookId);
  }
  for (const rule of plan.rules) {
    if (
      !uuid.test(rule.id) ||
      typeof rule.name !== 'string' ||
      !Array.isArray(rule.days) ||
      typeof rule.enabled !== 'boolean' ||
      !!rule.remoteId !== !!rule.notebookId ||
      (rule.remoteId && !uuid.test(rule.remoteId)) ||
      (rule.notebookId && !plan.notebooks.some((b) => !b.restore && !b.retry && b.id === rule.notebookId))
    )
      throw new Error('Invalid schedule link.');
  }
}

export async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function definitionKey(plan: Plan) {
  return JSON.stringify([
    plan.itemId,
    plan.workspaceId,
    plan.sources.map((s) => [keyOf(s), s.kind]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    normalize(plan.destination),
  ]);
}

/** Receipts remain bound to the selection deployed at the time of the run. */
export function notebookRevision(plan: Plan, id: string, signature: string) {
  const matches = (book: Deployment) => book.id === id && book.signature === signature;
  return plan.notebooks.find(matches) ?? plan.previousNotebooks?.find(matches);
}

/** Missing layout identifies an immutable v0.2 notebook, including its original source ordering. */
export function backupPaths({ sources, layout }: Pick<Deployment, 'sources' | 'layout'>): string[] {
  if (layout !== 'named') return sources.map((_, i) => `data/${i}`);
  const lakes = new Map(sources.map(({ lake }) => [lake.id, lake.name]));
  if (lakes.size === 1) return sources.map((s) => s.path);
  const names = [...lakes.values()];
  const useNames =
    new Set(names.map((n) => n.toLowerCase())).size === lakes.size &&
    names.every((name) => validPath(name) && !name.includes('/'));
  return sources.map(({ lake, path }) => {
    const [root, ...relative] = path.split('/');
    return [root, useNames ? lakes.get(lake.id) : lake.id, ...relative].join('/');
  });
}

export async function deployment(
  plan: Plan,
  restore?: Deployment['restore'],
  sourceLayout?: BackupLayout,
  { generator, retry }: Pick<Deployment, 'generator' | 'retry'> = sourceLayout
    ? {}
    : { generator: currentGenerator }
): Promise<Deployment> {
  const layout = sourceLayout ?? 'named';
  const selection = {
    sources: [...plan.sources].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1)),
    destination: normalize(plan.destination),
  };
  validateSelection(selection);
  if (restore) checkTarget(plan, restore.target);
  validateGeneration({ ...selection, layout, generator, retry, restore });
  // Generator versions are independent of the site version: never re-sign a deployed notebook.
  const identity = generator
    ? [generator, definitionKey(plan), restore, layout, backupPaths({ ...selection, layout }), retry]
    : layout === 'named'
      ? ['0.3.0', definitionKey(plan), restore, backupPaths({ ...selection, layout })]
      : ['0.2.0', definitionKey(plan), restore];
  const signature = await digest(JSON.stringify(identity));
  return {
    ...selection,
    ...(layout === 'named' ? { layout } : {}),
    ...(generator ? { generator } : {}),
    ...(retry ? { retry } : {}),
    id: '',
    name: `PRA_${restore ? 'Test_' : retry ? 'Retry_' : ''}${signature.slice(0, 16)}`,
    signature,
    workspaceId: restore?.target.workspace.id ?? plan.workspaceId,
    restore,
  };
}

export function manifestPath(d: Destination, itemId: string, point: string) {
  if (!uuid.test(itemId) || !uuid.test(point)) throw new Error('Invalid recovery point.');
  validateDestination(d);
  return [d.prefix, 'fabricpra', itemId, point, 'manifest.json'].filter(Boolean).join('/');
}

export function recoveryPaths(sources: Source[], target: Target, attempt: string) {
  if (!uuid.test(attempt)) throw new Error('Invalid test ID.');
  const namespace = target.schema ? `${target.schema}/` : '';
  return sources.map((s, i) =>
    s.kind === 'delta'
      ? `Tables/${namespace}pra_${attempt.replaceAll('-', '')}_${i}`
      : `Files/PRA_tests/${attempt}/${i}/${s.path.split('/').pop()}`
  );
}

export function receiptStatus(r: Receipt, book: Deployment, itemId: string): Status {
  if (
    !r ||
    r.format !== 'fabricpra/2' ||
    !uuid.test(r.point) ||
    !sha.test(r.hash) ||
    r.signature !== book.signature ||
    r.plan !== itemId ||
    !Number.isFinite(Date.parse(r.asOf)) ||
    (r.expiresAt !== undefined &&
      (typeof r.expiresAt !== 'string' || !Number.isFinite(Date.parse(r.expiresAt)))) ||
    r.operation !== (book.restore ? 'test' : 'backup') ||
    (book.restore && r.point !== book.restore.attempt) ||
    (book.generator && book.restore && (!r.confirmedAt || r.confirmedAt !== book.restore.confirmedAt)) ||
    !Array.isArray(r.checks) ||
    r.checks.length !== book.sources.length ||
    !r.checks.length
  )
    return 'unverified';
  const paths = book.layout === 'named' && !book.restore ? backupPaths(book) : undefined;
  for (const [idx, c] of r.checks.entries()) {
    if (
      !c ||
      c.source !== keyOf(book.sources[idx]) ||
      (paths && c.backupPath !== paths[idx]) ||
      typeof c.ok !== 'boolean' ||
      ![c.files, c.verified, c.bytes].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      c.verified > c.files ||
      (book.generator && !journaledCheck(c, book.sources[idx].kind)) ||
      (c.ok && (c.errors || c.omitted)) ||
      (c.ok &&
        (!c.files ||
          c.files !== c.verified ||
          !c.digest ||
          !sha.test(c.digest) ||
          (book.sources[idx].kind === 'delta' && (!Number.isSafeInteger(c.version) || c.version! < 0))))
    )
      return 'unverified';
  }

  if ((book.generator || r.totals) && !matchesTotals(r)) return 'unverified';
  if (r.checks.every((c) => c.ok)) return 'verified';
  return r.checks.some((c) => c.verified > 0) ? 'partial' : 'failed';
}

/** Match Python's sort_keys=True, ensure_ascii=True encoding of the manifest. */
export async function receiptHash(receipt: Omit<Receipt, 'hash'>) {
  return canonicalHash(receipt);
}

export async function canonicalHash(input: unknown) {
  const canonical = JSON.stringify(input, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]])
        )
      : value
  ).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return digest(canonical);
}

export function count(r: Run, what: 'verified' | 'files' | 'bytes' | 'omitted' | 'errors') {
  if (!r.receipt) return;
  let total = 0;
  for (const check of r.receipt.checks) {
    const value = check[what];
    if (value === undefined || !Number.isSafeInteger(value + total)) return;
    total += value;
  }
  return total;
}
/** Keep the first reservation in the original schema-2 field, including after another job finishes. */
export function pendingRequests(plan: Plan): RunRequest[] {
  return plan.pending ? [plan.pending, ...(plan.additionalPending ?? [])] : (plan.additionalPending ?? []);
}

export function pendingFields([pending, ...more]: RunRequest[]): Pick<Plan, 'pending' | 'additionalPending'> {
  return { pending, additionalPending: more.length ? more : undefined };
}

export function pendingFor(plan: Plan, notebookId: string) {
  return pendingRequests(plan).find((request) => request.notebookId === notebookId);
}

/** Only the exact instance can release a reservation; completion does not prove backup integrity. */
export function reconcilePending(plan: Plan, runs: Run[]): Plan {
  const requests = pendingRequests(plan);
  const remaining = requests.filter(
    (request) =>
      !request.instanceId ||
      !runs.some(
        (run) =>
          run.book.id === request.notebookId &&
          run.id === request.instanceId &&
          (['verified', 'partial', 'failed', 'cancelled'].includes(run.status) ||
            (run.status === 'unverified' && run.fabricStatus === 'Completed'))
      )
  );
  return remaining.length === requests.length ? plan : { ...plan, ...pendingFields(remaining) };
}

export function metrics(runs: Run[], now = Date.now()) {
  const copies = runs.filter((r) => !r.book.restore);
  const finished = copies.filter((r) => ['verified', 'partial', 'failed'].includes(r.status));
  const successes = finished
    .filter((r) => r.status === 'verified' && r.receipt)
    .sort((a, b) => Date.parse(b.receipt!.asOf) - Date.parse(a.receipt!.asOf));
  return {
    latest: successes.filter((run) => !expiredEvidence(run, now))[0],
    finished: finished.length,
    successful: successes.length,
    rate: finished.length ? Math.round((1000 * successes.length) / finished.length) / 10 : null,
    active: copies.filter((r) => r.status === 'running' || r.status === 'queued').length,
  };
}

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'The operation could not be completed.';
export const duration = (run: Run) =>
  run.ended ? Math.max(0, Date.parse(run.ended) - Date.parse(run.started)) : undefined;

export function displayDuration(ms: number, locale = 'en-US') {
  if (ms > 0 && ms < 60000) return '<1 min';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60).toLocaleString(locale)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

export const utc = (v: string) => new Date(v).toISOString().slice(0, 16).replace('T', ' ');

export function filterRuns(runs: Run[], query: ExecutionQuery, names?: ReadonlyMap<string, string>) {
  const since = query.from ? Date.parse(query.from) : -Infinity;
  const until = query.until ? Date.parse(query.until) : Infinity;
  const search = query.search?.trim().toLowerCase();
  return runs.filter(
    (r) =>
      (!query.workspaceId || query.workspaceId === r.book.workspaceId) &&
      (!query.notebookId || query.notebookId === r.book.id) &&
      (!query.status || query.status === r.status) &&
      Date.parse(r.started) >= since &&
      Date.parse(r.started) < until &&
      (!search ||
        r.id.toLowerCase() === search ||
        r.book.id.toLowerCase() === search ||
        r.receipt?.point.toLowerCase() === search ||
        r.book.name.toLowerCase().includes(search) ||
        names?.get(r.book.id)?.includes(search) ||
        r.book.sources.some((s) => `${s.lake.name}/${s.path}`.toLowerCase().includes(search)))
  );
}

export function objectives(plan: Plan, runs: Run[], now: number) {
  const current = definitionKey(plan);
  const copies = runs.filter(
    (r) =>
      !r.book.restore &&
      definitionKey({ ...plan, sources: r.book.sources, destination: r.book.destination }) === current
  );
  const { latest } = metrics(copies, now);
  const age = latest?.receipt ? now - Date.parse(latest.receipt.asOf) : undefined;
  const exercise = latest?.receipt
    ? runs
        .filter(
          (r) =>
            r.status === 'verified' &&
            r.receipt &&
            r.book.restore?.point === latest.receipt?.point &&
            r.book.restore?.digest === latest.receipt?.hash &&
            r.ended &&
            !expiredEvidence(r, now)
        )
        .sort((a, b) => Date.parse(b.ended!) - Date.parse(a.ended!))[0]
    : undefined;
  const end = exercise?.ended ? Date.parse(exerciseEnd(exercise)!) : undefined;
  const stale = end !== undefined && now - end > (plan.maxExerciseDays ?? 30) * 86400000;
  const start = exercise ? Date.parse(exercise.book.restore?.confirmedAt ?? exercise.started) : undefined;
  const elapsed =
    !stale && start !== undefined && end !== undefined && end >= start && end <= now
      ? end - start
      : undefined;
  return { latest, exercise, age: age !== undefined && age >= 0 ? age : undefined, elapsed, stale };
}
