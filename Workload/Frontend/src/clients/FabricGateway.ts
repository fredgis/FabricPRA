import {
  NotificationType,
  PayloadType,
  Permissions,
  type WorkloadClientAPI,
} from '@ms-fabric/workload-client';
import {
  deployment,
  editorPath,
  emptyPlan,
  errorText,
  itemName,
  notebookRevision,
  validatePlan,
  workloadName,
} from '../model';
import { base64, ipynb, notebook } from '../notebook';
import type {
  Cell,
  Context,
  Deployment,
  Gateway,
  Inventory,
  InventoryOptions,
  Item,
  NativeSchedule,
  Node,
  Plan,
  Run,
  Selection,
  Target,
} from '../types';
import { FabricClient, id, jobId, pooled, RequestError, retryDelay } from './FabricClient';
import { OneLakeClient } from './OneLakeClient';
import { keepMonitoring, monitoredPlan } from '../recoveryScope';
import { readReceipt, timestamp, type Job } from './JobReceipt';

const partName = 'fabricpra.json';
interface RemoteItem {
  id: string;
  workspaceId?: string;
  displayName: string;
  description?: string;
  type?: string;
}

export function resolveItem(url: URL) {
  const route = url.pathname.split('/').filter(Boolean);
  const pos = route.indexOf(editorPath.slice(1));
  const ids = [
    pos < 0 ? null : route[pos + 1],
    ...['itemId', 'itemObjectId', 'objectId'].map((k) => url.searchParams.get(k)),
  ].filter(Boolean) as string[];
  if (new Set(ids).size !== 1) throw new Error('Open a single FabricPRA plan from its workspace.');
  return id(ids[0]);
}

const decode = (payload: string) =>
  new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)));
const itemPath = (book: Deployment) => `workspaces/${id(book.workspaceId)}/items/${id(book.id)}`;
const marker = (plan: string, book: Deployment) => `FabricPRA/2 ${plan} ${book.signature}`;

async function workspaceWriter(client: WorkloadClientAPI, workspaceObjectId: string) {
  try {
    const access = await client.permission.getPermissionsOfWorkspace({ workspaceObjectId });
    return !!(access.permissions & Permissions.Write);
  } catch {
    // A missing workspace grant must not erase a separately confirmed item read grant.
    return false;
  }
}

export class FabricGateway implements Gateway {
  readonly demo = false;
  private readonly lake: OneLakeClient;
  private readonly completed = new Map<string, Run>();
  private readonly observed = new Map<string, { at: string; name: string; instances: Job[] }>();

  private constructor(
    private client: WorkloadClientAPI,
    private api: FabricClient,
    readonly context: Context
  ) {
    this.lake = new OneLakeClient(api, context.workspace.id);
  }

  static async connect(client: WorkloadClientAPI, url: URL) {
    const itemId = resolveItem(url);
    const { item } = await client.itemCrud.getItem({ itemId });
    if (item.id !== itemId || item.type !== `${workloadName}.${itemName}`)
      throw new Error('This is not the requested FabricPRA item.');
    const api = new FabricClient(client);
    const [access, workspace, writer] = await Promise.all([
      client.permission.getPermissionsOfItem({ itemObjectId: itemId, itemType: item.type }),
      api.get<RemoteItem>(`workspaces/${id(item.workspaceId)}`),
      workspaceWriter(client, item.workspaceId),
    ]);
    if (!(access.permissions & Permissions.Read) || workspace.id !== item.workspaceId)
      throw new Error('No read access to this plan.');
    return new FabricGateway(client, api, {
      itemId,
      workspace: { id: item.workspaceId, name: workspace.displayName },
      actor: api.actor,
      canRead: true,
      canWrite: !!(access.permissions & Permissions.Write),
      canExecute: writer && !!(access.permissions & Permissions.Write),
    });
  }

  async refreshPermissions(): Promise<Context> {
    const ctx = this.context;
    try {
      const item = await this.client.permission.getPermissionsOfItem({
        itemObjectId: ctx.itemId,
        itemType: `${workloadName}.${itemName}`,
      });
      ctx.canRead = !!(item.permissions & Permissions.Read);
      ctx.canWrite = ctx.canRead && !!(item.permissions & Permissions.Write);
      ctx.canExecute = ctx.canWrite && (await workspaceWriter(this.client, ctx.workspace.id));
    } catch {
      ctx.canRead = false;
      ctx.canWrite = false;
      ctx.canExecute = false;
    }
    if (!ctx.canRead) {
      this.observed.clear();
      this.completed.clear();
      throw new Error('No read access to this plan. Check Fabric permissions.');
    }
    return { ...ctx };
  }

