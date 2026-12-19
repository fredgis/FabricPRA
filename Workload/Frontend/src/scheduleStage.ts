import { uuid } from './model';
import type { Gateway, NativeSchedule, Plan, Rule } from './types';

export type SchedulePort = Pick<
  Gateway,
  | 'context'
  | 'load'
  | 'save'
  | 'listSchedules'
  | 'putSchedule'
  | 'deleteSchedule'
  | 'verifyCode'
  | 'listNotebooks'
>;
type NativeBody = Omit<NativeSchedule, 'id'>;

const sameSet = (a?: string[], b?: string[]) =>
  JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());
const instant = (value: string) => Date.parse(value?.replace(/Z$/, '') + 'Z');

function sameCadence(a: NativeBody['configuration'], b: NativeBody['configuration']) {
  return (
    a?.type === b.type &&
    a.localTimeZoneId === b.localTimeZoneId &&
    sameSet(a.times, b.times) &&
    sameSet(a.weekdays, b.weekdays) &&
    (b.type !== 'Cron' ||
      (a.interval === b.interval &&
        (instant(a.startDateTime) - instant(b.startDateTime)) % (b.interval! * 60000) === 0))
  );
}

export function confirmed(found: NativeBody, data: NativeBody) {
  const a = found.configuration,
    b = data.configuration;
  return (
    found.enabled === data.enabled &&
    sameCadence(a, b) &&
    instant(a.startDateTime) === instant(b.startDateTime) &&
    instant(a.endDateTime) === instant(b.endDateTime)
  );
}

export function checkOverlap(list: NativeSchedule[], desired: NativeBody, except?: string) {
  const target = desired.configuration;
  if (
    list.some(
      ({ configuration: c, id }) =>
        id !== except &&
        sameCadence(c, target) &&
        instant(c.startDateTime) <= instant(target.endDateTime) &&
        instant(c.endDateTime) >= instant(target.startDateTime)
    )
  )
    throw new Error('A matching Fabric schedule already exists. Review it before continuing.');
}

type Stage = {
  key: string;
  before: Set<string>;
  body: NativeBody;
  remoteId?: string;
};

// Fabric has no client-supplied schedule ID. A lost POST must be reconciled by a
// read, never by reposting or by taking over a pre-existing paused trigger.
const uncertain = new WeakMap<SchedulePort, Stage>();
const unresolved =
  'Schedule creation is unconfirmed. Retry the same change. If still unresolved, review the target in Fabric.';

function identify(stage: Stage, list: NativeSchedule[]) {
  const added = list.filter((s) => !stage.before.has(s.id));
  const candidate = stage.remoteId
    ? added.find((s) => s.id === stage.remoteId)
    : added.length === 1 && list.length === stage.before.size + 1
      ? added[0]
      : undefined;
  return candidate && uuid.test(candidate.id) && confirmed(candidate, stage.body) ? candidate : undefined;
}

/** Resolve a uniquely attributable paused RunNotebook creation before allowing another POST. */
export async function stageSchedule(
  port: SchedulePort,
  plan: Plan,
  rule: Rule,
  book: string,
  desired: NativeBody,
  before: NativeSchedule[]
) {
  const source = plan.rules.find((r) => r.id === rule.id);
  // A new editor for an unsaved rule generates another local ID. Only persisted IDs identify a source.
  const key = JSON.stringify([
    plan.workspaceId,
    plan.itemId,
    book,
    source?.id,
    source?.notebookId,
    source?.remoteId,
    rule.cadence,
    rule.cadence === 'Cron' ? rule.minutes : rule.time,
    rule.cadence === 'Weekly' ? [...rule.days].sort() : null,
    rule.start,
    rule.end,
  ]);
  const prior = uncertain.get(port);
  const linked = (id: string) => plan.rules.some((r) => r.notebookId === book && r.remoteId === id);
  if (prior) {
    const staged = prior.key === key && identify(prior, before);
    if (!staged || linked(staged.id)) throw new Error(unresolved);
    checkOverlap(before, desired, staged.id);
    uncertain.delete(port);
    return staged;
  }
  checkOverlap(before, desired);
  const stage: Stage = {
    key,
    before: new Set(before.map((s) => s.id)),
    body: { ...desired, enabled: false },
  };
  uncertain.set(port, stage);
  try {
    stage.remoteId = await port.putSchedule(book, stage.body);
  } catch (error) {
    // An explicit refusal (including HTTP 429) must never claim a concurrent writer's new trigger.
    const status = Number((error as { status?: number })?.status);
    if (status >= 400 && status < 500 && status !== 408) {
      uncertain.delete(port);
      throw error;
    }
  }
  const after = await port.listSchedules(book).catch(() => undefined);
  const staged = after && identify(stage, after);
  if (!staged || linked(staged.id)) throw new Error(unresolved);
  uncertain.delete(port);
  return staged;
}

/** A timed-out response is not evidence that the write failed. Check the exact Fabric ID. */
export async function patchSchedule(port: SchedulePort, book: string, id: string, data: NativeBody) {
  let failure: unknown;
  let returned: string | undefined;
  try {
    returned = await port.putSchedule(book, data, id);
  } catch (error) {
    failure = error;
  }
  if (returned !== undefined && returned !== id) throw new Error('Unexpected Fabric schedule ID.');
  const found = (await port.listSchedules(book)).find((s) => s.id === id);
  if (!found || !confirmed(found, data))
    throw failure ?? new Error('Fabric did not confirm this change. Refresh before retrying.');
  return found;
}

/** Never restore the previous active trigger until the new one is confirmed absent. */
export async function removeSchedule(port: SchedulePort, book: string, id: string) {
  let failure: unknown;
  try {
    await port.deleteSchedule(book, id);
  } catch (error) {
    failure = error;
  }
  if ((await port.listSchedules(book)).some((s) => s.id === id))
    throw failure ?? new Error('Deletion not confirmed. Check Fabric before retrying.');
}
