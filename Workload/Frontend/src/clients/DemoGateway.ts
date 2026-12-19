import {
  backupPaths,
  checkTarget,
  deployment,
  digest,
  emptyPlan,
  keyOf,
  receiptHash,
  receiptStatus,
  validatePlan,
  validateSelection,
} from '../model';
import { asNative, blankRule } from '../schedules';
import { keepMonitoring } from '../recoveryScope';
import { cleanupEligible, exerciseId, retryEligible, transferTotals } from '../recoveryEvidence';
import type {
  Context,
  Deployment,
  Gateway,
  Inventory,
  Item,
  NativeSchedule,
  Node,
  Plan,
  Receipt,
  Rule,
  Run,
  Selection,
  Source,
  Target,
} from '../types';

const sampleId = (n: number) => `da7a${n.toString(16).padStart(4, '0')}-d515-43a3-980f-454bbecb7d50`;
const lake = { id: sampleId(4), name: 'RetailLake' };
const second = { id: sampleId(5), name: 'FinanceLake' };
const recovery = { id: sampleId(6), name: 'Recovery lab' };
const lab = { id: sampleId(7), name: 'RetailLake_Test', schema: 'dbo' };
const sources: Source[] = [
  'Tables/dbo/t_nation',
  'Tables/dbo/t_region',
  'Tables/dbo/t_supplier',
  'Tables/ny/yellow_tripdata_2024-01',
  'Files/miniTPCH/orders.parquet',
].map((path) => ({ path, lake, kind: path.startsWith('Tables') ? 'delta' : 'file' }));
const nodes: Node[] = [
  ...[lake, second].map((l) => ({ lake: l, path: '', kind: 'lake' as const, schemas: true })),
  ...['Tables', 'Tables/dbo', 'Tables/ny'].map((path) => ({ lake, path, kind: 'schema' as const })),
  ...sources.slice(0, 3),
  { lake, path: 'Tables/dbo/t_customer', kind: 'delta' },
  sources[3],
  ...['Files', 'Files/miniTPCH', 'Files/archives'].map((path) => ({ lake, path, kind: 'folder' as const })),
  sources[4],
  { lake, path: 'Files/miniTPCH/region.csv', kind: 'file' },
  { lake, path: 'Files/archives/2025.csv', kind: 'file' },
  { lake: second, path: 'Tables', kind: 'schema' },
  { lake: second, path: 'Tables/dbo', kind: 'schema' },
  { lake: second, path: 'Tables/dbo/costs', kind: 'delta' },
  { lake: second, path: 'Files', kind: 'folder' },
];

