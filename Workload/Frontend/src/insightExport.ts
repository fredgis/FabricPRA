import type { Backup, MappedObject, ObjectHistory } from './insights';
import type { Item, Plan, Source } from './types';

type Context = { plan: Plan; workspace: Item; now: number; demo: boolean };

function describe(source: Source) {
  const parts = source.path.split('/');
  return {
    lakehouseId: source.lake.id,
    lakehouseName: source.lake.name,
    kind: source.kind,
    sourcePath: source.path,
    schema: source.kind === 'delta' && parts.length === 3 ? parts[1] : null,
    name: parts.at(-1),
  };
}

function describeBackup(backup: Backup, selected: MappedObject[]) {
  const { run, name, usable, expired, test, manifest } = backup;
  const { book, receipt } = run;
  const { account, container, prefix } = book.destination;
  const store = `abfss://${container}@${account}.dfs.core.windows.net/`;
  const folder = manifest && store + manifest.slice(0, -'manifest.json'.length);
  return {
    executionId: run.id,
    notebook: { id: book.id, name, signature: receipt?.signature ?? null },
    started: run.started,
    ended: run.ended ?? null,
    status: run.status,
    usable,
    expired,
    asOf: receipt?.asOf ?? null,
    point: receipt?.point ?? null,
    expiresAt: receipt?.expiresAt ?? null,
    retryOf: book.retry?.point ?? null,
    destination: { account, container, prefix },
    manifest: manifest ? store + manifest : null,
    manifestSha256: receipt?.hash ?? null,
    restoreTest: test ?? null,
    objects: selected.map(({ source, check, path }) => ({
      ...describe(source),
      backupPath: path ?? null,
      adlsPath: folder && path ? folder + path : null,
      status: !check ? 'no receipt' : check.ok ? 'verified' : 'check failed',
      version: check?.version ?? null,
      files: check?.files ?? null,
      verified: check?.verified ?? null,
      bytes: check?.bytes ?? null,
      errors: check?.errors ?? null,
      omitted: check?.omitted ?? null,
      checkedAt: check?.checkedAt ?? null,
      digest: check?.digest ?? null,
      journal: check?.journal ?? null,
    })),
  };
}

/** Export only the selected edges, never the underlying plan, job messages or adjacent tables. */
export function mapDocument({ plan, workspace, now, demo }: Context, focus: Backup | ObjectHistory) {
  const source = 'source' in focus ? focus.source : undefined;
  return {
    format: 'fabricpra/map/1',
    type: source ? (source.kind === 'delta' ? 'table' : source.kind) : 'backup',
    demo,
    observedAt: new Date(now).toISOString(),
    planId: plan.itemId,
    workspace: { id: workspace.id, name: workspace.name },
    source: source && describe(source),
    linkedNotebooks: 'notebooks' in focus ? focus.notebooks : undefined,
    backups:
      'run' in focus
        ? [describeBackup(focus, focus.objects)]
        : focus.entries.map((entry) => describeBackup(entry.backup, [entry])),
  };
}

function literal(text?: string | null) {
  if (text == null) return 'N/A';
  const safe = text.replace(/[\r\n\t]/g, ' ').replaceAll('|', '\\|');
  const fence = '`'.repeat(1 + (safe.match(/`+/g) ?? []).reduce((n, s) => Math.max(n, s.length), 0));
  return `${fence} ${safe} ${fence}`;
}

// Keep labels out of the Mermaid grammar and long histories within renderer limits.
function diagrams(doc: ReturnType<typeof mapDocument>) {
  const label = (value: string) =>
    Array.from(value)
      .slice(0, 96)
      .join('')
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .replace(/[^\p{L}\p{N} ._:/-]/gu, (c) => `#${c.codePointAt(0)};`);
  const edges = doc.backups.flatMap((b) => b.objects.map((o) => ({ b, o })));
  const result: string[] = [];
  if (!edges.length) return result;
  const origin = doc.source
    ? `${doc.source.lakehouseName} / ${doc.source.sourcePath}`
    : edges[0].b.notebook.name;
  for (let start = 0; start < edges.length; start += 12) {
    result.push('', '```mermaid', 'flowchart LR', `origin["${label(origin)}"]`);
    for (const [i, { b, o }] of edges.slice(start, start + 12).entries()) {
      const peer = doc.source ? `${b.started} / ${b.notebook.name}` : `${o.lakehouseName} / ${o.sourcePath}`;
      const status = b.expired ? 'expired' : b.status;
      const location =
        b.point && o.backupPath ? `ADLS ${b.point.slice(0, 8)} / ${o.backupPath}` : 'No recorded point';
      result.push(
        `object${i}["${label(peer)}"]`,
        `target${i}["${status}: ${label(location)}"]`,
        `origin --> object${i} --> target${i}`
      );
    }
    result.push('```');
  }
  return result;
}

export function mapMarkdown(doc: ReturnType<typeof mapDocument>) {
  const lines = [
    `# FabricPRA ${doc.type} map${doc.demo ? ' (sample data)' : ''}`,
    '',
    `Workspace: ${literal(doc.workspace.name)} (${literal(doc.workspace.id)})`,
    '',
    `Plan: ${literal(doc.planId)}. Observed at ${doc.observedAt}.`,
    '',
    'Only complete, unexpired verified points count as usable. A path is not proof that a copy still exists.',
    '',
  ];
  if (doc.source) {
    lines.push(
      `Source: ${literal(doc.source.lakehouseName + '/' + doc.source.sourcePath)} (${literal(doc.source.lakehouseId)})`,
      ''
    );
    for (const book of doc.linkedNotebooks ?? [])
      lines.push(`- Linked notebook: ${literal(book.name)} (${literal(book.id)})`);
    if (!doc.backups.length) lines.push('', 'No recorded backups for this source.');
  }
  for (const line of diagrams(doc)) lines.push(line);
  for (const b of doc.backups) {
    lines.push(
      '',
      `## ${literal(b.notebook.name)} / ${literal(b.started)}`,
      '',
      `- Status: **${b.status}**${b.expired ? ' (expired)' : ''}. Usable: ${b.usable ? 'yes' : 'no'}.`,
      `- Notebook: ${literal(b.notebook.id)}. Execution: ${literal(b.executionId)}.`,
      `- Point: ${literal(b.point)}. Data as of: ${literal(b.asOf)}.`,
      `- Manifest: ${literal(b.manifest)}`,
      `- SHA-256: ${literal(b.manifestSha256)}`
    );
    if (b.retryOf) lines.push(`- Retry of: ${literal(b.retryOf)}`);
    if (b.restoreTest)
      lines.push(
        `- Verified restore: ${literal(b.restoreTest.id)}, ${b.restoreTest.elapsed} ms at ${literal(b.restoreTest.checkedAt)}.`
      );
    if (!b.point)
      lines.push('', 'No receipt. The linked selection does not prove which objects were copied.');
    lines.push(
      '',
      '| Source | Lakehouse ID | Delta version | Check | Files verified | Bytes | ADLS path |',
      '| --- | --- | --- | --- | --- | --- | --- |'
    );
    for (const o of b.objects) {
      const files = o.files === null ? 'N/A' : `${o.verified}/${o.files}`;
      lines.push(
        `| ${literal(o.lakehouseName + '/' + o.sourcePath)} | ${literal(o.lakehouseId)} | ${o.version ?? 'N/A'} | ${o.status} | ${files} | ${o.bytes ?? 'N/A'} | ${literal(o.adlsPath)} |`
      );
    }
  }
  return lines.join('\n') + '\n';
}
