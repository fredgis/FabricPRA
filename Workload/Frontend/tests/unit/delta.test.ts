import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { backupPaths, deployment, digest, emptyPlan } from '../../src/model';
import { notebook } from '../../src/notebook';
import type { Deployment, Plan } from '../../src/types';

function destinations(plan: Plan, book: Deployment) {
  const cells = notebook(book, plan.itemId, plan.workspaceId);
  const result = execFileSync('python', ['-B', '-'], {
    input: String.raw`
import ast, hashlib, json, uuid
from datetime import datetime, timezone
from types import SimpleNamespace as NS
PLAN=json.loads(ast.parse(${JSON.stringify(cells[0].code)}).body[-1].value.args[0].value)
folders=[]
notebookutils=NS(fs=NS(mkdirs=folders.append),conf={'trident.onelake.endpoint':'onelake.dfs.fabric.microsoft.com'},
                 runtime=NS(context={'currentWorkspaceId':PLAN['workspace'],'currentWorkspaceName':'Sample',
                            'currentNotebookName':'Example','currentNotebookId':str(uuid.uuid4())}))
${cells[1].code}
${cells[2].code}
checks=[{'source':task[0]['source'],'ok':False,'verified':0,'files':0} for task in tasks]
out={}
def _write_text(*args): pass
def _write(path, value):
    out['manifest']=_json(value)
    return _hash(out['manifest'])
notebookutils.fs.put=lambda path, text, overwrite: out.update(manifest=text)
notebookutils.fs.head=lambda *args: out['manifest']
notebookutils.notebook=NS(exit=lambda payload: None)
${cells[4].code}
print(json.dumps(dict(paths=[dst[len(root)+1:] for item,src,dst in tasks],folders=[p[len(root)+1:] for p in folders],checks=json.loads(out['manifest'])['checks'])))
`,
    encoding: 'utf8',
  });
  return JSON.parse(result.trim().split('\n').at(-1)!) as {
    paths: string[];
    folders: string[];
    checks: Array<{ backupPath?: string }>;
  };
}

it('keeps original Files and Tables paths in the actual copy destinations and in the manifest', async () => {
  const plan = await (await DemoGateway.create()).load();
  const result = destinations(plan, await deployment(plan));
  expect(result.paths).toEqual([
    'Files/miniTPCH/orders.parquet',
    'Tables/dbo/t_nation',
    'Tables/dbo/t_region',
    'Tables/dbo/t_supplier',
    'Tables/ny/yellow_tripdata_2024-01',
  ]);
  expect(result.checks.map((c) => c.backupPath)).toEqual(result.paths);
  const onlyFiles = { ...plan, sources: plan.sources.filter((s) => s.kind === 'file') };
  expect(destinations(onlyFiles, await deployment(onlyFiles)).folders).toEqual(
    expect.arrayContaining(['Files', 'Tables'])
  );
});

it('preserves v0.2 signatures and exact executable cells for already deployed notebooks', async () => {
  const plan = emptyPlan({
    itemId: '33333333-3333-3333-3333-333333333333',
    workspace: { id: '11111111-1111-1111-1111-111111111111', name: 'Test' },
    canWrite: true,
  });
  const lake = { name: 'Fixture', id: '22222222-2222-2222-2222-222222222222' };
  plan.sources = [
    { kind: 'file', lake, path: 'Files/retail/orders.csv' },
    { kind: 'delta', lake, path: 'Tables/dbo/stores' },
  ];
  plan.destination = { account: 'exampleaccount', container: 'backups', prefix: 'pra' };
  const legacy = await deployment(plan, undefined, 'indexed');
  expect(legacy.signature).toBe('850ee91c2485f298111647632ac3f82a3779041e5c835d9bbe471e00a7373924');
  const code = notebook(legacy, plan.itemId, plan.workspaceId)
    .map((c) => c.code)
    .join('\n');
  expect(await digest(code)).toBe('10b8045c630279c82cedf8cf7ffe0a173cb44fe1e2b6a7813a3dec46264e96c4');
  expect(destinations(plan, legacy).paths).toEqual(['data/0', 'data/1']);
  expect((await deployment(plan)).name).not.toBe(legacy.name);
});

it('keeps identically named files separate across lakehouses, including duplicate display names', async () => {
  const plan = await (await DemoGateway.create()).load();
  const a = plan.sources.find((s) => s.kind === 'file')!;
  const other = { ...a, lake: { name: 'South', id: crypto.randomUUID() } };
  plan.sources = [a, other];
  expect(backupPaths(await deployment(plan)).sort()).toEqual([
    'Files/RetailLake/miniTPCH/orders.parquet',
    'Files/South/miniTPCH/orders.parquet',
  ]);
  other.lake.name = a.lake.name;
  expect(backupPaths(await deployment(plan)).sort()).toEqual(
    [a, other].map((s) => `Files/${s.lake.id}/miniTPCH/orders.parquet`).sort()
  );
});

it('checks restored Delta data and log files without opening transient OneLake Iceberg sidecars', async () => {
  const demo = await DemoGateway.create();
  const plan = await demo.load();
  const { target, point, digest, attempt } = plan.notebooks.find((b) => b.restore)!.restore!;
  const book = await deployment(plan, { target, point, digest, attempt }, 'named');
  const cells = notebook(book, plan.itemId, plan.workspaceId);
  const result = execFileSync(
    'python',
    [
      '-c',
      String.raw`
import json, hashlib
from types import SimpleNamespace as NS
${cells[1].code}

class Path:
    def __init__(self, name): self.name = name
    def toUri(self): return self
    def getPath(self): return self.name
    def getLen(self): return 10

class Listing:
    def __init__(self, paths): self.paths = paths
    def hasNext(self): return bool(self.paths)
    def next(self):
        path = self.paths.pop(0)
        return NS(getPath=lambda: path,getLen=lambda: 10)

class Files:
    def listFiles(self, path, recursive):
        return Listing([Path(path.name+s) for s in ['/part-0.parquet','/_delta_log/000.json','/metadata/m0.avro']])
    def open(self, path):
        if path.name.endswith('m0.avro'): raise FileNotFoundError('OneLake refreshed its Iceberg sidecar')
        return NS(close=lambda:None)

def _fs(uri): return Files(), Path(uri)
jvm = NS(org=NS(apache=NS(commons=NS(codec=NS(digest=NS(DigestUtils=NS(sha256Hex=lambda stream:'abc')))))))
def _verify_delta(source, target): pass
frame = NS(format=lambda value:frame,option=lambda *args:frame,load=lambda path:frame,mode=lambda mode:frame,save=lambda path:None)
frame.write=frame
spark=NS(read=frame)
DeltaTable=NS(forPath=lambda *args: NS(history=lambda n:NS(select=lambda column:NS(first=lambda:[0]))))
restore={'workspace':'isolated'}
checks=[]
tasks=[({'source':'table','kind':'delta'},'snapshot','/lake/Tables/restored')]
${cells[3].code}
try:
    _inventory('/lake/Files/ordinary')
    raise AssertionError('Files/metadata is ordinary data and must not be skipped')
except FileNotFoundError: pass
print(json.dumps(checks))
`,
    ],
    { encoding: 'utf8' }
  );
  expect(JSON.parse(result.trim().split('\n').at(-1)!)).toMatchObject([
    { ok: true, files: 2, verified: 2, bytes: 20 },
  ]);
});
