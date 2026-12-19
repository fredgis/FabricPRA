import { describe, expect, it } from 'vitest';
import { deployment, digest, receiptHash, receiptStatus } from '../../src/model';
import { notebook } from '../../src/notebook';
import { retryEligible } from '../../src/recoveryEvidence';
import type { Deployment } from '../../src/types';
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
  table,
  target,
  type SyntheticResult,
} from './recoveryFixture';

const restore = { target, point: sample(6), digest: 'a'.repeat(64), attempt: sample(7) };

it.each([
  [
    'named',
    false,
    '3338b4dddce05cd7fc7f4945a6f5f4b204cb2a5d882dfb86456e1900b9945d4e',
    '3a33875967bcb418a9002be64205a4d98b95e487cda90066fae28c2fa5ddd2e5',
  ],
  [
    'named',
    true,
    '7db94070675bc747a6f7c2e28334e0ab76fd803f6dd20aae24870f7c851bb9d2',
    '08ecc2ca00e8224f6ead629188f21998ff7f9c466837516dd5e9cc2c1cb69af6',
  ],
  [
    'indexed',
    true,
    'c5f02ccb0dbba2dbbb5e9979397190aaefefab1c088987c0fe88f741774780af',
    '32ef7c1e23cc43cca3d9f5ccdf6c2cf3866c4702e25efb0da98ffe9c4d30a59b',
  ],
] as const)(
  'keeps deployed %s cells and signatures intact (restore: %s)',
  async (layout, test, signature, hash) => {
    const plan = fixturePlan();
    const book = await deployment(plan, test ? restore : undefined, layout);
    expect(book.signature).toBe(signature);
    expect(
      await digest(
        notebook(book, plan.itemId, plan.workspaceId)
          .map((c) => c.code)
          .join('\n')
      )
    ).toBe(hash);
  }
);

async function proof(result: SyntheticResult, book: Deployment, expected: string) {
  expect(result.error).toBeUndefined();
  const { hash, ...body } = result.receipt;
  const stored = result.storage[`${adls}/${body.point}/manifest.json`];
  expect(JSON.parse(stored)).toEqual(body);
  expect(await receiptHash(body)).toEqual(hash);
  expect(await digest(stored)).toEqual(hash);
  expect(receiptStatus(result.receipt, book, sample(3))).toBe(expected);
}

