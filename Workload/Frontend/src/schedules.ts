import type { Gateway, Inventory, NativeSchedule, Plan, Rule } from './types';
import { uuid } from './model';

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
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) throw new Error('Enter a time in HH:mm format.');
  if (rule.cadence === 'Weekly' && (!rule.days.length || rule.days.some((day) => !weekdays.includes(day))))
    throw new Error('Select one or more weekdays.');
  if (
    rule.cadence === 'Cron' &&
    (!Number.isInteger(rule.minutes) || rule.minutes < 1 || rule.minutes > 5270400)
  )
    throw new Error('Choose an interval in minutes.');
  if (!['Daily', 'Weekly', 'Cron'].includes(rule.cadence)) throw new Error('Unsupported recurrence.');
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
    c.localTimeZoneId !== 'UTC' ||
    !['Daily', 'Weekly', 'Cron'].includes(c.type) ||
    (c.type !== 'Cron' && c.times?.length !== 1)
  )
    return;
  return {
    id: remote.id,
    name: `Fabric ${c.type}`,
    enabled: remote.enabled,
    cadence: c.type as Rule['cadence'],
    time: c.times?.[0] ?? '00:00',
    days: c.weekdays ?? [],
    minutes: c.interval ?? 60,
    notebookId,
    remoteId: remote.id,
    start: c.startDateTime?.replace(/Z$/, ''),
    end: c.endDateTime?.replace(/Z$/, ''),
  };
}

export function reconcile(plan: Plan, inventory: Inventory) {
  const rows = plan.rules.map((rule) => {
    if (!rule.notebookId) return { rule, status: 'draft' as const };
    const list = inventory.schedules[rule.notebookId];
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
    const status = !actual.enabled
      ? 'paused'
      : actual.end && Date.parse(actual.end + 'Z') <= Date.now()
        ? 'expired'
        : 'active';
    return { rule: synced, status } as const;
  });
  const linked = new Set(plan.rules.map((r) => r.remoteId));
  const unlinked = Object.values(inventory.schedules)
    .flatMap((list) => list ?? [])
    .filter((s) => !linked.has(s.id));
  return { rows, unlinked };
}

export function previewTimes(rule: Rule, now = Date.now()) {
  const proposed = asNative(rule, now).configuration;
  return nextTimes({ ...rule, start: proposed.startDateTime, end: proposed.endDateTime }, now);
}

const sameSet = (a?: string[], b?: string[]) =>
  JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());
function confirmed(found: NativeSchedule, data: Omit<NativeSchedule, 'id'>) {
  const a = found.configuration,
    b = data.configuration;
  return (
    found.enabled === data.enabled &&
    a.type === b.type &&
    a.localTimeZoneId === b.localTimeZoneId &&
    a.startDateTime.slice(0, 19) === b.startDateTime.slice(0, 19) &&
    a.endDateTime.slice(0, 19) === b.endDateTime.slice(0, 19) &&
    sameSet(a.times, b.times) &&
    sameSet(a.weekdays, b.weekdays) &&
    (b.type !== 'Cron' || a.interval === b.interval)
  );
}

type Port = Pick<Gateway, 'putSchedule' | 'deleteSchedule' | 'listSchedules' | 'save'>;
async function write(port: Port, id: string, data: Omit<NativeSchedule, 'id'>, remote?: string) {
  const result = await port.putSchedule(id, data, remote);
  const found = (await port.listSchedules(id)).find((s) => s.id === result);
  if (!found || !confirmed(found, data))
    throw new Error('Fabric did not confirm this change. Refresh before retrying.');
  return found;
}

/** A draft does not touch the scheduler. A reassignment stages a paused target before pausing the old trigger. */
export async function changeSchedule(port: Port, plan: Plan, rule: Rule, remove = false) {
  const old = plan.rules.find((s) => s.id === rule.id);
  if (
    !uuid.test(rule.id) ||
    (rule.notebookId && !plan.notebooks.some((b) => !b.restore && b.id === rule.notebookId))
  )
    throw new Error('Choose a linked backup notebook.');
  const others = plan.rules.filter((s) => s.id !== rule.id);
  const save = (r?: Rule) => port.save({ ...plan, rules: r ? [...others, r] : others });
  if (remove) {
    if (!old) throw new Error('Schedule no longer exists.');
    if (old.notebookId && old.remoteId) {
      await port.deleteSchedule(old.notebookId, old.remoteId);
      if ((await port.listSchedules(old.notebookId)).some((s) => s.id === old.remoteId))
        throw new Error('Deletion not confirmed. Check Fabric before retrying.');
      try {
        return await save();
      } catch {
        throw new Error('Deleted in Fabric. Reload the plan and reconcile the remaining link.');
      }
    }
    return save();
  }
  const desired = asNative(rule);
  if (!rule.notebookId) {
    if (old?.notebookId) throw new Error('Use reassignment to move this schedule.');
    return save({ ...rule, remoteId: undefined });
  }
  const id = rule.notebookId;
  let previous: NativeSchedule | undefined;
  if (old?.remoteId && old.notebookId) {
    previous = (await port.listSchedules(old.notebookId)).find((s) => s.id === old.remoteId);
    if (!previous) throw new Error('Linked schedule is unavailable. Check Fabric before making changes.');
  }
  const same = old?.notebookId === id;
  const move = previous && !same;
  let created: string | undefined;
  let committed = false;
  let changedOld = false;
  try {
    let result: NativeSchedule;
    if (same && previous) {
      changedOld = true;
      result = await write(port, id, desired, previous.id);
    } else {
      created = await port.putSchedule(id, { ...desired, enabled: false });
      const staged = (await port.listSchedules(id)).find((s) => s.id === created && !s.enabled);
      if (!staged || !confirmed(staged, { ...desired, enabled: false }))
        throw new Error('Fabric did not confirm the paused schedule.');
      if (move && old?.notebookId && previous?.enabled) {
        changedOld = true;
        await write(
          port,
          old.notebookId,
          { enabled: false, configuration: previous.configuration },
          previous.id
        );
      }
      result = desired.enabled ? await write(port, id, desired, created) : staged;
    }
    const saved = await save({
      ...rule,
      remoteId: result.id,
      start: result.configuration.startDateTime.slice(0, 19),
      end: result.configuration.endDateTime.slice(0, 19),
    });
    committed = true;
    if (move && old?.notebookId && previous) await port.deleteSchedule(old.notebookId, previous.id);
    return saved;
  } catch (error) {
    if (committed)
      throw new Error('The new schedule is saved. Refresh and remove the old paused schedule in Fabric.');
    try {
      if (created) await port.deleteSchedule(id, created);
      if (changedOld && previous && old?.notebookId)
        await write(
          port,
          old.notebookId,
          { enabled: previous.enabled, configuration: previous.configuration },
          previous.id
        );
    } catch {
      throw new Error('Schedule reconciliation required. Check both notebooks in Fabric before retrying.');
    }
    throw error;
  }
}