export const demoTime = new Date().setUTCHours(10, 0, 0, 0);
const at = (minutes: number) => new Date(demoTime + minutes * 60000).toISOString();
async function simulatedRun(
  plan: Plan,
  book: Deployment,
  n: number,
  minutes: number,
  length: number,
  status: Run['status'],
  original?: Receipt,
  journalError = false
): Promise<Run> {
  const started = at(minutes);
  const run: Run = { id: sampleId(200 + n), started, book, status };
  if (status === 'running') return run;
  run.ended = at(minutes + length);
  if (status === 'failed')
    return {
      ...run,
      message: 'Sample: storage access denied. Check the container role and the network path.',
    };
  const paths = book.layout === 'named' && !book.restore ? backupPaths(book) : undefined;
  const body: Omit<Receipt, 'hash'> = {
    format: 'fabricpra/2',
    signature: book.signature,
    plan: plan.itemId,
    point: book.restore?.attempt ?? sampleId(400 + n),
    operation: book.restore ? 'test' : 'backup',
    asOf: original?.asOf ?? started,
    ...(book.restore?.confirmedAt ? { confirmedAt: book.restore.confirmedAt } : {}),
    checks: await Promise.all(
      book.sources.map(async (s, i) => {
        const files = s.kind === 'file' ? 1 : ([1, 7, 6, 9, 25][i] ?? 4);
        const failedJournal = journalError && s.kind === 'file';
        const ok = !(status === 'partial' && (journalError ? failedJournal : i === book.sources.length - 1));
        const hash = original?.checks[i]?.digest ?? (await digest(`sample-${n}-${i}`));
        return {
          source: keyOf(s),
          backupPath: paths?.[i],
          files,
          verified: ok || failedJournal ? files : files - 1,
          bytes: (ok || failedJournal ? files : files - 1) * (i + 1) * 2983121,
          ok,
          version: s.kind === 'delta' ? 28 + i : undefined,
          digest: ok ? hash : undefined,
          reason: ok
            ? undefined
            : failedJournal
              ? 'Verify object journal: OSError'
              : 'File inventory changed',
          ...(book.generator
            ? {
                checkedAt: run.ended,
                errors: failedJournal ? 1 : 0,
                omitted: ok || failedJournal ? 0 : 1,
                journal: ok
                  ? (book.restore?.resume?.checkpoints[i] ?? (await digest(`journal-${n}-${i}`)))
                  : undefined,
                fingerprint: s.kind === 'delta' ? undefined : hash,
                retryable: !ok && !book.restore && !failedJournal,
                reused: !!book.restore?.resume?.checkpoints[i] || (!!book.retry && !!original?.checks[i]?.ok),
              }
            : {}),
        };
      })
    ),
  };
  if (book.generator) body.totals = transferTotals(body.checks);
  run.receipt = { ...body, hash: await receiptHash(body) };
  return run;
}

/** Standalone only: the demo never constructs a host client or persists data across reloads. */
export class DemoGateway implements Gateway {
  readonly demo = true;
  private readonly openedAt = Date.now();
  get sampleTime() {
    return demoTime + Math.floor((Date.now() - this.openedAt) / 1000) * 1000;
  }
  readonly context: Context = {
    itemId: sampleId(1),
    workspace: { id: sampleId(2), name: 'Retail analytics' },
    actor: sampleId(99),
    canRead: true,
    canWrite: true,
  };
  private plan = emptyPlan(this.context);
  private slowDeploy = false;
  private jobs: Run[] = [];
  private readonly schedules: Record<string, NativeSchedule[]> = {};
  private readonly submissions = new Map<string, { time: number; sequence: number }>();
  private readonly cleaned = new Set<string>();

