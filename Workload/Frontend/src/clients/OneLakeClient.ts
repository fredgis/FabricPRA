import {
  backupPaths,
  canonicalHash,
  checkTarget,
  deployment,
  digest,
  emptyPlan,
  keyOf,
  manifestPath,
  receiptStatus,
  recoveryPaths,
  validateSelection,
  validPath,
} from '../model';
import {
  cleanupEligible,
  exerciseId,
  expiredEvidence,
  resumeEligible,
  retryEligible,
} from '../recoveryEvidence';
import type { Check, Deployment, Node, Run, Selection, Target } from '../types';
import { FabricClient, id, pooled, RequestError } from './FabricClient';
import { readJournal, strongTag } from './TransferJournal';

type FileEntry = { name: string; isDirectory?: boolean | string; contentLength?: number | string };
type Lake = { id: string; displayName: string; properties?: { defaultSchema?: string } };
const one = 'https://onelake.dfs.fabric.microsoft.com/';
const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');
const container = ({ destination: d }: Deployment) =>
  `https://${d.account}.dfs.core.windows.net/${d.container}`;
const pointFolder = (book: Deployment, itemId: string, point: string) =>
  `${container(book)}/${encodePath(manifestPath(book.destination, itemId, point)).slice(0, -'/manifest.json'.length)}`;
