import { definitionKey, digest, uuid, validateDestination } from './model';
import { transition, type Incident, type TargetState } from './policy';
import type { Plan } from './types';

export const metrics = ['rpo', 'rto'] as const;
export type Metric = (typeof metrics)[number];
type Channel = 'mail' | 'fabric';
type Entry = Incident & Partial<Record<Channel, boolean>>;
export type Alerts = Partial<Record<Metric, Entry>>;
export interface Inbox {
  asOf: number;
  alerts: Alerts;
}
export interface Store {
  read(): Promise<{ inbox?: Inbox; etag?: string }>;
  save(next: Inbox, etag?: string): Promise<boolean>;
}

export async function alertStore(plan: Plan, token: () => Promise<string>): Promise<Store> {
  const d = plan.destination;
  validateDestination(d);
  if (
    !plan.sharedAlerts ||
    !plan.objectiveOwner ||
    !uuid.test(plan.objectiveOwner) ||
    !uuid.test(plan.itemId)
  )
    throw new Error('Assign an owner and enable shared alerts first.');
  const scope = await digest(`${plan.objectiveOwner}:${definitionKey(plan)}`);
  const path = [d.prefix, 'fabricpra', plan.itemId, 'alerts', `${scope}.json`]
    .filter(Boolean)
    .join('/')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const endpoint = `https://${d.account}.blob.core.windows.net/${d.container}/${path}`;
  const request = async (method: string, headers: Record<string, string>, body?: string) =>
    fetch(endpoint, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, 'x-ms-version': '2023-11-03', ...headers },
      body,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });
  return {
    async read() {
      const response = await request('GET', {});
      if (response.status === 404) return {};
      const etag = response.headers.get('ETag');
      if (!response.ok || !etag) throw new Error('Shared alerts unavailable. Check storage access and CORS.');
      const data = await response.json();
      if (
        data?.scope !== scope ||
        !Number.isSafeInteger(data.asOf) ||
        !data.alerts ||
        typeof data.alerts !== 'object' ||
        metrics.some((m) => data.alerts[m] && !Number.isSafeInteger(data.alerts[m].openedAt))
      )
        throw new Error('The shared alert record is invalid.');
      return { inbox: { asOf: data.asOf, alerts: data.alerts }, etag };
    },
    async save(next, etag) {
      const response = await request(
        'PUT',
        {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': 'application/json',
          ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }),
        },
        JSON.stringify({ ...next, scope })
      );
      if (response.status === 409 || response.status === 412) return false;
      if (!response.ok) throw new Error('Could not save shared alerts. Check Blob write access.');
      return true;
    },
  };
}

async function update(store: Store, change: (current: Inbox) => Inbox) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { inbox = { asOf: 0, alerts: {} }, etag } = await store.read();
    const next = change(inbox);
    if (next === inbox || (await store.save(next, etag))) return next;
  }
  throw new Error('The incident changed. Refresh and try again.');
}

export function advanceInbox(store: Store, states: Record<Metric, TargetState>, now: number) {
  return update(store, (current) => {
    if (now <= current.asOf) return current;
    const alerts: Alerts = {};
    for (const metric of metrics) {
      const { incident } = transition(current.alerts[metric], states[metric], now);
      if (incident) alerts[metric] = incident;
    }
    return { asOf: now, alerts };
  });
}

function same(a: Incident | undefined, b: Incident) {
  return a?.openedAt === b.openedAt && a.resolvedAt === b.resolvedAt;
}

export function acknowledge(store: Store, metric: Metric, expected: Incident, at: number) {
  return update(store, (current) => {
    const entry = current.alerts[metric];
    if (!entry || !same(entry, expected))
      throw new Error('This incident changed. Refresh before acknowledging.');
    if (entry.acknowledgedAt) return current;
    return { ...current, alerts: { ...current.alerts, [metric]: { ...entry, acknowledgedAt: at } } };
  });
}

/** Claim before delivery: never send a duplicate if the sender loses the acknowledgement. */
export async function claimDelivery(store: Store, metric: Metric, expected: Incident, channel: Channel) {
  let claimed = false;
  await update(store, (current) => {
    claimed = false;
    const entry = current.alerts[metric];
    if (!entry || !same(entry, expected) || entry[channel] || entry.acknowledgedAt) return current;
    claimed = true;
    return { ...current, alerts: { ...current.alerts, [metric]: { ...entry, [channel]: true } } };
  });
  return claimed;
}