  private async writable(execution = false, workspace?: string) {
    const ctx = await this.refreshPermissions();
    if (!ctx.canWrite) throw new Error('This plan is read-only.');
    if (execution && !ctx.canExecute)
      throw new Error('Workspace write access is required to manage notebooks and jobs.');
    if (execution && workspace && workspace !== ctx.workspace.id) {
      if (!(await workspaceWriter(this.client, id(workspace))))
        throw new Error('No write access to the selected recovery workspace.');
    }
  }

  async notifyIncident(key: string, title: string, message: string, resolved: boolean, label: string) {
    await this.client.notification.open({
      notificationId: key,
      title,
      message,
      notificationType: resolved ? NotificationType.Success : NotificationType.Warning,
      buttons: [
        {
          label,
          workloadName,
          iframeType: 'worker',
          action: 'pra.openObjectives',
          data: { itemId: this.context.itemId },
        },
      ],
    });
  }

  async listNotebooks() {
    await this.refreshPermissions();
    const rows = await this.api.pages<RemoteItem>(
      `workspaces/${this.context.workspace.id}/items?type=Notebook&recursive=true`
    );
    return Array.from(
      new Map(
        rows
          .filter((n) => n.type === 'Notebook')
          .map((n) => [
            n.id,
            {
              id: id(n.id),
              name: n.displayName,
              managed: /^FabricPRA\/2 [a-f0-9-]{36} [a-f0-9]{64}$/i.test(n.description ?? ''),
            },
          ])
      ).values()
    );
  }

  async alertInbox(plan: Plan) {
    if (
      this.context.canRead === false ||
      plan.itemId !== this.context.itemId ||
      plan.workspaceId !== this.context.workspace.id ||
      !this.context.actor ||
      plan.objectiveOwner !== this.context.actor
    )
      throw new Error('Shared alerts are available to the assigned owner only.');
    return this.api.alertInbox(plan);
  }

  async archiveReport(plan: Plan, report: string) {
    await this.writable();
    const current = await this.load();
    if (current.revision !== plan.revision || current.itemId !== plan.itemId)
      throw new Error('Reload changed plan before archiving.');
    return this.api.putReport(
      monitoredPlan(current).destination,
      current.itemId,
      report,
      current.evidenceRetentionDays ?? 90
    );
  }

  async confirmMissing(book: Deployment) {
    await this.writable(true, book.workspaceId);
    if (book.restore || book.workspaceId !== this.context.workspace.id) return false;
    try {
      await this.api.get(itemPath(book));
      return false;
    } catch (e) {
      if (!(e instanceof RequestError && e.status === 404)) throw e;
    }
    return !(await this.listNotebooks()).some((n) => n.id === book.id);
  }

  private async read() {
    const { definition } = await this.client.itemCrud.getItemDefinition({ itemId: this.context.itemId });
    if (!definition || (definition.parts != null && !Array.isArray(definition.parts)))
      throw new Error('The item definition was not returned. Reopen the plan.');
    const parts = (definition.parts ?? []).filter((p) => p.path === partName);
    if (parts.length > 1) throw new Error('Duplicate plan definitions found. No changes made.');
    const plan: Plan = parts.length ? JSON.parse(decode(parts[0].payload)) : emptyPlan(this.context);
    validatePlan(plan, this.context);
    return { definition, plan };
  }

  async load() {
    return (await this.read()).plan;
  }

  async save(plan: Plan) {
    await this.writable();
    validatePlan(plan, this.context);
    const current = await this.read();
    if (current.plan.revision !== plan.revision)
      throw new Error('This plan changed in another session. Reload before saving.');
    const next = { ...keepMonitoring(current.plan, plan), revision: crypto.randomUUID() };
    const part = {
      path: partName,
      payloadType: PayloadType.InlineBase64,
      payload: base64(JSON.stringify(next)),
    };
    const definition = {
      ...current.definition,
      parts: [...(current.definition.parts ?? []).filter((p) => p.path !== partName), part],
    };
    await this.client.itemCrud.updateItemDefinition({ itemId: this.context.itemId, payload: { definition } });
    const saved = await this.load();
    if (saved.revision !== next.revision)
      throw new Error('Fabric did not confirm this revision. Reload the item.');
    return saved;
  }

