import { alertStore } from '../alertInbox';
import { digest, uuid, validateDestination } from '../model';
import type { Destination, Plan } from '../types';
import type { OperationFailure } from '../../../contracts';
import { testFileUrl } from './TransferJournal';

const root = 'https://api.fabric.microsoft.com/v1/';
export const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', cancel, { once: true });
  });

export class RequestError extends Error implements OperationFailure {
  get error() {
    return this.message;
  }
  constructor(
    readonly status: number,
    message: string,
    readonly reference: string = crypto.randomUUID(),
    readonly code = `http_${status}`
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
  actor?: string;
  constructor(
    private readonly client: {
      auth: {
        acquireFrontendAccessToken(input: {
          scopes: string[];
        }): Promise<{ token: string; localAccountId?: string }>;
      };
    }
  ) {}

  alertInbox(plan: Plan) {
    return alertStore(plan, () => this.token(true));
  }

  private token(storage: boolean, shortcuts = false) {
    const scopes = storage
      ? ['https://storage.azure.com/user_impersonation']
      : (shortcuts
          ? ['OneLake.Read.All']
          : ['Workspace.Read.All', 'Item.ReadWrite.All', 'Item.Execute.All']
        ).map((s) => 'https://api.fabric.microsoft.com/' + s);
    const key = scopes.join(' ');
    const pending = this.active.get(key);
    if (pending) return pending;
    const request = this.client.auth
      .acquireFrontendAccessToken({ scopes })
      .then((r) => {
        if (!r.token) throw new Error('Fabric sign-in required.');
        if (!storage && r.localAccountId && uuid.test(r.localAccountId))
          this.actor = r.localAccountId.toLowerCase();
        return r.token;
      })
      .finally(() => this.active.delete(key));
    this.active.set(key, request);
    return request;
  }

  async request(
    path: string,
    method = 'GET',
    body?: unknown,
    signal?: AbortSignal,
    testFile?: { exercise: string; ifMatch: string }
  ): Promise<Response> {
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
    if (
      storage &&
      method.toUpperCase() === 'DELETE' &&
      (!testFile || !testFileUrl(url, testFile.exercise) || !/^"[a-z\d_.:-]+"$/i.test(testFile.ifMatch))
    )
      throw new Error('Only conditional, non-recursive test file deletion is supported.');
    for (let i = 0; ; i++) {
      signal?.throwIfAborted();
      const token = await this.token(storage, url.pathname.endsWith('/shortcuts'));
      signal?.throwIfAborted();
      const timeout = AbortSignal.timeout(45000);
      const res = await fetch(url, {
        method,
        redirect: 'error',
        credentials: 'omit',
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(testFile ? { 'If-Match': testFile.ifMatch } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(storage ? { 'x-ms-version': '2023-11-03' } : { 'x-ms-fabric-skill': 'search-consumption-cli' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.ok) return res;
      const transient = res.status === 429 || res.status >= 500;
      if (transient && ['GET', 'HEAD'].includes(method) && i < 2 && retryDelay(res) <= 30) {
        await wait(1000 * Math.max(retryDelay(res), 2 ** i), signal);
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
        `${storage ? 'Storage' : 'Fabric'} returned ${res.status}. ${detail}`,
        res.headers.get('x-ms-request-id') ?? res.headers.get('requestId') ?? undefined
      );
    }
  }

  async get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return (await this.request(path, 'GET', undefined, signal)).json();
  }

  async putReport(destination: Destination, planId: string, body: string, days: number) {
    validateDestination(destination);
    id(planId);
    if (!Number.isSafeInteger(days) || days < 1 || days > 3650) throw new Error('Invalid report retention.');
    const hash = await digest(body);
    const key = [destination.prefix, 'fabricpra', planId, 'reports', `${hash}.json`]
      .filter(Boolean)
      .join('/');
    const url = `https://${destination.account}.blob.core.windows.net/${destination.container}/${key.split('/').map(encodeURIComponent).join('/')}`;
    const headers = { Authorization: `Bearer ${await this.token(true)}`, 'x-ms-version': '2023-11-03' };
    const options = { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(45000) } as const;
    const response = await fetch(url, {
      ...options,
      method: 'PUT',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'If-None-Match': '*',
        'x-ms-blob-type': 'BlockBlob',
        'x-ms-expiry-option': 'RelativeToNow',
        'x-ms-expiry-time': String(days * 86400000),
      },
      body,
    });
    if (!response.ok && ![409, 412].includes(response.status))
      throw new RequestError(
        response.status,
        `Archive failed (${response.status}). Check Blob permissions and CORS.`
      );
    const check = await fetch(url, { ...options, headers });
    if (!check.ok || (await digest(await check.text())) !== hash)
      throw new Error('Archive read-back failed.');
    return key;
  }

  async pages<T>(path: string, signal?: AbortSignal): Promise<T[]> {
    const all: T[] = [];
    const url = new URL(path, root);
    const seen = new Set<string>();
    for (;;) {
      const page = await this.get<{ value: T[]; continuationToken?: string }>(url.href, signal);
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

  async operation<T>(response: Response, result = true): Promise<T> {
    if (response.status === 201 || response.status === 200)
      return result ? response.json() : (undefined as T);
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
      if (data.status === 'Succeeded') return result ? this.get(`operations/${op}/result`) : (undefined as T);
      if (data.status === 'Failed' || data.status === 'Cancelled')
        throw new Error('Fabric could not complete the notebook request.');
      delay = retryDelay(status);
    }
    throw new Error('Notebook operation is still pending. Refresh before retrying.');
  }
}
