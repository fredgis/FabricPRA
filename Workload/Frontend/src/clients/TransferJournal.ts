import { backupPaths, canonicalHash, digest, keyOf, recoveryPaths, uuid, validPath } from '../model';
import { exerciseId } from '../recoveryEvidence';
import type { Check, Deployment } from '../types';

type FileVersion = [relative: string, length: number, sha256: string, etag: string | null];

export const strongTag = (value: string | null) => {
  const raw = value?.replace(/^"([^"\s]+)"$/, '$1');
  return raw && /^[a-z\d_.:-]+$/i.test(raw) ? `"${raw}"` : undefined;
};

export function testFileUrl(url: URL, exercise: string) {
  if (
    !uuid.test(exercise) ||
    url.hostname !== 'onelake.dfs.fabric.microsoft.com' ||
    url.search !== '?recursive=false' ||
    url.hash
  )
    return false;
  const [, workspace, lake, ...parts] = url.pathname.split('/').map(decodeURIComponent);
  if (!uuid.test(workspace) || !uuid.test(lake) || !parts.every((p) => validPath(p) && !p.includes('/')))
    return false;
  if (parts[0] === 'Files')
    return (
      parts[1] === 'PRA_tests' && parts[2] === exercise && /^\d{1,2}$/.test(parts[3]) && parts.length > 4
    );
  if (parts[0] !== 'Tables') return false;
  const table = new RegExp(`^pra_${exercise.replaceAll('-', '')}_\\d{1,2}$`);
  const offset = table.test(parts[1]) ? 1 : 2;
  return table.test(parts[offset]) && parts.length > offset + 1 && parts[offset + 1] !== 'metadata';
}

/** A journal may prove ownership of a child of the computed destination, never choose a destination. */
export async function readJournal(
  text: string,
  book: Deployment,
  itemId: string,
  point: string,
  index: number,
  check?: Check
) {
  const source = book.sources[index];
  const { restore } = book;
  const exercise = restore ? exerciseId(restore) : point;
  const target = restore
    ? `abfss://${restore.target.workspace.id}@onelake.dfs.fabric.microsoft.com/${restore.target.lake.id}/` +
      recoveryPaths(book.sources, restore.target, exercise)[index]
    : backupPaths(book)[index];
  const limit = book.generator === '0.7.0' ? 16 * 1024 * 1024 : 1024 * 1024;
  if (text.length > limit) throw new Error('Oversized object journal.');
  const hash = await digest(text);
  const { files } = JSON.parse(text) as { files: FileVersion[] };
  const expected = {
    format: 'fabricpra/journal/1',
    plan: itemId,
    exercise,
    source: keyOf(source),
    input: !!check && !check.ok,
    files,
    backup: restore?.digest ?? null,
    target,
  };
  if (
    !Array.isArray(files) ||
    !files.length ||
    (check && check.journal !== hash) ||
    (await canonicalHash(expected)) !== hash
  )
    throw new Error('Unrecognized or changed object journal.');
  const names = new Set<string>();
  let bytes = 0;
  for (const row of files) {
    if (!Array.isArray(row) || row.length !== 4) throw new Error('Invalid file version.');
    const [relative, length, sha256, etag] = row;
    if (
      typeof relative !== 'string' ||
      names.has(relative) ||
      (source.kind === 'file'
        ? relative !== ''
        : !relative.startsWith('/') || !validPath(relative.slice(1))) ||
      (restore && source.kind === 'delta' && relative.startsWith('/metadata/')) ||
      !Number.isSafeInteger(length) ||
      length < 0 ||
      !/^[a-f\d]{64}$/.test(sha256) ||
      (etag !== null && (typeof etag !== 'string' || !strongTag(etag)))
    )
      throw new Error('Invalid file version or path in object journal.');
    names.add(relative);
    bytes += length;
  }
  const fingerprint = await canonicalHash(files.map((row) => row.slice(0, 3)));
  if (
    !Number.isSafeInteger(bytes) ||
    (check &&
      (check.files !== files.length ||
        (check.ok ? check.digest : check.fingerprint) !== fingerprint ||
        (check.ok && check.bytes !== bytes))) ||
    (source.kind === 'delta' && !names.has('/_delta_log/00000000000000000000.json'))
  )
    throw new Error('Object versions or Delta log do not match the manifest.');
  return { hash, files };
}