  static async create(options = new URLSearchParams()) {
    const demo = new DemoGateway();
    demo.slowDeploy = options.has('slowDeploy');
    demo.context.canWrite = !options.has('readonly');
    demo.context.canExecute = demo.context.canWrite;
    if (options.has('empty')) return demo;
    const plan = demo.plan;
    plan.destination = { account: 'retailrecovery', container: 'backup-zone', prefix: 'pra' };
    plan.sources = sources;
    const copies = await Promise.all(
      [sources, [sources[4]], sources.slice(0, 3)].map(async (selection, i) => ({
        ...(await deployment({ ...plan, sources: selection }, undefined, i === 1 ? 'indexed' : undefined)),
        id: sampleId(10 + i),
      }))
    );
    const primary = copies[0];
    const complete = await simulatedRun(plan, primary, 2, -120, 12, 'verified');
    const interrupted = options.has('interrupted');
    const exercise = {
      ...(await deployment(plan, {
        target: { workspace: recovery, lake: lab, schema: lab.schema },
        point: complete.receipt!.point,
        digest: complete.receipt!.hash,
        attempt: sampleId(73),
        confirmedAt: at(-99),
      })),
      id: sampleId(13),
    };
    plan.notebooks = [...copies, exercise];
    demo.jobs = [
      ...(await Promise.all([
        ...copies.map((b, i) => simulatedRun(plan, b, i + 9, -4 - i * 3, 0, 'running')),
        simulatedRun(plan, primary, 1, -60, 9, 'partial', undefined, options.has('journalError')),
        simulatedRun(plan, exercise, 8, -99, 23, interrupted ? 'partial' : 'verified', complete.receipt),
        complete,
        simulatedRun(plan, copies[1], 3, -185, 6, 'failed'),
        ...[0, 1, 2, 3, 4].map((i) =>
          simulatedRun(plan, copies[i % 3], 14 + i, -240 - i * 60, 7 + i * 2, 'verified')
        ),
      ])),
    ];
    const weekly: Partial<Rule> = { cadence: 'Weekly', days: ['Monday', 'Wednesday', 'Friday'] };
    const rules: Rule[] = [
      { ...blankRule(), name: 'Morning recovery point', notebookId: primary.id, time: '08:00' },
      { ...blankRule(), name: 'Order files', notebookId: copies[1].id, ...weekly, time: '12:30' },
      { ...blankRule(), name: 'Evening tables', notebookId: copies[2].id, time: '18:00' },
      { ...blankRule(), name: 'Weekend rehearsal', ...weekly, days: ['Saturday'], time: '10:00' },
    ];
    plan.rules = rules.map((r, i) => {
      r.id = sampleId(30 + i);
      if (r.notebookId) {
        const remote = { ...asNative(r, Date.now() - 8 * 86400000), id: sampleId(40 + i) };
        demo.schedules[r.notebookId] = [remote];
        r.remoteId = remote.id;
        r.start = remote.configuration.startDateTime;
        r.end = remote.configuration.endDateTime;
      }
      return r;
    });
    plan.revision = sampleId(80);
    return demo;
  }
  async load() {
    return structuredClone(this.plan);
  }
  async refreshPermissions() {
    return { ...this.context };
  }
  async listNotebooks() {
    return [
      ...this.plan.notebooks.filter((b) => !b.restore).map(({ id, name }) => ({ id, name, managed: true })),
      { id: sampleId(60), name: 'Retail forecast', managed: false },
      { id: sampleId(61), name: 'PRA_finance_archive', managed: true },
    ];
  }
  async confirmMissing() {
    return false;
  }
  async save(plan: Plan) {
    validatePlan(plan, this.context);
    if (!this.context.canWrite) throw new Error('Read-only plan.');
    if (plan.revision !== this.plan.revision) throw new Error('Reload the plan before editing it.');
    this.plan = structuredClone({ ...keepMonitoring(this.plan, plan), revision: crypto.randomUUID() });
    return this.load();
  }
  async children(parent?: Node) {
    return nodes.filter((n) =>
      parent
        ? n.lake.id === parent.lake.id &&
          n.path !== '' &&
          n.path.split('/').slice(0, -1).join('/') === parent.path
        : n.kind === 'lake'
    );
  }
  async check(spec: Selection) {
    validateSelection(spec);
  }
  async inventory(plan: Plan): Promise<Inventory> {
    for (const [jobId, { time, sequence }] of this.submissions) {
      const run = this.jobs.find((r) => r.id === jobId);
      if (!run) continue;
      const elapsed = Date.now() - time;
      if (elapsed > 4000) {
        const start = (Date.parse(run.started) - demoTime) / 60000;
        const prior = run.book.retry ?? run.book.restore;
        const original = prior && this.jobs.find((j) => j.receipt?.hash === prior.digest)?.receipt;
        const result = await simulatedRun(plan, run.book, sequence, start, 4 / 60, 'verified', original);
        Object.assign(run, result, {
          id: jobId,
          started: run.started,
          ended: new Date(Date.parse(run.started) + 4000).toISOString(),
        });
        this.submissions.delete(jobId);
      } else if (elapsed > 800) run.status = 'running';
    }
    return structuredClone({
      runs: this.jobs,
      notebookStates: Object.fromEntries(plan.notebooks.map((b) => [b.id, 'available' as const])),
      lastSeen: Object.fromEntries(
        plan.notebooks.map((b) => [b.id, new Date(this.sampleTime).toISOString()])
      ),
      available: plan.notebooks.map(({ id, name }) => ({ id, name })),
      schedules: Object.fromEntries(plan.notebooks.map((b) => [b.id, this.schedules[b.id] ?? []])),
      problems: [],
    });
  }
  async deploy(book: Deployment) {
    if (this.slowDeploy) await new Promise((resolve) => setTimeout(resolve, 5000));
    return { id: crypto.randomUUID(), name: book.name };
  }
  async replaceNotebook(before: Deployment, after: Deployment) {
    if (
      !this.context.canExecute ||
      before.id !== after.id ||
      !this.plan.notebooks.some((b) => b.id === before.id && b.signature === before.signature)
    )
      throw new Error('Select a linked backup notebook.');
    if (this.jobs.some((j) => this.submissions.has(j.id) && j.book.id === before.id))
      throw new Error('This notebook is still running.');
  }
  async run(book: Deployment) {
    const instanceId = crypto.randomUUID();
    this.jobs.unshift({
      book,
      id: instanceId,
      started: new Date(this.sampleTime).toISOString(),
      status: 'queued',
    });
    this.submissions.set(instanceId, { time: Date.now(), sequence: 100 + this.jobs.length });
    return { instanceId, retryAfter: 1 };
  }
  async putSchedule(book: string, body: Omit<NativeSchedule, 'id'>, id: string = crypto.randomUUID()) {
    this.schedules[book] = [...(this.schedules[book] ?? []).filter((s) => s.id !== id), { ...body, id }];
    return id;
  }
  async listSchedules(book: string) {
    return structuredClone(this.schedules[book] ?? []);
  }
  async deleteSchedule(book: string, id: string) {
    this.schedules[book] = (this.schedules[book] ?? []).filter((s) => s.id !== id);
  }
  async workspaces(): Promise<Item[]> {
    return [recovery];
  }
  async lakes(workspace: string) {
    if (workspace === this.context.workspace.id) return [lake, second].map((l) => ({ ...l, schema: 'dbo' }));
    return workspace === recovery.id ? [lab] : [];
  }
  async verifyRestore(run: Run, target: Target, _attempt?: string, previous?: Run) {
    checkTarget(this.plan, target);
    if (
      !run.receipt ||
      receiptStatus(run.receipt, run.book, this.plan.itemId) !== 'verified' ||
      target.workspace.id !== recovery.id ||
      target.lake.id !== lab.id
    )
      throw new Error('Invalid sample recovery point.');
    if (previous?.book.restore) {
      const result = this.jobs.find((j) => j.id === previous.id);
      if (!result?.receipt || this.cleaned.has(exerciseId(previous.book.restore)))
        throw new Error('No matching sample checkpoints.');
      return result.receipt.checks.map((c) => (c.ok ? (c.journal ?? null) : null));
    }
  }
  async verifyRetry(run: Run) {
    if (
      !retryEligible(run) ||
      !this.jobs.some((j) => j.id === run.id && j.receipt?.hash === run.receipt?.hash)
    )
      throw new Error('No sample versions are available. Start a full backup.');
  }
  async cleanupTest(run: Run, confirmedExercise?: string) {
    if (
      !this.context.canWrite ||
      !this.context.canExecute ||
      !run.book.restore ||
      !cleanupEligible(run) ||
      !this.jobs.some((j) => j.id === run.id && j.receipt?.hash === run.receipt?.hash)
    )
      throw new Error('No matching sample test.');
    const attempt = exerciseId(run.book.restore);
    if (this.cleaned.has(attempt) || (confirmedExercise !== undefined && confirmedExercise !== attempt))
      throw new Error('Sample outputs changed or no longer exist.');
    if (confirmedExercise === attempt) this.cleaned.add(attempt);
  }
}
