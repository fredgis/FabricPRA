import { notebookRevision, receiptHash, receiptStatus } from '../model';
import type { Deployment, Plan, Receipt } from '../types';
import { id, type FabricClient } from './FabricClient';

export interface Job {
  id: string;
  itemId: string;
  status: string;
  invokeType?: string;
  startTimeUtc: string;
  endTimeUtc?: string;
  exitValue?: string;
  properties?: { exitValue?: string };
  failureReason?: { errorCode?: string };
}

export const timestamp = (s: string) => new Date(/Z$|[+-]\d\d:\d\d$/i.test(s) ? s : s + 'Z').toISOString();

/** The editor and the headless alert monitor must accept exactly the same evidence. */
export async function readReceipt(
  api: FabricClient,
  plan: Plan,
  book: Deployment,
  job: Job,
  signal?: AbortSignal
) {
  if (job.status !== 'Completed' || job.itemId !== book.id) return;
  const base = `workspaces/${id(book.workspaceId)}`;
  const instance = id(job.id);
  const detail =
    job.exitValue || job.properties?.exitValue
      ? job
      : await api
          .get<Job>(`${base}/notebooks/${id(book.id)}/jobs/execute/instances/${instance}?beta=true`, signal)
          .catch(() => api.get<Job>(`${base}/items/${id(book.id)}/jobs/instances/${instance}`, signal));
  if (detail.id !== instance || detail.itemId !== book.id || detail.status !== 'Completed') return;
  const receipt = JSON.parse(detail.exitValue ?? detail.properties?.exitValue ?? 'null') as Receipt | null;
  if (!receipt) return;
  const recorded = notebookRevision(plan, book.id, receipt.signature);
  if (!recorded) return;
  const status = receiptStatus(receipt, recorded, plan.itemId);
  if (status === 'unverified') return;
  const { hash, ...body } = receipt;
  if ((await receiptHash(body)) !== hash) return;
  return { book: recorded, status, receipt };
}
