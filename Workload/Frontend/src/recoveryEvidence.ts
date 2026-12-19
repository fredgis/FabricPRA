import type { Check, Deployment, Receipt, Run, Source, TransferCounts } from './types';

export const exerciseId = (restore: NonNullable<Deployment['restore']>) =>
  restore.resume?.exercise ?? restore.attempt;

// A journaled exercise ends at the final verification, not at Spark teardown.
export const exerciseEnd = (run: Run) => run.receipt?.checks.at(-1)?.checkedAt ?? run.ended;

// Report retention and the validity of a backup are separate policies.
export const expiredEvidence = (run: Run, now: number) =>
  run.receipt?.expiresAt !== undefined && !(Date.parse(run.receipt.expiresAt) > now);

const sha = /^[a-f\d]{64}$/;
export const journalFailure = (c: Check) =>
  !c.ok &&
  c.files > 0 &&
  c.verified === c.files &&
  !c.omitted &&
  !!c.errors &&
  /journal/i.test(c.reason ?? '');
const amount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function transferTotals(checks: Check[]) {
  const result = { files: 0, verified: 0, bytes: 0, errors: 0, omitted: 0 };
  for (const c of checks) {
    for (const key of Object.keys(result) as (keyof TransferCounts)[]) {
      const n = c[key];
      if (!amount(n) || !amount(result[key] + n)) return;
      result[key] += n;
    }
  }
  return result;
}

export function matchesTotals({ totals, checks }: Receipt) {
  const expected = transferTotals(checks);
  return (
    !!totals &&
    !!expected &&
    (Object.keys(expected) as (keyof TransferCounts)[]).every((key) => totals[key] === expected[key])
  );
}

export function journaledCheck(c: Check, kind: Source['kind']) {
  if (
    !amount(c.errors) ||
    !amount(c.omitted) ||
    !c.checkedAt ||
    !Number.isFinite(Date.parse(c.checkedAt)) ||
    (c.reason !== undefined && typeof c.reason !== 'string') ||
    (c.reused !== undefined && typeof c.reused !== 'boolean') ||
    (c.retryable !== undefined && typeof c.retryable !== 'boolean') ||
    (c.journal !== undefined && !sha.test(c.journal)) ||
    (c.fingerprint !== undefined && !sha.test(c.fingerprint))
  )
    return false;
  if (c.ok)
    return (
      !c.errors &&
      !c.omitted &&
      !!c.journal &&
      !c.retryable &&
      (kind === 'delta' || c.fingerprint === c.digest)
    );
  if (!c.errors && !c.omitted) return false;
  return !c.retryable || (kind === 'delta' ? amount(c.version) : !!c.fingerprint && !!c.journal);
}

export function retryEligible(run: Run) {
  return (
    !!run.book.generator &&
    !run.book.restore &&
    !!run.receipt &&
    (run.status === 'partial' || run.status === 'failed') &&
    run.receipt.checks.some((c) => !c.ok) &&
    run.receipt.checks.every((c) => c.ok || c.retryable === true)
  );
}

export function resumeEligible(run: Run) {
  return (
    !!run.book.generator &&
    !!run.book.restore?.confirmedAt &&
    ['partial', 'failed', 'cancelled', 'unverified'].includes(run.status) &&
    (run.status !== 'unverified' || run.fabricStatus === 'Completed')
  );
}

export function cleanupEligible(run: Run) {
  return (
    !!run.book.generator &&
    !!run.book.restore?.confirmedAt &&
    (run.status === 'verified' || run.status === 'partial') &&
    !!run.receipt?.checks.some((c) => c.ok && !!c.journal)
  );
}