  children(parent?: Node) {
    return this.lake.children(parent);
  }
  check(selection: Selection) {
    return this.lake.check(selection);
  }
  lakes(workspace: string) {
    return this.lake.lakes(workspace);
  }
  private async requireRecoveryAccess(target: Target) {
    await this.writable(true, target.workspace.id);
    const access = await this.client.permission.getPermissionsOfItem({
      itemObjectId: id(target.lake.id),
      itemType: 'Lakehouse',
    });
    if (!(access.permissions & Permissions.Read) || !(access.permissions & Permissions.Write))
      throw new Error('Read and write permissions on the recovery lakehouse are required.');
  }
  async verifyRestore(run: Run, target: Target, attempt: string, previous?: Run) {
    await this.requireRecoveryAccess(target);
    if (previous) await this.verifyCode(previous.book);
    return this.lake.verifyRestore(run, target, this.context.itemId, attempt, previous);
  }
  async verifyRetry(run: Run) {
    await this.writable(true);
    return this.lake.verifyRetry(run, this.context.itemId);
  }
  async cleanupTest(run: Run, confirmedExercise?: string) {
    if (!run.book.restore) throw new Error('Select a test restore.');
    await this.requireRecoveryAccess(run.book.restore.target);
    await this.verifyCode(run.book);
    return this.lake.cleanupTest(run, this.context.itemId, confirmedExercise);
  }

  async workspaces(): Promise<Item[]> {
    const list = await this.api.pages<RemoteItem>('workspaces');
    return list
      .filter((w) => w.id !== this.context.workspace.id)
      .map((w) => ({ id: id(w.id), name: w.displayName }));
  }

  private async checkedDefinition(book: Deployment, replacement?: Deployment) {
    const { itemId, workspace } = this.context;
    const spec = await deployment(
      { ...emptyPlan(this.context), sources: book.sources, destination: book.destination },
      book.restore,
      book.layout ?? 'indexed',
      book
    );
    if (spec.signature !== book.signature || spec.workspaceId !== book.workspaceId)
      throw new Error('The notebook link does not match the plan.');
    const response = await this.api.request(`${itemPath(book)}/getDefinition?format=ipynb`, 'POST', {});
    const data = await this.api.operation<{ definition: { parts: { path: string; payload: string }[] } }>(
      response
    );
    const content = data.definition.parts.find((p) => p.path === 'notebook-content.ipynb');
    if (!content) throw new Error('Cannot verify the linked notebook definition.');
    const file = JSON.parse(decode(content.payload)) as {
      cells: { cell_type: string; source: string[] | string }[];
    };
    const code = file.cells
      .filter((c) => c.cell_type === 'code')
      .map((c) => (Array.isArray(c.source) ? c.source.join('') : c.source).replaceAll('\r\n', '\n').trim());
    const expected = notebook(spec, itemId, workspace.id);
    const matches = (cells: Cell[]) =>
      code.length === cells.length && cells.every((cell, i) => cell.code.trim() === code[i]);
    const next = replacement && notebook(replacement, itemId, workspace.id);
    const alreadyUpdated = !!next && matches(next);
    if (!alreadyUpdated && !matches(expected))
      throw new Error('Notebook code changed in Fabric. Review it before running or scheduling.');
    return { file, next, alreadyUpdated };
  }

  async verifyCode(book: Deployment) {
    await this.checkedDefinition(book);
  }

  async replaceNotebook(before: Deployment, after: Deployment) {
    const { itemId, workspace } = this.context;
    if (
      before.id !== after.id ||
      before.workspaceId !== workspace.id ||
      after.workspaceId !== workspace.id ||
      before.retry ||
      before.restore ||
      after.retry ||
      after.restore
    )
      throw new Error('Choose a linked backup notebook.');
    await this.writable(true);
    const { permissions } = await this.client.permission.getPermissionsOfItem({
      itemObjectId: id(before.id),
      itemType: 'Notebook',
    });
    if (!(permissions & Permissions.Read) || !(permissions & Permissions.Write))
      throw new Error('Notebook read and write access is required.');
    const path = itemPath(before);
    const item = await this.api.get<RemoteItem>(path);
    const oldMarker = marker(itemId, before),
      newMarker = marker(itemId, after);
    if (
      item.id !== before.id ||
      item.type !== 'Notebook' ||
      (item.workspaceId && item.workspaceId !== workspace.id) ||
      (item.description !== oldMarker && item.description !== newMarker)
    )
      throw new Error('This notebook is not managed by this plan. No changes made.');
    const { file, next, alreadyUpdated } = await this.checkedDefinition(before, after);
    if (!next || (!alreadyUpdated && item.description !== oldMarker))
      throw new Error('The notebook revision changed. Reload before editing.');
    if (!alreadyUpdated) {
      const jobs = await this.api.pages<Job>(`${path}/jobs/instances`);
      if (
        jobs.some(
          (j) =>
            j.itemId !== before.id ||
            !['Completed', 'Failed', 'Cancelled', 'Canceled', 'Deduped'].includes(j.status)
        )
      )
        throw new Error('The notebook is running or its state is uncertain. Refresh before updating.');
      const code = file.cells.filter((c) => c.cell_type === 'code');
      if (code.length !== next.length)
        throw new Error('The notebook structure changed. Prepare a separate version.');
      // Preserve the native notebook, metadata, Markdown cells and schedule binding. Only generated code changes.
      code.forEach((cell, i) => {
        cell.source = next[i].code.split('\n').map((line) => line + '\n');
      });
      const response = await this.api.request(
        `workspaces/${workspace.id}/notebooks/${before.id}/updateDefinition`,
        'POST',
        {
          definition: {
            format: 'ipynb',
            parts: [
              {
                path: 'notebook-content.ipynb',
                payloadType: 'InlineBase64',
                payload: base64(JSON.stringify(file)),
              },
            ],
          },
        }
      );
      await this.api.operation<void>(response, false);
    }
    if (item.description !== newMarker) {
      try {
        await this.api.request(path, 'PATCH', { description: newMarker });
      } catch {
        throw new Error('Notebook code updated. Retry the same edit to confirm the Fabric marker and plan.');
      }
    }
    this.completed.clear();
    this.observed.delete(path);
  }

