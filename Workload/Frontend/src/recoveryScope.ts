import { definitionKey, metrics, objectives, pendingRequests } from './model';
import { exerciseEnd, expiredEvidence } from './recoveryEvidence';
import type { Deployment, Inventory, Plan, Run } from './types';

const backup = (book: Deployment) => !book.restore && !book.retry;
const forBook = (plan: Plan, book?: Deployment): Plan =>
  book ? { ...plan, sources: book.sources, destination: book.destination } : plan;

function monitoredBook(plan: Plan) {
  const key = definitionKey(plan);
  return plan.notebooks.find(
    (book) =>
      backup(book) &&
      (plan.objectiveNotebookId
        ? book.id === plan.objectiveNotebookId
        : definitionKey(forBook(plan, book)) === key)
  );
}

/** A second deployment changes the saved draft, not the backup that owns the alert policy. */
export function keepMonitoring(current: Plan, next: Plan): Plan {
  if (
    current.objectiveNotebookId ||
    next.objectiveNotebookId ||
    definitionKey(current) === definitionKey(next)
  )
    return next;
  const book = monitoredBook(current);
  return book && next.notebooks.some((b) => b.id === book.id && b.signature === book.signature)
    ? { ...next, objectiveNotebookId: book.id }
    : next;
}

export function monitoredPlan(plan: Plan) {
  return plan.objectiveNotebookId ? forBook(plan, monitoredBook(plan)) : plan;
}

export type RecoveryReading = { at: number; runs: Run[] };
const jobKey = (run: Run) => `${run.book.id}/${run.id}`;
const active = (run: Run) => run.status === 'queued' || run.status === 'running';
const recent = (stamp: string, now: number) => {
  const age = now - Date.parse(stamp);
  return age >= 0 && age < 120000;
};

/** Fabric can publish Completed before it exposes the notebook exit value. */
export function awaitingResult(run: Run, now: number) {
  return (
    active(run) ||
    (run.status === 'unverified' && run.fabricStatus === 'Completed' && !!run.ended && recent(run.ended, now))
  );
}

/** History and alerts stay live. Only the displayed measurements wait for overlapping backups. */
export function recoveryReading(
  previous: RecoveryReading | undefined,
  plan: Plan,
  next: Inventory,
  now: number
) {
  const fresh = { at: now, runs: next.runs };
  if (!previous || next.problems.length || next.staleBooks?.length) return fresh;
  const priorJobs = new Set(previous.runs.filter(active).map(jobKey));
  const requests = new Map(
    pendingRequests(plan)
      .filter((r) => r.instanceId && plan.notebooks.some((b) => b.id === r.notebookId && !b.restore))
      .map((r) => [`${r.notebookId}/${r.instanceId}`, r.requested])
  );
  const waiting = next.runs.some((run) => {
    if (run.book.restore) return false;
    const key = jobKey(run);
    const requested = requests.delete(key);
    return awaitingResult(run, now) && (requested || !priorJobs.has(key));
  });
  if (!waiting && !Array.from(requests.values()).some((stamp) => recent(stamp, now))) return fresh;

  // Do not pin revoked, unlinked or expired evidence, even during a long-running copy.
  const linked = new Set(plan.notebooks.map((b) => b.id));
  const validity = (plan.maxExerciseDays ?? 30) * 86400000;
  for (const run of previous.runs) {
    if (run.status !== 'verified') continue;
    if (!linked.has(run.book.id) || (next.notebookStates && next.notebookStates[run.book.id] !== 'available'))
      return fresh;
    if (!expiredEvidence(run, previous.at) && expiredEvidence(run, now)) return fresh;
    if (run.book.restore) {
      const until = Date.parse(exerciseEnd(run)!) + validity;
      if (previous.at <= until && now > until) return fresh;
    }
  }
  return previous;
}

/** Only the dashboard can fall back to another scope. An explicit choice always wins. */
export function recoverySelection(plan: Plan, runs: Run[], now: number, selected?: string, complete = true) {
  const books = plan.notebooks.filter(backup);
  const monitored = monitoredBook(plan);
  const requested = books.find((b) => b.id === selected);
  let book = requested ?? monitored;
  if (complete && !selected && monitored && !objectives(forBook(plan, monitored), runs, now).latest) {
    // A generator upgrade changes the signature, not the files or destination being protected.
    const key = (b: Deployment) => definitionKey(forBook(plan, b));
    const current = new Map(books.map((b) => [key(b), b]));
    const latest = metrics(
      runs.filter((r) => r.status === 'verified' && !r.book.restore && current.has(key(r.book))),
      now
    ).latest;
    if (latest) book = current.get(key(latest.book));
  }
  return { books, book, monitored, fallback: !requested && book !== monitored, plan: forBook(plan, book) };
}
