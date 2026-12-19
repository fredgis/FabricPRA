import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { emptyPlan, keyOf } from '../../src/model';
import { notebook } from '../../src/notebook';
import type { Deployment, Plan, Receipt, Run, Source } from '../../src/types';

export const sample = (n: number) =>
  String(n).repeat(8) + ('-' + String(n).repeat(4)).repeat(3) + '-' + String(n).repeat(12);
export const lake = { name: 'Fixture', id: sample(2) };
export const file: Source = { kind: 'file', lake, path: 'Files/retail/orders.csv' };
export const table: Source = { kind: 'delta', lake, path: 'Tables/dbo/stores' };
export const folder: Source = { kind: 'folder', lake, path: 'Files/many' };
export const target = {
  workspace: { id: sample(4), name: 'Isolated' },
  lake: { id: sample(5), name: 'Target' },
  schema: 'dbo',
};
export const source = (s: Source) => `abfss://${sample(1)}@onelake.dfs.fabric.microsoft.com/${keyOf(s)}`;
export const adls = `abfss://backups@exampleaccount.dfs.core.windows.net/pra/fabricpra/${sample(3)}`;
export const output = `abfss://${target.workspace.id}@onelake.dfs.fabric.microsoft.com/${target.lake.id}`;
export const fixturePlan = (sources: Source[] = [file, table]): Plan => ({
  ...emptyPlan({ workspace: { id: sample(1), name: 'Test' }, itemId: sample(3), canWrite: true }),
  sources,
  destination: { account: 'exampleaccount', container: 'backups', prefix: 'pra' },
});
export const fixtureFiles = () => ({
  [source(file)]: '',
  [source(table) + '/_delta_log/00000000000000000000.json']: 'log',
  [source(table) + '/part.parquet']: 'id=1',
});

export interface SyntheticResult {
  receipt: Receipt;
  storage: Record<string, string>;
  writes: string[];
  reads: string[];
  error?: string;
}

export function execute(book: Deployment, storage: Record<string, string>, fault?: string): SyntheticResult {
  const cells = notebook(book, sample(3), sample(1)).map((cell) => cell.code);
  const fixture = fileURLToPath(new URL('./recovery_fixture.py', import.meta.url));
  return JSON.parse(
    execFileSync('python', ['-B', fixture], {
      input: JSON.stringify({ cells, storage, fault }),
      maxBuffer: 12 * 1024 * 1024,
      encoding: 'utf8',
    })
  );
}

export function resultRun(book: Deployment, receipt: Receipt, status: Run['status'] = 'verified'): Run {
  return { id: crypto.randomUUID(), started: receipt.asOf, book, receipt, status };
}