  async deploy(book: Deployment, cells: Cell[]): Promise<Item> {
    await this.writable(true, book.workspaceId);
    const ws = id(book.workspaceId);
    const links = await this.api.pages<RemoteItem>(`workspaces/${ws}/items?type=Notebook&recursive=true`);
    const matches = links.filter((n) => n.displayName === book.name);
    const description = marker(this.context.itemId, book);
    if (matches.length) {
      if (matches.length !== 1 || matches[0].description !== description)
        throw new Error('A different notebook already has this name. No changes made.');
      await this.verifyCode({ ...book, id: id(matches[0].id) });
      return { id: matches[0].id, name: book.name };
    }
    const result = await this.api.createItem(ws, {
      type: 'Notebook',
      displayName: book.name,
      description,
      definition: {
        format: 'ipynb',
        parts: [
          {
            path: 'notebook-content.ipynb',
            payloadType: PayloadType.InlineBase64,
            payload: ipynb(cells),
          },
        ],
      },
    });
    if (result.displayName !== book.name)
      throw new Error('Unexpected notebook name. Check the workspace before retrying.');
    return { id: id(result.id), name: book.name };
  }

  async run(book: Deployment) {
    await this.writable(true, book.workspaceId);
    await this.verifyCode(book);
    const response = await this.api.request(`${itemPath(book)}/jobs/RunNotebook/instances`, 'POST');
    if (response.status !== 202)
      throw new Error('Fabric did not confirm submission. Review notebook history.');
    return { instanceId: jobId(response, book.workspaceId, book.id), retryAfter: retryDelay(response) };
  }

  private schedulePath(book: string) {
    return `workspaces/${this.context.workspace.id}/items/${id(book)}/jobs/RunNotebook/schedules`;
  }
  listSchedules(book: string, signal?: AbortSignal) {
    return this.api.pages<NativeSchedule>(this.schedulePath(book), signal);
  }
  async putSchedule(book: string, body: Omit<NativeSchedule, 'id'>, remote?: string) {
    await this.writable(true);
    if (body.enabled) {
      const link = (await this.load()).notebooks.find((n) => n.id === book && !n.restore && !n.retry);
      if (!link) throw new Error('Choose a deployed backup notebook.');
      await this.verifyCode(link);
    }
    const response = await this.api.request(
      this.schedulePath(book) + (remote ? `/${id(remote)}` : ''),
      remote ? 'PATCH' : 'POST',
      body
    );
    return remote ?? id((await response.json()).id);
  }
  async deleteSchedule(book: string, remote: string) {
    await this.writable(true);
    await this.api.request(`${this.schedulePath(book)}/${id(remote)}`, 'DELETE');
  }

