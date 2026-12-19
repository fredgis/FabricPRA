import type { Deployment, Inventory, NativeSchedule, Plan, Rule } from './types';
import { uuid, validatePlan } from './model';
import {
  checkOverlap,
  confirmed,
  patchSchedule,
  removeSchedule,
  stageSchedule,
  type SchedulePort,
} from './scheduleStage';

export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function blankRule(): Rule {
  return {
    id: crypto.randomUUID(),
    name: '',
    cadence: 'Daily',
    time: '09:00',
    enabled: true,
    days: ['Monday'],
    minutes: 60,
  };
}

export function nextTimes(rule: Rule, now = Date.now(), n = 3): Date[] {
  if (!['Daily', 'Weekly', 'Cron'].includes(rule.cadence)) throw new Error('Unsupported recurrence.');
  if (rule.cadence !== 'Cron' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(rule.time))
    throw new Error('Enter a time in HH:mm format.');
  if (rule.cadence === 'Weekly' && (!rule.days.length || rule.days.some((day) => !weekdays.includes(day))))
    throw new Error('Select one or more weekdays.');
  if (
    rule.cadence === 'Cron' &&
    (!Number.isInteger(rule.minutes) || rule.minutes < 1 || rule.minutes > 5270400)
  )
    throw new Error('Choose an interval in minutes.');
  const lower = rule.start ? Math.max(now + 1, Date.parse(rule.start + 'Z')) : now + 1;
  const end = rule.end ? Date.parse(rule.end + 'Z') : Infinity;
  if (!Number.isFinite(lower) || Number.isNaN(end) || lower > end) return [];
  const result: Date[] = [];
  if (rule.cadence === 'Cron') {
    const step = rule.minutes * 60000;
    const anchor = rule.start ? Date.parse(rule.start + 'Z') : Math.floor(now / 60000) * 60000;
    for (let i = 0; i < n; i++) {
      const ms = anchor + (Math.ceil((lower - anchor) / step) + i) * step;
      if (ms <= end) result.push(new Date(ms));
    }
  } else {
    const day = new Date(lower);
    const [h, m] = rule.time.split(':').map(Number);
    day.setUTCHours(h, m, 0, 0);
    for (let i = 0; i <= n * 7 + 1 && result.length < n && day.valueOf() <= end; i++) {
      if (
        day.valueOf() >= lower &&
        (rule.cadence === 'Daily' || rule.days.includes(weekdays[day.getUTCDay()]))
      )
        result.push(new Date(day));
      day.setUTCDate(day.getUTCDate() + 1);
    }
  }
  return result;
}

export function asNative(rule: Rule, now = Date.now()): Omit<NativeSchedule, 'id'> {
  if (!rule.name.trim() || rule.name.length > 100)
    throw new Error('Enter a schedule name (1 to 100 characters).');
  // Fabric may immediately run a schedule whose start is in the past.
  const first = nextTimes(rule, now, 3).find((t) => t.valueOf() >= now + 30000);
  if (!first) throw new Error('The schedule has expired.');
  const end = new Date(first);
  end.setUTCFullYear(first.getUTCFullYear() + 1);
  return {
    enabled: rule.enabled,
    configuration: {
      type: rule.cadence,
      localTimeZoneId: 'UTC',
      startDateTime: first.toISOString().slice(0, 19),
      endDateTime: rule.end ?? end.toISOString().slice(0, 19),
      ...(rule.cadence === 'Cron' ? { interval: rule.minutes } : { times: [rule.time] }),
      ...(rule.cadence === 'Weekly' ? { weekdays: rule.days } : {}),
    },
  };
}

export function fromNative(remote: NativeSchedule, notebookId: string): Rule | undefined {
  const c = remote.configuration;
  if (
    !c ||
    !uuid.test(remote.id) ||
    typeof remote.enabled !== 'boolean' ||
    c.localTimeZoneId !== 'UTC' ||
    !['Daily', 'Weekly', 'Cron'].includes(c.type) ||
    ![c.startDateTime, c.endDateTime].every(
      (s) =>
        typeof s === 'string' &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.0+)?Z?$/.test(s) &&
        Number.isFinite(Date.parse(s.replace(/Z$/, '') + 'Z'))
    ) ||
    (c.type === 'Cron' ? !c.interval : !Array.isArray(c.times) || c.times.length !== 1) ||
    (c.type === 'Weekly' && !Array.isArray(c.weekdays))
  )
    return;
  const rule: Rule = {
    id: remote.id,
    name: `Fabric · ${remote.id?.slice(0, 8) ?? 'Unknown ID'}`,
    enabled: remote.enabled,
    cadence: c.type as Rule['cadence'],
    time: c.type === 'Cron' ? '00:00' : c.times![0],
    days: c.type === 'Weekly' ? c.weekdays! : [],
    minutes: c.interval ?? 60,
    notebookId,
    remoteId: remote.id,
    start: c.startDateTime.slice(0, 19),
    end: c.endDateTime.slice(0, 19),
  };
  try {
    nextTimes(rule, Date.now(), 1);
    return rule;
  } catch {
    // Unsupported native forms stay read-only; never substitute a default recurrence.
    return;
  }
}

