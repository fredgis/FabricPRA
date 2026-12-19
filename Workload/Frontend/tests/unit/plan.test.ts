import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoGateway, demoTime } from '../../src/clients/DemoGateway';
import {
  count,
  deployment,
  displayDuration,
  filterRuns,
  metrics,
  objectives,
  receiptHash,
  receiptStatus,
  reconcilePending,
  toggleSource,
  validatePlan,
  validateSelection,
} from '../../src/model';
import { ipynb, notebook } from '../../src/notebook';
import { PlanCommands } from '../../src/operations';
import { selectLakehouse } from '../../src/lakeSelection';
import type { Plan, Run, Target } from '../../src/types';

let gateway: DemoGateway, plan: Plan, runs: Run[], full: Run, target: Target;
beforeEach(async () => {
  gateway = await DemoGateway.create();
  plan = await gateway.load();
  runs = (await gateway.inventory(plan)).runs;
  full = metrics(runs).latest;
  target = plan.notebooks.find((b) => b.restore)!.restore!.target;
});

describe('source and proof boundaries', () => {
  it('does not replace a selection when a schema read fails or another lake would exceed the cap', async () => {
    const [lake, second] = await gateway.children();
    const original = structuredClone(plan.sources);
    const unreadable = {
      children: async (node?: import('../../src/types').Node) => {
        if (node?.path === 'Tables/ny') throw new Error('Schema unavailable');
        return gateway.children(node);
      },
    };
    await expect(selectLakehouse(unreadable, lake, plan.sources)).rejects.toThrow('Schema unavailable');
    expect(plan.sources).toEqual(original);
    const otherSources = Array.from({ length: 100 }, (_, i) => ({
      ...plan.sources[0],
      lake: second.lake,
      path: `Tables/dbo/item${i}`,
    }));
    await expect(selectLakehouse(gateway, lake, otherSources)).rejects.toThrow(/up to 100/);
    const whole = await selectLakehouse(gateway, lake, plan.sources);
    expect(whole.filter((s) => s.path.startsWith('Files'))).toMatchObject([
      { path: 'Files', kind: 'folder' },
    ]);
    expect(await selectLakehouse(gateway, lake, whole)).toEqual(whole);
  });
  it('keeps partial minutes below the next hour and includes minutes from one hour onward', () => {
    expect(displayDuration(0)).toBe('0 min');
    expect(displayDuration(7900)).toBe('<1 min');
    expect(displayDuration(3599999)).toBe('59 min');
    expect(displayDuration(3600000)).toBe('1 h 00 min');
    expect(displayDuration(7500000)).toBe('2 h 05 min');
    expect(displayDuration(91800000)).toBe('25 h 30 min');
  });

  it('collapses children and refuses overlapping, escaped or internal paths', () => {
    const file = plan.sources.find((s) => s.kind === 'file')!;
    const parent = { ...file, path: 'Files/miniTPCH', kind: 'folder' as const };
    expect(toggleSource([file], parent, true)).toEqual([parent]);
    expect(toggleSource([parent], file, true)).toEqual([parent]);
    expect(() => validateSelection({ ...plan, sources: [parent, file] })).toThrow(/descendants/);
    for (const path of [
      'Files/../x',
      'Files/dir/_delta_log',
      'Files/%2e',
      'Files/a?sig=x',
      'Files/a\\b',
      'Tables/a',
    ]) {
      expect(() => validateSelection({ ...plan, sources: [{ ...file, path }] })).toThrow();
    }
    expect(() => validatePlan({ ...plan, workspaceId: crypto.randomUUID() }, gateway.context)).toThrow(
      /different/
    );
    expect(() =>
      validateSelection({ ...plan, destination: { ...plan.destination, account: 'host.example' } })
    ).toThrow(/account/);
  });

  it('uses a deterministic signature and the reviewed cells for the deployed notebook', async () => {
    const book = await deployment(plan);
    expect(await deployment({ ...plan, sources: [...plan.sources].reverse() })).toEqual(book);
    const cells = notebook(book, plan.itemId, plan.workspaceId);
    const exported = JSON.parse(Buffer.from(ipynb(cells), 'base64').toString('utf-8'));
    expect(exported.cells.map((cell: { source: string[] }) => cell.source.join('').trimEnd())).toEqual(
      cells.map((c) => c.code)
    );
    expect(
      notebook(book, plan.itemId, plan.workspaceId)
        .map((c) => c.code)
        .join('\n')
    ).not.toMatch(/callbackToken|[?&]sig=/);
  });

  it('accepts a matching receipt and rejects missing, empty, mismatched and unpinned items', async () => {
    const receipt = full.receipt!;
    const { hash, ...payload } = receipt;
    expect(await receiptHash(payload)).toBe(hash);
    const status = () => receiptStatus(receipt, full.book, plan.itemId);
    expect(status()).toBe('verified');
    const table = receipt.checks.find((c) => c.version !== undefined)!;
    table.version = undefined;
    expect(status()).toBe('unverified');
    table.version = 0;
    table.files = table.verified = 0;
    expect(status()).toBe('unverified');
    table.files = table.verified = 1;
    table.source += 'x';
    expect(status()).toBe('unverified');
    receipt.checks.pop();
    expect(status()).toBe('unverified');
  });

  it('keeps the last verified point after a partial run and never counts in-flight jobs or tests as successes', () => {
    const report = metrics(runs);
    expect(report).toMatchObject({ finished: 8, successful: 6, active: 3, rate: 75 });
    const partial = runs.find((r) => r.status === 'partial')!;
    expect([count(partial, 'verified'), count(partial, 'files')]).toEqual([47, 48]);
    expect(receiptStatus(partial.receipt!, partial.book, plan.itemId)).toBe('partial');
    const date = partial.started.slice(0, 10);
    expect(
      filterRuns(runs, {
        search: partial.id,
        status: 'partial',
        from: date,
        until: new Date(Date.parse(date) + 86400000).toISOString(),
      })
    ).toEqual([partial]);
    expect(metrics([partial]).latest).toBeUndefined();
    expect(metrics(runs.filter((r) => r.status === 'running')).rate).toBeNull();
    expect(objectives(plan, runs, demoTime)).toMatchObject({ age: 7200000, elapsed: 1380000 });
    expect(
      objectives({ ...plan, destination: { ...plan.destination, prefix: 'other' } }, runs, demoTime).age
    ).toBeUndefined();
    expect(objectives(plan, [full], demoTime).elapsed).toBeUndefined();
  });
});