  private async evidence(plan: Plan, book: Deployment, job: Job, signal?: AbortSignal): Promise<Run> {
    signal?.throwIfAborted();
    const key = `${book.id}/${id(job.id)}`;
    if (job.itemId !== book.id) throw new Error('Unexpected notebook in job history.');
    const cached = this.completed.get(key);
    if (cached && job.status === 'Completed') {
      const recorded = notebookRevision(plan, book.id, cached.book.signature);
      if (recorded) return { ...cached, book: recorded };
    }
    const run: Run = {
      book,
      id: job.id,
      started: timestamp(job.startTimeUtc),
      ended: job.endTimeUtc ? timestamp(job.endTimeUtc) : undefined,
      fabricStatus: job.status,
      invokeType: job.invokeType,
      status: 'unverified',
    };
    if (job.status === 'Completed') {
      try {
        const proof = await readReceipt(this.api, plan, book, job, signal);
        if (proof) {
          const result = { ...run, ...proof };
          this.completed.set(key, result);
          return result;
        }
      } catch {
        /* Fabric may return a job before its exit value is available. */
      }
      run.message = 'Fabric completed the job but no matching integrity receipt was returned.';
    } else if (job.status === 'Failed') {
      run.status = 'failed';
      run.message = job.failureReason?.errorCode ?? 'Check the notebook run in Fabric.';
    } else if (['NotStarted', 'Queued', 'Pending'].includes(job.status)) run.status = 'queued';
    else if (['InProgress', 'Running'].includes(job.status)) run.status = 'running';
    else if (['Cancelled', 'Canceled', 'Deduped'].includes(job.status)) run.status = 'cancelled';
    return run;
  }

  async inventory(plan: Plan, options: InventoryOptions = {}): Promise<Inventory> {
    validatePlan(plan, this.context);
    const { signal, refreshEvidence, includeSchedules = true } = options;
    signal?.throwIfAborted();
    await this.refreshPermissions();
    if (refreshEvidence) this.completed.clear();
    const notebookStates: NonNullable<Inventory['notebookStates']> = {},
      lastSeen: Record<string, string> = {},
      staleBooks: string[] = [];
    const result: Inventory = {
      runs: [],
      available: [],
      schedules: {},
      problems: [],
      notebookStates,
      lastSeen,
      staleBooks,
    };
    const jobs: { book: Deployment; job: Job }[] = [];
    await pooled(plan.notebooks, async (book) => {
      signal?.throwIfAborted();
      const path = itemPath(book);
      const [item, instances, schedules] = await Promise.allSettled([
        this.api.get<RemoteItem>(path, signal),
        this.api.pages<Job>(path + '/jobs/instances', signal),
        !includeSchedules
          ? Promise.resolve(undefined)
          : book.restore
            ? Promise.resolve([])
            : this.listSchedules(book.id, signal),
      ]);
      signal?.throwIfAborted();
      const errors = [item, instances]
        .filter((v): v is PromiseRejectedResult => v.status === 'rejected')
        .map((v) => v.reason);
      const denied = errors.some((e) => e instanceof RequestError && [401, 403].includes(e.status));
      const missing =
        item.status === 'rejected' && item.reason instanceof RequestError && item.reason.status === 404;
      const accessible =
        item.status === 'fulfilled' && item.value.id === book.id && item.value.type === 'Notebook';
      notebookStates[book.id] = denied
        ? 'denied'
        : missing
          ? 'missing'
          : accessible
            ? 'available'
            : 'unavailable';
      if (accessible && !denied) result.available.push({ id: book.id, name: item.value.displayName });
      else result.problems.push(`${book.name}: cannot read the notebook. Its link was kept.`);
      if (schedules.status === 'fulfilled') result.schedules[book.id] = schedules.value;
      else result.problems.push(`${book.name}: cannot read schedules. ${errorText(schedules.reason)}`);
      if (instances.status === 'rejected')
        result.problems.push(`${book.name}: cannot read history. ${errorText(instances.reason)}`);
      if (denied || missing) {
        this.observed.delete(path);
        delete result.schedules[book.id];
        for (const key of this.completed.keys())
          if (key.startsWith(book.id + '/')) this.completed.delete(key);
        return;
      }
      if (accessible && instances.status === 'fulfilled')
        this.observed.set(path, {
          at: new Date().toISOString(),
          name: item.value.displayName,
          instances: instances.value,
        });
      const snapshot = this.observed.get(path);
      if (!snapshot) return;
      lastSeen[book.id] = snapshot.at;
      if (!accessible || instances.status === 'rejected') staleBooks.push(book.id);
      for (const job of snapshot.instances) if (job.itemId === book.id) jobs.push({ book, job });
    });
    signal?.throwIfAborted();
    const distinct = new Map(jobs.map((j) => [`${j.book.workspaceId}/${j.book.id}/${j.job.id}`, j]));
    const recent = Array.from(distinct.values()).sort(
      (a, b) =>
        Date.parse(timestamp(b.job.startTimeUtc)) - Date.parse(timestamp(a.job.startTimeUtc)) ||
        a.book.id.localeCompare(b.book.id) ||
        a.job.id.localeCompare(b.job.id)
    );
    result.runs = await pooled(recent, ({ book, job }) => this.evidence(plan, book, job, signal));
    signal?.throwIfAborted();
    return result;
  }
}
