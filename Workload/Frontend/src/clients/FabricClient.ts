import type { WorkloadClientAPI } from '@ms-fabric/workload-client';
import { uuid } from '../model';

const root = 'https://api.fabric.microsoft.com/v1/';
export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export async function pooled<T, U>(list: T[], work: (entry: T) => Promise<U>, limit = 4) {
  let i = 0;
  const result: U[] = [];
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (i < list.length) {
        const j = i++;
        result[j] = await work(list[j]);
      }
    })
  );
  return result;
}

export function id(value: string) {
  if (!uuid.test(value)) throw new Error('Invalid Fabric item identifier.');
  return value;
}

export const retryDelay = (response: Response) =>
  Math.max(1, Number(response.headers.get('Retry-After')) || 2);

/** Accept only links from Fabric itself, and never forward a credential on redirects. */
export function jobId(response: Response, workspaceId: string, notebookId: string) {
  const location = response.headers.get('Location');
  if (!location) return;
  const url = new URL(location, root);
  const prefix = `/v1/workspaces/${workspaceId}/items/${notebookId}/jobs/`;
  if (url.origin !== new URL(root).origin || !url.pathname.startsWith(prefix)) return;
  const path = url.pathname.slice(prefix.length).replace(/^RunNotebook\//i, '');
  const parts = path.split('/');
  return parts.length === 2 && parts[0] === 'instances' && uuid.test(parts[1]) ? parts[1] : undefined;
}

export class FabricClient {
  private readonly active = new Map<string, Promise<string>>();
  constructor(private readonly client: WorkloadClientAPI) {}

  private token(storage: boolean) {
    const scopes = storage
      ? ['https://storage.azure.com/user_impersonation']
      : ['Workspace.Read.All', 'Item.ReadWrite.All', 'Item.Execute.All'].map(
          (s) => 'https://api.fabric.microsoft.com/' + s
        );
    const key = scopes.join(' ');
    const pending = this.active.get(key);
    if (pending) return pending;
    const request = this.client.auth
      .acquireFrontendAccessToken({ scopes })
      .then((r) => {
        if (!r.token) throw new Error('Fabric sign-in required.');
        return r.token;
      })
      .finally(() => this.active.delete(key));
    this.active.set(key, request);
    return request;
  }

  async request(path: string, method = 'GET', body?: unknown): Promise<Response> {
    const url = new URL(path, root);
    const storage =
      url.hostname === 'onelake.dfs.fabric.microsoft.com' ||
      /^[a-z0-9]{3,24}\.dfs\.core\.windows\.net$/.test(url.hostname);
    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      (!storage && !url.href.startsWith(root))
    )
      throw new Error('Unexpected API origin.');
    for (let i = 0; ; i++) {
      const token = await this.token(storage);
      const res = await fetch(url, {
        method,
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(45000),
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(storage ? { 'x-ms-version': '2023-11-03' } : { 'x-ms-fabric-skill': 'search-consumption-cli' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.ok) return res;
      const transient = res.status === 429 || res.status >= 500;
      if (transient && ['GET', 'HEAD'].includes(method) && i < 2 && retryDelay(res) <= 30) {
        await wait(1000 * Math.max(retryDelay(res), 2 ** i));
        continue;
      }
      const detail =
        res.status === 403 || res.status === 401
          ? 'Check consent and your permissions.'
          : res.status === 429
            ? `Wait ${retryDelay(res)}s before retrying.`
            : res.status === 404
              ? 'The requested resource was not found.'
              : 'Refresh before retrying.';
      throw new RequestError(
        res.status,
        `${storage ? 'Storage' : 'Fabric'} returned ${res.status}. ${detail}`
      );
    }
  }

  async get<T>(path: string): Promise<T> {
    return (await this.request(path)).json();
  }

  async pages<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    const url = new URL(path, root);
    const seen = new Set<string>();
    for (;;) {
      const page = await this.get<{ value: T[]; continuationToken?: string }>(url.href);
      if (!Array.isArray(page.value)) throw new Error('Fabric returned an incomplete listing.');
      all.push(...page.value);
      if (!page.continuationToken) return all;
      if (seen.has(page.continuationToken)) throw new Error('Fabric returned a repeated continuation.');
      seen.add(page.continuationToken);
      url.searchParams.set('continuationToken', page.continuationToken);
    }
  }

  async createItem(workspace: string, body: unknown): Promise<{ id: string; displayName: string }> {
    const response = await this.request(`workspaces/${id(workspace)}/items`, 'POST', body);
    return this.operation(response);
  }

  async operation<T>(response: Response): Promise<T> {
    if (response.status === 201 || response.status === 200) return response.json();
    const op =
      response.headers.get('x-ms-operation-id') ?? response.headers.get('location')?.split('/').pop();
    if (response.status !== 202 || !op || !uuid.test(op))
      throw new Error('Fabric has not confirmed the notebook ID. Refresh before retrying.');
    let delay = retryDelay(response);
    const expires = Date.now() + 150000;
    while (Date.now() + delay * 1000 < expires) {
      await wait(delay * 1000);
      const status = await this.request(`operations/${op}`);
      const data = (await status.json()) as { status?: string };
      if (data.status === 'Succeeded') return this.get(`operations/${op}/result`);
      if (data.status === 'Failed' || data.status === 'Cancelled')
        throw new Error('Fabric could not complete the notebook request.');
      delay = retryDelay(status);
    }
    throw new Error('Notebook operation is still pending. Refresh before retrying.');
  }
}
