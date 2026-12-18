import {
  backupPaths,
  checkTarget,
  digest,
  keyOf,
  manifestPath,
  receiptStatus,
  recoveryPaths,
  validateSelection,
  validPath,
} from '../model';
import type { Item, Node, Run, Selection, Target } from '../types';
import { FabricClient, id, pooled, RequestError } from './FabricClient';

type FileEntry = { name: string; isDirectory?: boolean | string };
type Lake = { id: string; displayName: string; properties?: { defaultSchema?: string } };
const one = 'https://onelake.dfs.fabric.microsoft.com/';
const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

export class OneLakeClient {
  constructor(
    private api: FabricClient,
    private workspaceId: string
  ) {}

  async lakes(workspace: string) {
    const result = await this.api.pages<Lake>(`workspaces/${id(workspace)}/lakehouses?recursive=true`);
    return result.map((l) => ({
      id: id(l.id),
      name: l.displayName,
      schema: l.properties?.defaultSchema ?? '',
    }));
  }

  private async list(lake: Item, path: string) {
    const directory = `${id(lake.id)}/${path}`;
    const url = new URL(one + id(this.workspaceId));
    url.search = new URLSearchParams({ resource: 'filesystem', recursive: 'false', directory }).toString();
    const files: FileEntry[] = [];
    const seen = new Set<string>();
    for (;;) {
      const response = await this.api.request(url.href);
      const data = (await response.json()) as { paths: FileEntry[] };
      for (const entry of data.paths ?? []) {
        const name = entry.name.startsWith(directory + '/')
          ? entry.name.slice(directory.length + 1)
          : entry.name;
        if (validPath(name) && !name.includes('/')) files.push({ ...entry, name });
      }
      const more = response.headers.get('x-ms-continuation');
      if (!more) return files;
      if (seen.has(more)) throw new Error('OneLake returned a repeated continuation.');
      seen.add(more);
      url.searchParams.set('continuation', more);
    }
  }

  async children(node?: Node): Promise<Node[]> {
    if (!node)
      return (await this.lakes(this.workspaceId)).map((l) => ({
        lake: { name: l.name, id: l.id },
        path: '',
        kind: 'lake',
        schemas: !!l.schema,
      }));
    if (node.kind === 'lake')
      return [
        { ...node, path: 'Files', kind: 'folder' },
        { ...node, path: 'Tables', kind: 'schema' },
      ];
    const entries = await this.list(node.lake, node.path);
    const children: Node[] = [];
    for (const f of entries) {
      const folder = f.isDirectory === true || f.isDirectory === 'true';
      if (node.kind === 'schema' && !folder) continue;
      const kind =
        node.kind === 'schema'
          ? node.path === 'Tables' && node.schemas
            ? 'schema'
            : 'delta'
          : folder
            ? 'folder'
            : 'file';
      children.push({ ...node, kind, path: `${node.path}/${f.name}` });
    }
    return children.sort((a, b) => a.path.localeCompare(b.path));
  }

  async check(spec: Selection) {
    validateSelection(spec);
    const d = spec.destination;
    const prefix = encodePath(d.prefix);
    await Promise.all([
      pooled(spec.sources, async (s) => {
        const suffix = s.kind === 'delta' ? '/_delta_log' : '';
        await this.api.request(
          `${one}${id(this.workspaceId)}/${encodePath(keyOf(s))}${suffix}?action=getStatus`,
          'HEAD'
        );
      }),
      this.api.request(
        `https://${d.account}.dfs.core.windows.net/${d.container}/${prefix}?action=checkAccess&fsAction=rwx`,
        'HEAD'
      ),
    ]);
  }

  async verifyRestore(run: Run, target: Target, itemId: string, attempt: string) {
    checkTarget({ workspaceId: this.workspaceId }, target);
    const receipt = run.receipt;
    if (!receipt || run.book.restore || receiptStatus(receipt, run.book, itemId) !== 'verified')
      throw new Error('No verified recovery point.');
    const d = run.book.destination;
    const manifest = manifestPath(d, itemId, receipt.point);
    const root = `${one}${target.workspace.id}/${target.lake.id}`;
    const container = `https://${d.account}.dfs.core.windows.net/${d.container}/`;
    const [details, response] = await Promise.all([
      this.api.get<Lake>(`workspaces/${id(target.workspace.id)}/lakehouses/${id(target.lake.id)}`),
      this.api.request(container + encodePath(manifest)),
      this.api.request(`${root}/Files?action=getStatus`, 'HEAD'),
    ]);
    if (details.id !== target.lake.id || (details.properties?.defaultSchema ?? '') !== target.schema)
      throw new Error('The target changed. Repeat the simulation.');
    const text = await response.text();
    if ((await digest(text)) !== receipt.hash) throw new Error('Manifest integrity check failed.');
    const proof = JSON.parse(text);
    if (
      proof.point !== receipt.point ||
      proof.plan !== itemId ||
      proof.signature !== run.book.signature ||
      receiptStatus({ ...proof, hash: receipt.hash }, run.book, itemId) !== 'verified'
    )
      throw new Error('This manifest does not match the selected copy.');
    const paths = recoveryPaths(run.book.sources, target, attempt);
    const stored = backupPaths(run.book);
    const pointRoot = manifest.slice(0, manifest.lastIndexOf('/') + 1);
    await pooled([...run.book.sources.entries()], async ([index, source]) => {
      const path = pointRoot + stored[index] + (source.kind === 'delta' ? '/_delta_log' : '');
      await this.api.request(`${container}${encodePath(path)}?action=getStatus`, 'HEAD');
      try {
        await this.api.request(`${root}/${encodePath(paths[index])}?action=getStatus`, 'HEAD');
      } catch (e) {
        if (e instanceof RequestError && e.status === 404) return;
        throw e;
      }
      throw new Error('The recovery target already exists. Run a new simulation.');
    });
  }
}