function nativeStatus(rule: Rule, now: number) {
  if (!rule.enabled) return 'paused';
  return nextTimes(rule, now, 1).length ? 'active' : 'expired';
}

/** Native triggers outside this plan are visible but have no editable local rule. */
export function readOnlySchedules(list: (NativeSchedule & { notebookId: string })[], now = Date.now()) {
  return list.map((remote) => {
    const rule = fromNative(remote, remote.notebookId);
    return rule
      ? ({ rule, status: nativeStatus(rule, now), external: true } as const)
      : ({
          rule: {
            id: remote.id,
            name: `Fabric · ${remote.id.slice(0, 8)}`,
            notebookId: remote.notebookId,
            remoteId: remote.id,
          },
          status: 'unsupported',
          external: true,
        } as const);
  });
}

/** Background history reads can retain old schedules. Never trust them after the item becomes inaccessible. */
export function observedSchedules(inventory: Inventory, bookId: string) {
  const state = inventory.notebookStates?.[bookId];
  return state && state !== 'available' ? undefined : inventory.schedules[bookId];
}

export function reconcile(plan: Plan, inventory: Inventory, now = Date.now()) {
  const rows = plan.rules.map((rule) => {
    if (!rule.notebookId) return { rule, status: 'draft' as const };
    const list = observedSchedules(inventory, rule.notebookId);
    const remote = list?.find((s) => s.id === rule.remoteId);
    const actual = remote && fromNative(remote, rule.notebookId);
    if (!actual)
      return {
        rule,
        status: (!list ? 'unknown' : !remote ? 'missing' : 'unsupported') as
          | 'unknown'
          | 'missing'
          | 'unsupported',
      };
    const synced = { ...actual, name: rule.name, id: rule.id };
    return { rule: synced, status: nativeStatus(actual, now) } as const;
  });
  const linked = new Set(plan.rules.map((r) => `${r.notebookId}/${r.remoteId}`));
  const unlinked = Object.keys(inventory.schedules).flatMap((notebookId) =>
    (observedSchedules(inventory, notebookId) ?? [])
      .filter((s) => !linked.has(`${notebookId}/${s.id}`))
      .map((s) => ({ ...s, notebookId }))
  );
  return { rows, unlinked };
}

export type ScheduleRow =
  | ReturnType<typeof reconcile>['rows'][number]
  | ReturnType<typeof readOnlySchedules>[number];

export function upcoming(rows: ScheduleRow[], now: number, limit = 3) {
  return rows
    .flatMap((row) =>
      row.status === 'active' ? nextTimes(row.rule, now, limit).map((date) => ({ date, rule: row.rule })) : []
    )
    .sort((a, b) => +a.date - +b.date)
    .slice(0, limit);
}

export function previewTimes(rule: Rule, now = Date.now()) {
  const proposed = asNative(rule, now).configuration;
  return nextTimes({ ...rule, start: proposed.startDateTime, end: proposed.endDateTime }, now);
}

export function canSchedule(book: Deployment) {
  return !book.restore && !book.retry;
}

export function canReadBook(inventory: Inventory, id: string) {
  const state = inventory.notebookStates?.[id];
  return (!state || state === 'available') && inventory.available.some((b) => b.id === id);
}

export class ScheduleRepair extends Error {
  constructor(
    message: string,
    readonly saved?: Plan
  ) {
    super(message);
  }
}

const active = new WeakSet<SchedulePort>();
const repair = 'Schedule reconciliation required. Check both notebooks in Fabric before retrying.';
const reload = 'Reload the plan first.';

/** All entry points bind workspace + plan + backup notebook + native RunNotebook schedule, not a local job. */
export async function changeSchedule(port: SchedulePort, plan: Plan, rule: Rule, remove = false) {
  if (active.has(port)) throw new Error('A schedule change is already in progress.');
  active.add(port);
  try {
    validatePlan(plan, port.context);
    if (!port.context.canWrite) throw new Error('This plan is read-only.');
    const current = await port.load();
    validatePlan(current, port.context);
    if (current.revision !== plan.revision) throw new Error(reload);
    return await updateSchedule(port, current, rule, remove);
  } finally {
    active.delete(port);
  }
}

