import 'dotenv/config';
import { DefaultAzureCredential } from '@azure/identity';
import { FabricClient, id, pooled } from '../../Frontend/src/clients/FabricClient';
import { readReceipt, timestamp, type Job } from '../../Frontend/src/clients/JobReceipt';
import { itemName, validatePlan, workloadName } from '../../Frontend/src/model';
import { evaluate } from '../../Frontend/src/policy';
import { monitoredPlan } from '../../Frontend/src/recoveryScope';
import { advanceInbox, claimDelivery, metrics } from '../../Frontend/src/alertInbox';
import type { Plan, Run } from '../../Frontend/src/types';

function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing ${key}`);
  return value;
}

async function main() {
  const workspaceId = id(required('PRA_ALERT_WORKSPACE'));
  const itemId = id(required('PRA_ALERT_PLAN'));
  const owner = id(required('PRA_ALERT_OWNER')).toLowerCase();
  const destination = required('PRA_ALERT_DESTINATION');
  const credential = new DefaultAzureCredential();
  const getToken = async (resource: string) => (await credential.getToken(`${resource}/.default`)).token;
  const api = new FabricClient({
    auth: {
      acquireFrontendAccessToken: async ({ scopes }) => ({
        token: await getToken(
          scopes[0].startsWith('https://storage.azure.com/')
            ? 'https://storage.azure.com'
            : 'https://api.fabric.microsoft.com'
        ),
      }),
    },
  });
  const path = `workspaces/${workspaceId}/items/${itemId}`;
  const item = await api.get<{ id: string; workspaceId: string; type: string }>(path);
  if (item.id !== itemId || item.workspaceId !== workspaceId || item.type !== `${workloadName}.${itemName}`)
    throw new Error('Unexpected plan item.');
  const load = async () => {
    const data = await api.operation<{ definition: { parts: { path: string; payload: string }[] } }>(
      await api.request(`${path}/getDefinition`, 'POST')
    );
    const parts = data.definition.parts.filter((p) => p.path === 'fabricpra.json');
    if (parts.length !== 1) throw new Error('Expected one saved plan definition.');
    const plan: Plan = JSON.parse(Buffer.from(parts[0].payload, 'base64').toString('utf8'));
    validatePlan(plan, { itemId, workspace: { id: workspaceId, name: '' }, canWrite: false });
    const monitored = monitoredPlan(plan);
    const d = monitored.destination;
    if (
      !plan.sharedAlerts ||
      plan.objectiveOwner !== owner ||
      [d.account, d.container, d.prefix].filter(Boolean).join('/') !== destination
    )
      throw new Error('Shared inbox, owner or approved storage location changed.');
    return monitored;
  };
  const plan = await load();
  const books = await pooled(plan.notebooks, async (book) => {
    const jobs = await api.pages<Job>(
      `workspaces/${id(book.workspaceId)}/items/${id(book.id)}/jobs/instances`
    );
    return jobs.filter((j) => j.itemId === book.id && j.status === 'Completed').map((job) => ({ job, book }));
  });
  const result = await pooled(books.flat(), async ({ job, book }): Promise<Run | undefined> => {
    const evidence = await readReceipt(api, plan, book, job);
    if (!evidence) return;
    return {
      ...evidence,
      id: job.id,
      started: timestamp(job.startTimeUtc),
      ended: job.endTimeUtc ? timestamp(job.endTimeUtc) : undefined,
    };
  });
  if ((await load()).revision !== plan.revision) throw new Error('Plan changed while reading evidence.');
  const now = Date.now();
  const assessment = evaluate(
    plan,
    result.filter((r): r is Run => !!r),
    now
  );
  const store = await api.alertInbox(plan);
  const state = await advanceInbox(store, { rpo: assessment.rpo.state, rto: assessment.rto.state }, now);
  console.log(`FabricPRA inbox: RPO ${assessment.rpo.state}, RTO ${assessment.rto.state}`);
  if (process.env.PRA_ALERT_MAIL !== 'enabled') return;
  const sender = id(required('PRA_ALERT_SENDER'));
  const address = required('PRA_ALERT_RECIPIENT');
  const link = new URL(required('PRA_ALERT_URL'));
  if (
    !/^\S+@[^\s@]+$/.test(address) ||
    !['https://app.fabric.microsoft.com', 'https://app.powerbi.com'].includes(link.origin) ||
    link.username ||
    link.password ||
    !link.href.includes(itemId)
  )
    throw new Error('Invalid operator mailbox or Fabric plan link.');
  for (const metric of metrics) {
    const alert = state.alerts[metric];
    if (!alert || alert.mail || alert.acknowledgedAt) continue;
    const token = await getToken('https://graph.microsoft.com');
    if (!(await claimDelivery(store, metric, alert, 'mail'))) continue;
    const subject = `FabricPRA: ${metric.toUpperCase()} ${alert.resolvedAt ? 'back within target' : 'outside target'}`;
    const response = await fetch(`https://graph.microsoft.com/v1.0/users/${sender}/sendMail`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          subject,
          body: {
            contentType: 'Text',
            content: `${subject}\n${new Date(alert.resolvedAt ?? alert.openedAt).toISOString()}\nOpen the plan in Fabric: ${link.href}`,
          },
          toRecipients: [{ emailAddress: { address } }],
        },
      }),
    });
    if (response.status !== 202)
      throw new Error(`Mail delivery unconfirmed (${response.status}). Review the sender before retrying.`);
  }
}
void main().catch((error) => {
  console.error(
    'Alert check failed:',
    error instanceof Error ? error.message.split('\n')[0] : 'Unknown error'
  );
  process.exitCode = 1;
});