const isFolder = (entry: FileEntry) => entry.isDirectory === true || entry.isDirectory === 'true';
const notFound = (e: unknown) => e instanceof RequestError && e.status === 404;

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

  private async list(base: string, directory: string, recursive = false) {
    const url = new URL(base);
    url.search = new URLSearchParams({
      resource: 'filesystem',
      recursive: String(recursive),
      directory,
    }).toString();
    const files: FileEntry[] = [];
    const seen = new Set<string>();
    for (;;) {
      const response = await this.api.request(url.href);
      const data = (await response.json()) as { paths: FileEntry[] };
      if (!Array.isArray(data.paths)) throw new Error('Incomplete directory listing.');
      for (const entry of data.paths) {
        if (recursive && !entry.name.startsWith(directory + '/'))
          throw new Error('Unexpected inventory path.');
        const name = entry.name.startsWith(directory + '/')
          ? entry.name.slice(directory.length + 1)
          : entry.name;
        if (validPath(name) && (recursive || !name.includes('/'))) files.push({ ...entry, name });
        else if (recursive) throw new Error('Unexpected inventory path.');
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
    const entries = await this.list(one + id(this.workspaceId), `${id(node.lake.id)}/${node.path}`);
    const children: Node[] = [];
    for (const f of entries) {
      const folder = isFolder(f);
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

  private async absent(url: string) {
    try {
      await this.api.request(`${url}?action=getStatus`, 'HEAD');
    } catch (e) {
      if (notFound(e)) return;
      throw e;
    }
    throw new Error('The recovery target already exists. Run a new simulation.');
  }

  private async manifest({ book, receipt, status }: Run, itemId: string) {
    if (!receipt || status === 'unverified' || receiptStatus(receipt, book, itemId) !== status)
      throw new Error('No matching integrity receipt.');
    const plan = emptyPlan({ itemId, workspace: { id: this.workspaceId, name: '' }, canWrite: false });
    const spec = await deployment(
      { ...plan, sources: book.sources, destination: book.destination },
      book.restore,
      book.layout ?? 'indexed',
      book
    );
    if (
      spec.signature !== book.signature ||
      spec.workspaceId !== book.workspaceId ||
      spec.sources.some((s, i) => keyOf(s) !== keyOf(book.sources[i]))
    )
      throw new Error('The notebook link or source mapping changed.');
    const root = pointFolder(book, itemId, receipt.point);
    const response = await this.api.request(root + '/manifest.json').catch((e) => {
      if (notFound(e) || (e instanceof RequestError && e.status === 410))
        throw new Error('The manifest is missing or expired. Choose a different recovery point.');
      throw e;
    });
    const expires = response.headers.get('x-ms-expiry-time');
    if (expires && Date.parse(expires) <= Date.now()) throw new Error('The stored manifest has expired.');
    const text = await response.text();
    const { hash, ...body } = receipt;
    if (
      text.length > 1048576 ||
      (await digest(text)) !== hash ||
      (await canonicalHash(JSON.parse(text))) !== (await canonicalHash(body))
    )
      throw new Error('Manifest integrity check failed.');
    return { root, receipt };
  }

  private async isolatedTarget(book: Deployment, target: Target, paths: string[]) {
    checkTarget({ workspaceId: this.workspaceId }, target);
    if (book.sources.some((s) => s.lake.id.toLowerCase() === target.lake.id.toLowerCase()))
      throw new Error('The source lakehouse cannot be used for a test.');
    const ws = id(target.workspace.id),
      lake = id(target.lake.id);
    const root = `${one}${ws}/${lake}`;
    const parents = new Set(
      paths.map((p) => (p.startsWith('Files/') ? 'Files' : p.slice(0, p.lastIndexOf('/'))))
    );
    const [workspace, details, shortcuts] = await Promise.all([
      this.api.get<Lake>(`workspaces/${ws}`),
      this.api.get<Lake>(`workspaces/${ws}/lakehouses/${lake}`),
      this.api.pages<{ path: string; name: string }>(`workspaces/${ws}/items/${lake}/shortcuts`),
      ...[...parents].map((p) => this.api.request(`${root}/${encodePath(p)}?action=getStatus`, 'HEAD')),
    ]);
    if (
      workspace.id !== ws ||
      workspace.displayName !== target.workspace.name ||
      details.id !== lake ||
      details.displayName !== target.lake.name ||
      (details.properties?.defaultSchema ?? '') !== target.schema
    )
      throw new Error('The target changed. Repeat the simulation.');
    for (const shortcut of shortcuts) {
      if (!validPath(shortcut.path) || !validPath(shortcut.name)) throw new Error('Unknown shortcut scope.');
      const link = `${shortcut.path}/${shortcut.name}/`.toLowerCase();
      if (
        paths.some((p) => link.startsWith(p.toLowerCase() + '/') || (p.toLowerCase() + '/').startsWith(link))
      )
        throw new Error('A OneLake shortcut overlaps the test output. Choose an isolated target.');
    }
    return root;
  }

  private async versions(root: string, journal: Awaited<ReturnType<typeof readJournal>>, deleting = false) {
    if (journal.files[0][0] !== '') {
      const url = new URL(root);
      const [, bucket, ...parts] = url.pathname.split('/').map(decodeURIComponent);
      const table = url.hostname === 'onelake.dfs.fabric.microsoft.com' && parts[1] === 'Tables';
      const listed = await this.list(`${url.origin}/${bucket}`, parts.join('/'), true);
      const names = new Set(journal.files.map(([relative]) => relative.slice(1)));
      for (const entry of listed) {
        if (isFolder(entry) || (table && entry.name.startsWith('metadata/'))) continue;
        if (!names.delete(entry.name))
          throw new Error('An unexpected file was added to the recorded object.');
      }
      if (names.size) throw new Error('Files are missing from the recorded object.');
    }
    return pooled(journal.files, async ([relative, length, , tag]) => {
      const url = root + encodePath(relative);
      const { headers } = await this.api.request(`${url}?action=getStatus`, 'HEAD');
      const match = strongTag(tag);
      if (
        headers.get('x-ms-resource-type') === 'directory' ||
        headers.get('content-length') !== String(length) ||
        (match && strongTag(headers.get('etag')) !== match) ||
        (deleting && !match)
      )
        throw new Error('A recorded file version is missing, changed or cannot be identified.');
      return { url, match };
    });
  }

  private async backupObjects(run: Run, itemId: string, retry = false) {
    if (expiredEvidence(run, Date.now())) throw new Error('This recovery point has expired.');
    const { book } = run;
    const { root, receipt } = await this.manifest(run, itemId);
    const stored = backupPaths(book);
    const parent = root.slice(0, root.lastIndexOf('/'));
    await this.api.request(`${parent}?action=checkAccess&fsAction=rwx`, 'HEAD');
    await pooled([...book.sources.entries()], async ([i, source]) => {
      const c = receipt.checks[i];
      const original = retry && !c.ok;
      const base = original
        ? `${one}${id(this.workspaceId)}/${encodePath(keyOf(source))}`
        : `${root}/${encodePath(stored[i])}`;
      if (source.kind === 'delta') {
        const log = `${base}/_delta_log`;
        await this.api.request(`${log}?action=getStatus`, 'HEAD');
        const version = original ? c.version : 0;
        await this.api.request(`${log}/${String(version).padStart(20, '0')}.json?action=getStatus`, 'HEAD');
        if (original) return;
      }
      if (book.generator) {
        const text = await (await this.api.request(`${root}/journal/${i}.json`)).text();
        await this.versions(base, await readJournal(text, book, itemId, receipt.point, i, c));
      } else if (source.kind === 'file') {
        const { headers } = await this.api.request(`${base}?action=getStatus`, 'HEAD');
        if (c.files !== 1 || headers.get('content-length') !== String(c.bytes))
          throw new Error('The legacy file length no longer matches.');
      } else {
        const directory = decodeURIComponent(new URL(base).pathname.split('/').slice(2).join('/'));
        const files = (await this.list(container(book), directory, true)).filter((e) => !isFolder(e));
        if (files.length !== c.files || files.reduce((n, e) => n + Number(e.contentLength), 0) !== c.bytes)
          throw new Error('The legacy inventory no longer matches.');
      }
    });
    return parent;
  }

  async verifyRetry(run: Run, itemId: string) {
    if (!retryEligible(run)) throw new Error('Versions unavailable. Start a new full backup.');
    await this.backupObjects(run, itemId, true);
  }

  private async checkpoint(book: Deployment, itemId: string, exercise: string, index: number, check?: Check) {
    const url = `${pointFolder(book, itemId, exercise)}/journal/${index}.json`;
    const text = await (await this.api.request(url)).text();
    return readJournal(text, book, itemId, exercise, index, check);
  }

  async verifyRestore(run: Run, target: Target, itemId: string, attempt: string, previous?: Run) {
    checkTarget({ workspaceId: this.workspaceId }, target);
    const receipt = run.receipt;
    if (!receipt || run.book.restore || receiptStatus(receipt, run.book, itemId) !== 'verified')
      throw new Error('No verified recovery point.');
    const prior = previous?.book.restore;
    if (
      previous &&
      (!resumeEligible(previous) ||
        !prior ||
        prior.point !== receipt.point ||
        prior.digest !== receipt.hash ||
        (await canonicalHash(prior.target)) !== (await canonicalHash(target)))
    )
      throw new Error('This exercise cannot be resumed for the selected point and target.');
    if (previous?.receipt) await this.manifest(previous, itemId);
    const exercise = prior ? exerciseId(prior) : id(attempt);
    const paths = recoveryPaths(run.book.sources, target, exercise);
    const [root, parent] = await Promise.all([
      this.isolatedTarget(run.book, target, paths),
      this.backupObjects(run, itemId),
    ]);
    await this.absent(`${parent}/${id(attempt)}`);
    const checkpoints = await pooled([...paths.entries()], async ([i, path]) => {
      const url = `${root}/${encodePath(path)}`;
      if (previous) {
        const check = previous.receipt?.checks[i];
        const journal = await this.checkpoint(previous.book, itemId, exercise, i, check).catch((e) => {
          if (!check?.ok && notFound(e)) return;
          throw e;
        });
        if (journal) {
          await this.versions(url, journal);
          return journal.hash;
        }
      }
      await this.absent(url);
      return null;
    });
    if (previous) return checkpoints;
  }

  async cleanupTest(run: Run, itemId: string, confirmedExercise?: string) {
    const { book } = run;
    if (!book.restore || !cleanupEligible(run)) throw new Error('An authorized test manifest is required.');
    const { target } = book.restore;
    const exercise = exerciseId(book.restore);
    if (confirmedExercise !== undefined && confirmedExercise !== exercise)
      throw new Error('The exercise ID does not match.');
    const { receipt } = await this.manifest(run, itemId);
    const paths = recoveryPaths(book.sources, target, exercise);
    const root = await this.isolatedTarget(book, target, paths);
    const approved = await pooled([...receipt.checks.entries()], async ([i, check]) => {
      if (!check.ok) return [];
      const journal = await this.checkpoint(book, itemId, exercise, i, check);
      return this.versions(`${root}/${encodePath(paths[i])}`, journal, true);
    });
    if (confirmedExercise === undefined) return;
    let removed = 0;
    try {
      // Never recurse or delete a parent. Unrecorded, replaced and unrelated files must survive.
      for (const { url, match } of approved.flat()) {
        if (!match) throw new Error('No strong file version.');
        const response = await this.api.request(`${url}?recursive=false`, 'DELETE', undefined, undefined, {
          exercise,
          ifMatch: match,
        });
        if (response.status !== 200 && response.status !== 204) throw new Error('Deletion not confirmed.');
        removed++;
      }
    } catch {
      throw new Error(
        `Cleanup stopped after ${removed} confirmed file deletions. Inspect the target before continuing.`
      );
    }
  }
}
