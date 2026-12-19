import type { WorkloadClientAPI } from '@ms-fabric/workload-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { FabricClient } from '../../src/clients/FabricClient';
import { OneLakeClient } from '../../src/clients/OneLakeClient';
import { readJournal } from '../../src/clients/TransferJournal';
import { deployment, digest, metrics, receiptHash, recoveryPaths } from '../../src/model';
import { PlanCommands } from '../../src/operations';
import type { Run } from '../../src/types';
import {
  adls,
  execute,
  file,
  fixtureFiles,
  fixturePlan,
  folder,
  output,
  resultRun,
  sample,
  source,
  target,
} from './recoveryFixture';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function inMemoryStorage(storage: Record<string, string>) {
  const auth = { acquireFrontendAccessToken: async () => ({ token: 'fixture' }) };
  const api = new FabricClient({ auth } as unknown as WorkloadClientAPI);
  const options = { blocked: false, shortcut: false, raced: false };
  const calls: { uri: string; method?: string; query: string; match: string | null }[] = [];
  vi.stubGlobal('fetch', async (url: URL, { method, headers }: RequestInit) => {
    if (url.hostname === 'api.fabric.microsoft.com') {
      if (url.pathname.endsWith('/shortcuts'))
        return Response.json({ value: options.shortcut ? [{ path: 'Files', name: 'PRA_tests' }] : [] });
      if (url.pathname.endsWith(target.workspace.id))
        return Response.json({ id: target.workspace.id, displayName: target.workspace.name });
      return Response.json({
        id: target.lake.id,
        displayName: target.lake.name,
        properties: { defaultSchema: target.schema },
      });
    }
    const [, bucket, ...names] = decodeURIComponent(url.pathname).split('/');
    const base = `abfss://${bucket}@${url.hostname}`;
    const uri = `${base}/${names.join('/')}`;
    const match = new Headers(headers).get('If-Match');
    calls.push({ uri, method, query: url.search, match });
    if (url.searchParams.get('action') === 'checkAccess')
      return new Response(null, { status: options.blocked ? 403 : 200 });
    if (url.searchParams.get('resource') === 'filesystem') {
      const dir = `${base}/${url.searchParams.get('directory')}/`;
      return Response.json({
        paths: Object.keys(storage)
          .filter((key) => key.startsWith(dir))
          .map((key) => ({
            name: key.slice(base.length + 1),
            contentLength: Buffer.byteLength(storage[key]),
          })),
      });
    }
    if (method === 'DELETE') return new Response(null, { status: options.raced ? 412 : 200 });
    if (uri in storage) {
      const tag = (await digest(storage[uri])).slice(0, 16);
      return new Response(method === 'HEAD' ? null : storage[uri], {
        headers: {
          'content-length': String(Buffer.byteLength(storage[uri])),
          etag: `"${tag}"`,
          'x-ms-resource-type': 'file',
        },
      });
    }
    if (
      uri === `${output}/Files` ||
      uri === `${output}/Tables/dbo` ||
      Object.keys(storage).some((p) => p.startsWith(uri + '/'))
    )
      return new Response(null, { headers: { 'x-ms-resource-type': 'directory' } });
    return new Response(null, { status: 404 });
  });
  return {
    lake: new OneLakeClient(api, sample(1)),
    calls,
    options,
    deletes: () => calls.filter((c) => c.method === 'DELETE'),
  };
}

async function example(interrupted = false) {
  const plan = fixturePlan();
  const book = await deployment(plan);
  const saved = execute(book, fixtureFiles());
  const backup = resultRun(book, saved.receipt);
  const attempt = sample(6);
  const scope = await deployment(plan, {
    target,
    attempt,
    confirmedAt: new Date().toISOString(),
    point: saved.receipt.point,
    digest: saved.receipt.hash,
  });
  const test = execute(scope, saved.storage, interrupted ? 'interrupted' : undefined);
  const run: Run = interrupted
    ? { book: scope, id: crypto.randomUUID(), started: scope.restore!.confirmedAt!, status: 'failed' }
    : resultRun(scope, test.receipt);
  return { plan, backup, run, attempt, saved, test };
}

