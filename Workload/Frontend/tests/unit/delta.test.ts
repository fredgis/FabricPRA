import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { DemoGateway } from '../../src/clients/DemoGateway';
import { notebook } from '../../src/notebook';

it('checks restored Delta data and log files without opening transient OneLake Iceberg sidecars', async () => {
  const demo = await DemoGateway.create();
  const plan = await demo.load();
  const book = plan.notebooks.find((b) => b.restore)!;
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
