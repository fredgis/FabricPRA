import { pooled } from './clients/FabricClient';
import { validateSources } from './model';
import type { Gateway, Node, Source } from './types';

export async function selectLakehouse(
  gateway: Pick<Gateway, 'children'>,
  lake: Node,
  current: Source[]
): Promise<Source[]> {
  if (lake.kind !== 'lake') throw new Error('Select a lakehouse first.');
  const roots = await gateway.children(lake);
  const files = roots.find((n) => n.kind === 'folder' && n.path === 'Files');
  const tables = roots.find((n) => n.kind === 'schema' && n.path === 'Tables');
  if (!tables || !files || roots.some((n) => n.lake.id !== lake.lake.id))
    throw new Error('OneLake did not return the expected lakehouse folders.');
  // The notebook already walks Files recursively. Only table schemas need to be expanded here.
  const [children, folders] = await Promise.all([gateway.children(tables), gateway.children(files)]);
  const schemas = children.filter((n) => n.kind === 'schema');
  const groups = await pooled(schemas, (schema) => gateway.children(schema));
  const entries = [...children.filter((n) => n.kind !== 'schema'), ...groups.flat()];
  if (entries.some((n) => n.kind !== 'delta' || n.lake.id !== lake.lake.id))
    throw new Error('OneLake returned an unexpected table. Select individual sources instead.');
  const selected: Source[] = entries.map((n) => ({ lake: lake.lake, path: n.path, kind: 'delta' }));
  if (folders.length) selected.push({ lake: lake.lake, path: files.path, kind: 'folder' });
  if (!selected.length) throw new Error('This lakehouse has no files or Delta tables to select.');
  const combined = [...current.filter((s) => s.lake.id !== lake.lake.id), ...selected];
  if (combined.length > 100)
    throw new Error(
      `This would select ${combined.length} sources. Choose up to 100, or split them across notebooks. Your selection has not changed.`
    );
  validateSources(combined);
  return combined;
}