describe('read-only OneLake preflight and conditional cleanup', () => {
  it('checks the actual backup objects, missing log, rights and target conflicts without reading production', async () => {
    const { backup, plan, attempt, saved } = await example();
    const storage = Object.fromEntries(Object.entries(saved.storage).filter(([p]) => p.startsWith(adls)));
    const { lake, calls, options } = inMemoryStorage(storage);
    const check = () => lake.verifyRestore(backup, target, plan.itemId, attempt);
    await check();
    options.blocked = true;
    await expect(check()).rejects.toThrow('403');
    options.blocked = false;
    const path = `${output}/${recoveryPaths(backup.book.sources, target, attempt)[0]}`;
    storage[path] = 'existing';
    await expect(check()).rejects.toThrow(/already exists/);
    delete storage[path];
    const log = Object.keys(storage).find((k) => k.includes('/_delta_log/'))!;
    delete storage[log];
    await expect(check()).rejects.toThrow('404');
    expect(calls.every((c) => c.method === 'GET' || c.method === 'HEAD')).toBe(true);
    expect(calls.some(({ uri }) => uri.startsWith(`abfss://${plan.workspaceId}@`))).toBe(false);
  });

  it('finds completed checkpoints even without a final receipt and refuses unjournaled targets', async () => {
    const { backup, run, plan, attempt, test } = await example(true);
    const { lake } = inMemoryStorage(test.storage);
    const check = () => lake.verifyRestore(backup, target, plan.itemId, sample(7), run);
    const journal = `${adls}/${attempt}/journal/0.json`;
    expect(await check()).toEqual([await digest(test.storage[journal]), null]);
    delete test.storage[journal];
    await expect(check()).rejects.toThrow(/already exists/);
    await expect(lake.cleanupTest(run, plan.itemId, attempt)).rejects.toThrow(/manifest/);
  });

  it('never follows an arbitrary path or deletes a backup, a replaced file, an overlapping shortcut or another test', async () => {
    const { backup, run, plan, attempt, test } = await example();
    const { lake, options, deletes } = inMemoryStorage(test.storage);
    const cleanup = () => lake.cleanupTest(run, plan.itemId, attempt);
    await lake.cleanupTest(run, plan.itemId);
    await expect(lake.cleanupTest(backup, plan.itemId, attempt)).rejects.toThrow(/test manifest/);
    await expect(lake.cleanupTest(run, plan.itemId, sample(9))).rejects.toThrow(/does not match/);
    options.shortcut = true;
    await expect(cleanup()).rejects.toThrow(/shortcut/);
    options.shortcut = false;
    const journal = `${adls}/${attempt}/journal/0.json`;
    const original = test.storage[journal];
    const changed = JSON.parse(original);
    changed.files[0][0] = '/../other-test/results.txt';
    test.storage[journal] = JSON.stringify(changed);
    await expect(readJournal(test.storage[journal], run.book, plan.itemId, attempt, 0)).rejects.toThrow(
      /path/
    );
    await expect(cleanup()).rejects.toThrow(/journal/);
    test.storage[journal] = original;
    const result = test.writes.find((p) => p.endsWith('part.parquet'))!;
    test.storage[result] = 'id=2';
    await expect(cleanup()).rejects.toThrow(/changed/);
    expect(deletes()).toEqual([]);
    test.storage[result] = 'id=1';
    const added = result.replace('part.parquet', 'unrelated.parquet');
    test.storage[added] = 'new rows';
    await expect(cleanup()).rejects.toThrow(/unexpected file/);
    expect(deletes()).toEqual([]);
    delete test.storage[added];
    test.storage[`${output}/Files/PRA_tests/${sample(9)}/0/orders.csv`] = 'unrelated';
    await cleanup();
    expect(
      deletes()
        .map(({ uri }) => uri)
        .sort()
    ).toEqual(test.writes.filter((p) => p.startsWith(output)).sort());
    for (const { uri, match, query } of deletes()) {
      expect(query).toBe('?recursive=false');
      expect(match).toBe(`"${(await digest(test.storage[uri])).slice(0, 16)}"`);
    }
  });

  it('stops without reposting a failed conditional deletion', async () => {
    const { run, plan, attempt, test } = await example();
    const { lake, options, deletes } = inMemoryStorage(test.storage);
    options.raced = true;
    await expect(lake.cleanupTest(run, plan.itemId, attempt)).rejects.toThrow(/stopped after 0/);
    expect(deletes()).toHaveLength(1);
  });

  it('checks failed source versions before retrying and never reads successful production sources', async () => {
    const plan = fixturePlan([file, folder]);
    const book = await deployment(plan);
    const failed = `${source(folder)}/48`;
    const result = execute(book, { ...fixtureFiles(), [failed]: 'abc' }, 'omitted');
    const run = resultRun(book, result.receipt, 'partial');
    const { lake, calls } = inMemoryStorage(result.storage);
    await lake.verifyRetry(run, plan.itemId);
    result.storage[failed] = 'xyz';
    await expect(lake.verifyRetry(run, plan.itemId)).rejects.toThrow(/changed/);
    expect(calls.some((c) => c.uri === source(file))).toBe(false);
    expect(calls.every((c) => c.method === 'GET' || c.method === 'HEAD')).toBe(true);
  });
});

