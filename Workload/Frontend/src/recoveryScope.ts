import { definitionKey, metrics } from './model';
import type { Deployment, Plan, Run } from './types';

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

/** Only the dashboard can fall back to another scope. An explicit choice always wins. */
export function recoverySelection(plan: Plan, runs: Run[], now: number, selected?: string, complete = true) {
  const books = plan.notebooks.filter(backup);
  const monitored = monitoredBook(plan);
  const requested = books.find((b) => b.id === selected);
  let book = requested ?? monitored;
  if (complete && !selected && monitored && !runs.some((r) => r.book.id === monitored.id)) {
    const current = new Map(books.map((b) => [b.id, b.signature]));
    const latest = metrics(
      runs.filter((r) => current.get(r.book.id) === r.book.signature),
      now
    ).latest;
    if (latest) book = books.find((b) => b.id === latest.book.id);
  }
  return { books, book, monitored, fallback: !requested && book !== monitored, plan: forBook(plan, book) };
}