describe('commands', () => {
  it('updates the selected backup in place while keeping triggers and the original restorable revision', async () => {
    const commands = new PlanCommands(gateway);
    const book = full.book;
    const deploy = vi.spyOn(gateway, 'deploy'),
      run = vi.spyOn(gateway, 'run');
    const change = { sources: book.sources.slice(1), destination: book.destination };
    const saved = await commands.updateNotebook(plan, book, change);
    const current = saved.notebooks.find((b) => b.id === book.id)!;
    expect(current.name).toBe(book.name);
    expect(current.sources).toEqual(change.sources);
    expect(current.signature).not.toBe(book.signature);
    expect(saved.notebooks).toHaveLength(plan.notebooks.length);
    expect(saved.rules).toEqual(plan.rules);
    expect(saved.previousNotebooks).toEqual([book]);
    expect((await commands.simulate(saved, full, target)).sources).toEqual(book.sources);
    expect(run).not.toHaveBeenCalled();
    expect(deploy).not.toHaveBeenCalled();
    await expect(commands.updateNotebook(plan, book, change)).rejects.toThrow(/changed/i);
    const reverted = await commands.updateNotebook(saved, current, book);
    expect(reverted.notebooks.find((b) => b.id === book.id)?.signature).toBe(book.signature);
    expect(reverted.previousNotebooks).toEqual([current]);
  });

  it('rejects an edit of an active or unlinked notebook and never promotes an empty selection', async () => {
    const commands = new PlanCommands(gateway);
    const [book] = plan.notebooks;
    const change = { sources: book.sources.slice(1), destination: book.destination };
    await expect(commands.updateNotebook(plan, { ...book, id: crypto.randomUUID() }, change)).rejects.toThrow(
      /linked/i
    );
    await expect(commands.updateNotebook(plan, book, { ...change, sources: [] })).rejects.toThrow(/source/i);
    const reserved = await gateway.save({
      ...plan,
      pending: { notebookId: book.id, requested: new Date().toISOString() },
    });
    await expect(commands.updateNotebook(reserved, book, change)).rejects.toThrow(/pending/i);
    expect(await gateway.load()).toEqual(reserved);
  });

  it('unblocks a reopened plan only for the exact finished job, not a name, another run or an unknown status', () => {
    const pending = { notebookId: full.book.id, requested: full.started, instanceId: full.id };
    const reopened = { ...plan, pending };
    expect(reconcilePending(reopened, runs).pending).toBeUndefined();
    expect(reconcilePending(reopened, []).pending).toEqual(pending);
    expect(reconcilePending(reopened, [{ ...full, id: crypto.randomUUID() }]).pending).toEqual(pending);
    expect(reconcilePending(reopened, [{ ...full, book: plan.notebooks[1] }]).pending).toEqual(pending);
    for (const status of ['running', 'queued', 'unverified'] as const) {
      expect(reconcilePending(reopened, [{ ...full, status, receipt: undefined }]).pending).toEqual(pending);
    }
    const completed = {
      ...full,
      status: 'unverified' as const,
      receipt: undefined,
      fabricStatus: 'Completed',
    };
    expect(reconcilePending(reopened, [completed]).pending).toBeUndefined();
    expect(metrics([completed]).latest).toBeUndefined();
    expect(
      reconcilePending({ ...reopened, pending: { ...pending, instanceId: undefined } }, runs).pending
    ).toBeDefined();
    expect(reopened.pending).toEqual(pending);
  });

  it('deploys a second selection without running it or discarding a pending request and the first schedule', async () => {
    const pending = { notebookId: full.book.id, requested: full.started, instanceId: full.id };
    const saved = await gateway.save({ ...plan, pending });
    const run = vi.spyOn(gateway, 'run');
    const commands = new PlanCommands(gateway);
    const linked = await commands.deploy({ ...saved, sources: saved.sources.slice(0, 2) });
    const after = await gateway.load();
    expect(after.notebooks).toEqual([linked.book, ...saved.notebooks]);
    expect(after.rules).toEqual(saved.rules);
    expect(after.pending).toEqual(pending);
    expect((await gateway.inventory(after)).runs).toEqual(runs);
    expect(run).not.toHaveBeenCalled();
    const second = await commands.execute(after, () => {});
    expect(run).toHaveBeenCalledWith(linked.book);
    const reopened = await gateway.load();
    expect(reopened.rules).toEqual(saved.rules);
    await expect(commands.execute(reopened, () => {}, full.book)).rejects.toThrow(/pending/);
    await expect(commands.execute(reopened, () => {}, linked.book)).rejects.toThrow(/pending/);
    expect(reconcilePending(reopened, [full]).pending).toMatchObject({
      notebookId: linked.book.id,
      instanceId: second.instanceId,
    });
    const finished: Run = {
      ...full,
      book: linked.book,
      id: second.instanceId!,
      status: 'failed',
      receipt: undefined,
    };
    expect(reconcilePending(reopened, [finished]).pending).toEqual(pending);
    expect(reconcilePending(reopened, [finished, full]).pending).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps a lost response isolated to its notebook, including after a later submission and reopen', async () => {
    const [a, b] = plan.notebooks;
    const commands = new PlanCommands(gateway);
    const run = vi.spyOn(gateway, 'run').mockRejectedValueOnce(new Error('Timeout'));
    await expect(commands.execute(plan, () => {}, a)).rejects.toThrow(/No automatic retry/);
    const pending = (await gateway.load()).pending;
    const accepted = await commands.execute(await gateway.load(), () => {}, b);
    const reopened = await gateway.load();
    await expect(commands.execute(reopened, () => {}, a)).rejects.toThrow(/pending/);
    await expect(commands.execute(reopened, () => {}, b)).rejects.toThrow(/pending/);
    const finished = {
      ...full,
      book: b,
      id: accepted.instanceId!,
      status: 'cancelled' as const,
      receipt: undefined,
    };
    const remaining = reconcilePending(reopened, [finished, full]);
    expect(remaining.pending).toEqual(pending);
    await expect(commands.execute(remaining, () => {}, a)).rejects.toThrow(/pending/);
    await commands.execute(remaining, () => {}, b);
    expect(run.mock.calls.map(([book]) => book.id)).toEqual([a.id, b.id, b.id]);
  });

  it('never runs on deploy, deduplicates deploy and blocks concurrent or uncertain submissions', async () => {
    const commands = new PlanCommands(gateway),
      deploy = vi.spyOn(gateway, 'deploy'),
      run = vi.spyOn(gateway, 'run');
    plan.destination.prefix = 'different';
    const linked = await commands.deploy(plan);
    const again = await commands.deploy(linked.plan);
    expect(deploy).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
    const accepted = commands.execute(again.plan, () => {});
    await expect(commands.execute(again.plan, () => {})).rejects.toThrow(/pending/);
    const result = await accepted;
    const persisted = await gateway.load();
    expect(persisted.pending?.instanceId).toBe(result.instanceId);
    await expect(commands.execute(persisted, () => {})).rejects.toThrow(/pending/);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('retains the intent on a lost response instead of reposting the job', async () => {
    const commands = new PlanCommands(gateway);
    vi.spyOn(gateway, 'run').mockRejectedValue(new Error('Connection lost'));
    await expect(commands.execute(plan, () => {})).rejects.toThrow(/No automatic retry/);
    expect((await gateway.load()).pending?.notebookId).toBe(plan.notebooks[0].id);
    await expect(commands.execute(plan, () => {})).rejects.toThrow(/changed/);
    expect(gateway.run).toHaveBeenCalledTimes(1);
  });
  it('simulates without writes, blocks same-workspace, partial and changed targets, then rechecks at confirmation', async () => {
    const commands = new PlanCommands(gateway),
      verify = vi.spyOn(gateway, 'verifyRestore'),
      run = vi.spyOn(gateway, 'run'),
      deploy = vi.spyOn(gateway, 'deploy');
    await expect(
      commands.simulate(plan, full, {
        ...target,
        workspace: { ...target.workspace, id: plan.workspaceId.toUpperCase() },
      })
    ).rejects.toThrow(/separate/);
    await expect(commands.simulate(plan, runs.find((r) => r.status === 'partial')!, target)).rejects.toThrow(
      /verified/
    );
    const preview = await commands.simulate(plan, full, target);
    expect(run).not.toHaveBeenCalled();
    expect(deploy).not.toHaveBeenCalled();
    verify.mockRejectedValueOnce(new Error('Conflict'));
    await expect(commands.restore(plan, full, preview, () => {})).rejects.toThrow('Conflict');
    expect(deploy).not.toHaveBeenCalled();
    await commands.restore(plan, full, preview, () => {});
    expect(verify).toHaveBeenCalledTimes(3);
    expect(deploy).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].workspaceId).toBe(target.workspace.id);
  });
});