async function updateSchedule(port: SchedulePort, plan: Plan, rule: Rule, remove: boolean) {
  const old = plan.rules.find((s) => s.id === rule.id);
  if (
    !uuid.test(rule.id) ||
    old?.remoteId !== rule.remoteId ||
    (remove && old?.notebookId !== rule.notebookId)
  )
    throw new Error('Schedule no longer matches this plan.');
  const others = plan.rules.filter((s) => s.id !== rule.id);
  if (old?.remoteId && others.some((s) => s.notebookId === old.notebookId && s.remoteId === old.remoteId))
    throw new Error('Schedule no longer matches this plan.');
  const save = (r?: Rule) => port.save({ ...plan, rules: r ? [...others, r] : others });
  if (remove && !old) throw new Error('Schedule no longer exists.');
  if (!rule.notebookId) {
    if (old?.notebookId) throw new Error('Use reassignment to move this schedule.');
    if (remove) return save();
    asNative(rule);
    return save({ ...rule, remoteId: undefined });
  }
  if (port.context.canExecute === false) throw new Error('No permission to modify Fabric triggers.');
  const id = rule.notebookId;
  const backup = (bookId: string) =>
    plan.notebooks.find((b) => b.id === bookId && b.workspaceId === plan.workspaceId && canSchedule(b));
  const target = backup(id);
  const source = old?.notebookId ? backup(old.notebookId) : undefined;
  if (!target || (old?.notebookId && !source)) throw new Error('Choose a linked backup notebook.');
  const same = old?.notebookId === id;
  const [targetList, sourceList, workspace] = await Promise.all([
    port.listSchedules(id),
    !same && source ? port.listSchedules(source.id) : undefined,
    port.listNotebooks?.(),
    port.verifyCode?.(target),
    !same && source ? port.verifyCode?.(source) : undefined,
  ]);
  if (
    workspace &&
    [target, source].some((book) => book && !workspace.some((n) => n.id === book.id && n.managed))
  )
    throw new Error('Choose a linked backup notebook.');
  const previous = (sourceList ?? targetList).find((s) => s.id === old?.remoteId);
  if (old?.notebookId && (!previous || !fromNative(previous, old.notebookId)))
    throw new Error('Linked schedule is unavailable. Check Fabric before making changes.');
  if ((await port.load()).revision !== plan.revision) throw new Error(reload);
  if (remove && previous) {
    await removeSchedule(port, id, previous.id);
    try {
      return await save();
    } catch {
      throw new Error('Deleted in Fabric. Reload the plan and reconcile the remaining link.');
    }
  }
  const desired = asNative(rule);
  let staged: NativeSchedule | undefined;
  let changed = false;
  let saved: Plan;
  try {
    let result: NativeSchedule;
    if (same && previous) {
      if (desired.enabled) checkOverlap(targetList, desired, previous.id);
      changed = true;
      result = await patchSchedule(port, id, previous.id, desired);
    } else {
      staged = await stageSchedule(port, plan, rule, id, desired, targetList);
      if (source && previous) {
        const prior = (await port.listSchedules(source.id)).find((s) => s.id === previous.id);
        if (!prior || !confirmed(prior, previous)) throw new Error('Schedule no longer matches this plan.');
        if (previous.enabled) {
          changed = true;
          await patchSchedule(port, source.id, previous.id, {
            enabled: false,
            configuration: previous.configuration,
          });
        }
      }
      result = confirmed(staged, desired) ? staged : await patchSchedule(port, id, staged.id, desired);
    }
    const link = {
      ...rule,
      remoteId: result.id,
      start: result.configuration.startDateTime.slice(0, 19),
      end: result.configuration.endDateTime.slice(0, 19),
    };
    try {
      saved = await save(link);
    } catch (error) {
      // Never compensate a successful save whose acknowledgement was lost.
      const actual = await port.load().catch(() => undefined);
      if (!actual || actual.itemId !== plan.itemId || actual.workspaceId !== plan.workspaceId)
        throw new ScheduleRepair(repair);
      if (actual.revision === plan.revision) throw error;
      if (
        !actual.rules.some(
          (s) =>
            s.id === link.id &&
            s.notebookId === link.notebookId &&
            s.remoteId === link.remoteId &&
            s.enabled === link.enabled &&
            s.name === link.name &&
            s.cadence === link.cadence &&
            s.time === link.time &&
            s.minutes === link.minutes &&
            s.start === link.start &&
            s.end === link.end &&
            JSON.stringify(s.days) === JSON.stringify(link.days)
        )
      )
        throw new ScheduleRepair(repair);
      saved = actual;
    }
  } catch (error) {
    if (error instanceof ScheduleRepair) throw error;
    try {
      if (staged) await removeSchedule(port, id, staged.id);
      if (changed && previous && old?.notebookId) {
        const current = (await port.listSchedules(old.notebookId)).find((s) => s.id === previous.id);
        if (!current) throw new Error(repair);
        if (!confirmed(current, previous)) {
          if (!confirmed(current, same ? desired : { ...previous, enabled: false })) throw new Error(repair);
          await patchSchedule(port, old.notebookId, previous.id, {
            enabled: previous.enabled,
            configuration: previous.configuration,
          });
        }
      }
    } catch {
      throw new ScheduleRepair(repair);
    }
    throw error;
  }
  if (!same && previous && old?.notebookId) {
    try {
      const prior = (await port.listSchedules(old.notebookId)).find((s) => s.id === previous.id);
      if (prior) {
        if (!confirmed(prior, { ...previous, enabled: false })) throw new Error(repair);
        await removeSchedule(port, old.notebookId, previous.id);
      }
    } catch {
      throw new ScheduleRepair('The new schedule is saved. Review the old trigger in Fabric.', saved);
    }
  }
  return saved;
}