describe('generated transfers', () => {
  it('leaves a named, self-contained manual recovery package even when the source control plane is offline', async () => {
    const copy = await deployment(fixturePlan());
    const result = execute(copy, fixtureFiles());
    await proof(result, copy, 'verified');
    const { receipt, storage } = result;
    const point = `${adls}/${receipt.point}`;
    const guide = storage[`${point}/RECOVERY.txt`];
    expect(guide).toContain('Files/retail/orders.csv');
    expect(guide).toContain('Tables/dbo/stores');
    expect(guide).toContain(receipt.hash);
    const map = JSON.parse(storage[`${point}/recovery.json`]);
    expect(map).toMatchObject({
      format: 'fabricpra/recovery/1',
      status: 'verified',
      manifestSha256: receipt.hash,
      point: receipt.point,
      plan: { id: receipt.plan },
      workspace: { name: 'Sample workspace' },
      notebook: { name: 'Orders', signature: copy.signature },
    });
    expect(map.metadataWarnings.length).toBeGreaterThan(0);
    expect(map.objects).toMatchObject([
      { lakehouseName: 'Fixture', kind: 'file', sourcePath: file.path, backupPath: file.path },
      { kind: 'delta', schema: 'dbo', name: 'stores', version: 0 },
    ]);
    const reference = storage[`${point}/notebook.ipynb`];
    expect(await digest(reference)).toBe(map.notebook.sha256);
    expect(JSON.parse(reference).cells.every((cell: { outputs: unknown[] }) => !cell.outputs.length)).toBe(
      true
    );
    const index = Object.keys(storage).find((path) => path.includes('/fabricpra/catalog/'))!;
    expect(index).toContain('Orders');
    expect(storage[index]).toContain(`${receipt.plan}/${receipt.point}/RECOVERY.txt`);
    expect(guide + storage[`${point}/recovery.json`]).not.toContain('excluded-identity');
  });
  it('does not count a journal mismatch as a second copy failure or overwrite its evidence', async () => {
    const book = await deployment(fixturePlan([file]));
    const result = execute(book, fixtureFiles(), 'damaged-journal');
    await proof(result, book, 'partial');
    expect(result.receipt.checks[0]).toMatchObject({
      ok: false,
      verified: 1,
      errors: 1,
      omitted: 0,
      reason: expect.stringMatching(/object journal/i),
    });
    expect(result.writes.filter((n) => n.endsWith('/journal/0.json'))).toHaveLength(1);
    expect(result.storage[`${adls}/${result.receipt.point}/RECOVERY.txt`]).toContain('PARTIAL');
  });
  it('checks large journals in full and reads them back during isolated recovery', async () => {
    const plan = fixturePlan([folder]);
    const book = await deployment(plan);
    const paths = Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [
        `${source(folder)}/part-${String(i).padStart(5, '0')}-chunk-00000000.json`,
        'abc',
      ])
    );
    const backup = execute(book, paths, 'short-head');
    await proof(backup, book, 'verified');
    const point = backup.receipt.point;
    expect(backup.storage[`${adls}/${point}/journal/0.json`].length).toBeGreaterThan(524288);
    const offline = Object.fromEntries(Object.entries(backup.storage).filter(([p]) => p.startsWith(adls)));
    const test = await deployment(plan, {
      target,
      point,
      digest: backup.receipt.hash,
      confirmedAt: new Date().toISOString(),
      attempt: sample(7),
    });
    const recovered = execute(test, offline, 'short-head');
    await proof(recovered, test, 'verified');
    expect(recovered.receipt.totals).toMatchObject({ verified: 5000, errors: 0, omitted: 0 });
  }, 30000);
  it('preserves v0.5 cells and signatures when the journal transport changes', async () => {
    const plan = fixturePlan();
    const old = await deployment(plan, undefined, 'named', { generator: '0.5.0' });
    expect(old.signature).toBe('982679d003586f77544c3982f1e820016ed5a06394bcc077d3df82a74dc0b0e7');
    expect(
      await digest(
        notebook(old, plan.itemId, plan.workspaceId)
          .map((c) => c.code)
          .join('\n')
      )
    ).toBe('16cf2028981f376b1ea8b5a243d610f3b4842bc6b917720dc22f1c53f447710a');
  });
  it('supports the Fabric native deletion-vector protocol, but not unrelated features or changed legacy cells', async () => {
    const plan = fixturePlan();
    const original = await deployment(plan, undefined, 'named', { generator: '0.4.0' });
    expect(original.signature).toBe('d31b77f3f3a538cf98d101b02db27649ac4f4c5699c3d320d63893d6265bdbda');
    expect(
      await digest(
        notebook(original, plan.itemId, plan.workspaceId)
          .map((c) => c.code)
          .join('\n')
      )
    ).toBe('b6789bd4dc5721fd06af21713e8a173affd89214db4f474d1b86449116efea85');
    const current = await deployment(fixturePlan([table]));
    await proof(execute(current, fixtureFiles(), 'native-dv'), current, 'verified');
    await proof(execute(current, fixtureFiles(), 'extra-feature'), current, 'failed');
  });
  it('separates 47/48 and reuses the 47 verified files without changing the original attempt or data time', async () => {
    const plan = fixturePlan([folder, table]);
    const book = await deployment(plan);
    const storage = {
      ...fixtureFiles(),
      ...Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`${source(folder)}/${i + 1}`, 'abc'])),
    };
    const partial = execute(book, storage, 'omitted');
    await proof(partial, book, 'partial');
    const { receipt } = partial;
    expect(receipt.checks[0]).toMatchObject({ verified: 47, files: 48, bytes: 141, errors: 0, omitted: 1 });
    expect(receipt.totals).toEqual({ verified: 49, files: 50, bytes: 148, errors: 0, omitted: 1 });
    expect(retryEligible(resultRun(book, receipt, 'partial'))).toBe(true);
    const retry = await deployment(plan, undefined, 'named', {
      generator: '0.4.0',
      retry: {
        signature: book.signature,
        digest: receipt.hash,
        point: receipt.point,
      },
    });
    const changed = execute(retry, { ...partial.storage, [`${source(folder)}/48`]: 'v2' });
    expect(changed.error).toMatch(/new full backup/);
    expect(changed.writes).toEqual([]);
    const fresh = execute(retry, partial.storage);
    await proof(fresh, retry, 'verified');
    expect(fresh.receipt.point).not.toBe(receipt.point);
    expect(fresh.receipt.asOf).toBe(receipt.asOf);
    expect(fresh.reads.filter((path) => path.startsWith(`copy ${source(folder)}`))).toEqual([
      `copy ${source(folder)}/48`,
    ]);
    expect(fresh.reads.some((p) => p.includes(source(table)))).toBe(false);
    expect(fresh.writes.every((path) => path.startsWith(`${adls}/${fresh.receipt.point}/`))).toBe(true);
    expect(fresh.storage).toMatchObject(partial.storage);
  });

  it.each([
    ['empty', 0, 1, 'failed'],
    ['denied', 1, 0, 'failed'],
    ['failed', 1, 1, 'failed'],
    ['changed', 1, 0, 'partial'],
  ] as const)('does not promote a %s source', async (fault, errors, omitted, status) => {
    const book = await deployment(fixturePlan([folder]));
    const result = execute(book, fault === 'empty' ? {} : { [`${source(folder)}/a`]: 'abc' }, fault);
    await proof(result, book, status);
    expect(result.receipt.totals).toMatchObject({ errors, omitted });
    expect(result.receipt.checks[0]).toMatchObject({ ok: false, errors, omitted });
    if (fault !== 'failed') expect(result.receipt.checks[0].retryable).not.toBe(true);
  });

  it('rejects unsupported Delta and missing commits; never promotes altered totals or a missing journal', async () => {
    const book = await deployment(fixturePlan([table]));
    const unsupported = execute(book, fixtureFiles(), 'unsupported');
    await proof(unsupported, book, 'failed');
    expect(unsupported.receipt.checks[0].reason).toMatch(/Unsupported Delta/);
    const incomplete = execute(book, { [source(table) + '/part.parquet']: 'orphan' });
    await proof(incomplete, book, 'failed');
    expect(incomplete.receipt.checks[0].reason).toMatch(/Delta log/);
    const { receipt } = execute(book, fixtureFiles());
    for (const change of [
      { totals: { ...receipt.totals!, errors: 1 } },
      { checks: [{ ...receipt.checks[0], journal: undefined }] },
      { checks: [{ ...receipt.checks[0], omitted: 1 }], totals: { ...receipt.totals!, omitted: 1 } },
    ])
      expect(receiptStatus({ ...receipt, ...change }, book, sample(3))).toBe('unverified');
  });

  it('restores an empty file and Delta offline; resumes after a hard interruption without rewriting that file', async () => {
    const plan = fixturePlan();
    const copy = await deployment(plan);
    const backup = execute(copy, fixtureFiles());
    await proof(backup, copy, 'verified');
    expect(backup.receipt.checks[0]).toMatchObject({ bytes: 0, verified: 1 });
    const immutable = Object.fromEntries(Object.entries(backup.storage).filter(([p]) => p.startsWith(adls)));
    const spec = {
      target,
      point: backup.receipt.point,
      digest: backup.receipt.hash,
      confirmedAt: new Date().toISOString(),
      attempt: sample(6),
    };
    const test = await deployment(plan, spec);
    const interrupted = execute(test, immutable, 'interrupted');
    expect(interrupted.error).toMatch(/Interrupted/);
    expect(interrupted.receipt).toBeUndefined();
    const recordedFile = interrupted.writes.find((w) => w.startsWith(output))!;
    const journal = `${adls}/${spec.attempt}/journal/0.json`;
    const checkpoint = await digest(interrupted.storage[journal]);
    const continuation = await deployment(plan, {
      ...spec,
      attempt: sample(7),
      resume: { exercise: spec.attempt, checkpoints: [checkpoint, null] },
    });
    const conflict = execute(continuation, { ...interrupted.storage, [recordedFile]: 'another version' });
    expect(conflict.error).toMatch(/unauthorized/);
    expect(conflict.writes).toEqual([]);
    const resumed = execute(continuation, interrupted.storage);
    await proof(resumed, continuation, 'verified');
    expect(resumed.receipt.checks[0]).toMatchObject({ reused: true, journal: checkpoint, bytes: 0 });
    expect(resumed.writes).not.toContain(recordedFile);
    expect(resumed.storage).toMatchObject(interrupted.storage);
    expect(resumed.writes.some((path) => path.startsWith(`${output}/Tables/dbo/pra_`))).toBe(true);
    expect(
      [...resumed.writes, ...resumed.reads].some((p) => p.includes(`abfss://${plan.workspaceId}@`))
    ).toBe(false);
    const blocked = execute(test, resumed.storage);
    expect(blocked.error).toMatch(/FileExistsError/);
    expect(blocked.writes).toEqual([]);
  });
});