describe('operator confirmations', () => {
  it('refuses cleanup of an older job when the same restore notebook was run again', async () => {
    const demo = await DemoGateway.create();
    const plan = await demo.load();
    const inventory = await demo.inventory(plan);
    const test = inventory.runs.find((run) => run.book.restore)!;
    const commands = new PlanCommands(demo);
    const review = await commands.reviewCleanup(plan, test);
    const cleanup = vi.spyOn(demo, 'cleanupTest');
    const newer: Run = {
      ...test,
      id: crypto.randomUUID(),
      started: test.ended!,
      status: 'failed',
      receipt: undefined,
    };
    vi.spyOn(demo, 'inventory').mockResolvedValue({ ...inventory, runs: [newer, ...inventory.runs] });
    await expect(commands.cleanup(plan, test, review, review.exercise)).rejects.toThrow(/latest attempt/);
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('binds cleanup to an explicit, single-use confirmation and rechecks permissions and evidence', async () => {
    const demo = await DemoGateway.create();
    const plan = await demo.load();
    const test = (await demo.inventory(plan)).runs.find((r) => r.book.restore)!;
    const commands = new PlanCommands(demo);
    const cleanup = vi.spyOn(demo, 'cleanupTest');
    const stale = structuredClone(test);
    stale.receipt!.checks.pop();
    await expect(commands.reviewCleanup(plan, stale)).rejects.toThrow(/evidence changed/);
    expect(cleanup).not.toHaveBeenCalled();
    const review = await commands.reviewCleanup(plan, test);
    await expect(commands.cleanup(plan, test, review, 'other')).rejects.toThrow(/exact/);
    demo.context.canExecute = false;
    await expect(commands.cleanup(plan, test, review, review.exercise)).rejects.toThrow(/permission/);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(cleanup.mock.calls[0][1]).toBeUndefined();
    demo.context.canExecute = true;
    await commands.cleanup(plan, test, review, review.exercise);
    await expect(commands.cleanup(plan, test, review, review.exercise)).rejects.toThrow(/Review/);
    expect(cleanup).toHaveBeenCalledTimes(2);
    expect(await demo.load()).toEqual(plan);
  });

  it('requires a fresh simulation if the checkpoint set changes, preserving the original start and target', async () => {
    const demo = await DemoGateway.create(new URLSearchParams('interrupted'));
    const plan = await demo.load();
    const { runs } = await demo.inventory(plan);
    const test = runs.find((r) => r.book.restore)!;
    const backup = metrics(runs).latest;
    const original = test.book.restore!;
    const commands = new PlanCommands(demo);
    const deploy = vi.spyOn(demo, 'deploy');
    const preview = await commands.simulate(plan, backup, original.target, undefined, test);
    expect(preview.restore?.resume?.checkpoints.filter(Boolean)).toHaveLength(4);
    expect(preview.restore?.confirmedAt).toBe(original.confirmedAt);
    vi.spyOn(demo, 'verifyRestore').mockResolvedValueOnce(backup.book.sources.map(() => null));
    await expect(commands.restore(plan, backup, preview, () => {}, test)).rejects.toThrow(/stale/);
    expect(deploy).not.toHaveBeenCalled();
    expect(await demo.load()).toEqual(plan);
  });

  it('blocks retry when versions disappear after review or the selected proof has expired', async () => {
    const demo = await DemoGateway.create();
    const plan = await demo.load();
    const { runs } = await demo.inventory(plan);
    const partial = runs.find((r) => r.status === 'partial')!;
    const commands = new PlanCommands(demo);
    const submit = vi.spyOn(demo, 'run');
    const preview = await commands.reviewRetry(plan, partial);
    vi.spyOn(demo, 'verifyRetry').mockRejectedValueOnce(new Error('Missing version.'));
    await expect(commands.retry(plan, partial, preview, () => {})).rejects.toThrow(/full backup/);
    const backup = metrics(runs).latest;
    const { hash, ...body } = backup.receipt!;
    body.expiresAt = partial.started;
    backup.receipt = { ...body, hash: await receiptHash(body) };
    expect(backup.receipt.hash).not.toBe(hash);
    await expect(commands.simulate(plan, backup, target)).rejects.toThrow(/verified backup/);
    expect(submit).not.toHaveBeenCalled();
    expect(await demo.load()).toEqual(plan);
  });
});
