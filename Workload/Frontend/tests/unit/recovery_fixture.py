"""Execute the generated cells against an in-memory Hadoop/Delta facade. No Spark or storage connection."""

import ast
import hashlib
import json
import sys
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace as NS

request = json.load(sys.stdin)
config, helpers, prepare, transfer, finish = request['cells']
PLAN = json.loads(ast.parse(config).body[-1].value.args[0].value)
storage = request['storage']
fault = request.get('fault')
reads, writes, output = [], [], {}


class Interrupted(BaseException): pass


class Path(str):
    def toUri(self): return self
    def getPath(self): return str(self)
    def getParent(self): return self.rsplit('/', 1)[0]
    def getFileSystem(self, conf): return fs


class Files:
    def __init__(self):
        self.directories = set()
        for path in storage: self.track(path)

    def track(self, path):
        while '/' in path:
            path = path.rsplit('/', 1)[0]
            if path in self.directories: break
            self.directories.add(path)

    def exists(self, path):
        return path in storage or path in self.directories

    def listFiles(self, path, recursive):
        reads.append(path)
        if fault == 'denied': raise PermissionError()
        paths = [Path(k) for k in storage if k == path or k.startswith(path + '/')]
        return NS(hasNext=lambda: bool(paths), next=lambda: NS(getPath=paths.pop))

    def getFileStatus(self, path):
        content = storage[path].encode()
        return NS(getLen=lambda: len(content), getEtag=lambda: hashlib.sha256(content).hexdigest()[:16])

    def open(self, path):
        return NS(value=storage[path], close=lambda: None)

    def create(self, path, overwrite):
        assert not overwrite and path not in storage
        def write(data):
            text = data.decode('utf-8')
            if fault == 'damaged-journal' and path.endswith('/journal/0.json'):
                text = text[:-1] + ']'
            self.put(path, text, False)
        return NS(write=write, close=lambda: None)

    def mkdirs(self, path): pass

    def put(self, path, text, overwrite):
        assert overwrite is False and path not in storage
        self.track(path)
        storage[path] = text
        writes.append(path)
        if fault == 'interrupted' and path.endswith('/journal/0.json'):
            raise Interrupted()
        return True

    def head(self, path, size):
        reads.append(path)
        if fault == 'short-head': size = min(size, 102400)
        return storage[path][:size]

    def copy(self, source_fs, source, target_fs, target, remove, overwrite, conf):
        assert not remove and not overwrite and not self.exists(target)
        reads.append('copy ' + source)
        if fault == 'omitted' and source.endswith('/48'): return True
        if fault == 'failed': return False
        if source in storage:
            self.put(target, storage[source], False)
            if fault == 'changed': storage[source] = 'modified during transfer'
            return True
        for key, value in list(storage.items()):
            if key == source or key.startswith(source + '/'):
                self.put(target + key[len(source):], value, False)
        if fault == 'changed': storage[source] = 'modified during transfer'
        return True


fs = Files()
notebookutils = NS(fs=fs, conf={'trident.onelake.endpoint':'https://onelake.dfs.fabric.microsoft.com'},
                   runtime=NS(context={'currentWorkspaceName':'Sample workspace','currentWorkspaceId':PLAN['workspace'],
                                       'currentNotebookName':'Orders','currentNotebookId':str(uuid.uuid4()),
                                       'userName':'excluded-identity'}),
                   notebook=NS(exit=lambda text: output.update(receipt=json.loads(text))))
conf = {}
jvm = NS(org=NS(apache=NS(
    hadoop=NS(fs=NS(Path=Path, FileUtil=fs)),
    commons=NS(io=NS(IOUtils=NS(toString=lambda f, charset:f.value)),
               codec=NS(digest=NS(DigestUtils=NS(sha256Hex=lambda f: hashlib.sha256(f.value.encode()).hexdigest()))))
)))


class Frame:
    schema = dtypes = [('id', 'int')]
    def __init__(self, rows):
        self.rows, self.write = rows, self

    def format(self, fmt):
        assert fmt == 'delta'
        return self

    def mode(self, mode):
        assert mode == 'errorifexists'
        return self

    def save(self, path):
        assert not fs.exists(path)
        fs.put(path + '/part.parquet', self.rows, False)
        fs.put(path + '/_delta_log/00000000000000000000.json', 'log', False)

    def exceptAll(self, other):
        return NS(limit=lambda n: NS(count=lambda: int(self.rows != other.rows)))

    def count(self): return 1


def read_table(path):
    reads.append(path)
    return Frame(storage[path + '/part.parquet'])


def details(path):
    meta = dict(format='delta', minReaderVersion=1, minWriterVersion=7 if fault == 'unsupported' else 2)
    if fault in ('native-dv', 'extra-feature'):
        meta.update(minReaderVersion=3, minWriterVersion=7,
                    tableFeatures=['deletionVectors', 'appendOnly', 'invariants'],
                    properties={'delta.enableDeletionVectors': 'true'})
        if fault == 'extra-feature':
            meta['tableFeatures'].append('columnMapping')
    return NS(detail=lambda: NS(first=lambda: NS(asDict=lambda: meta)),
              history=lambda n: NS(select=lambda name: NS(first=lambda: [0])))


spark = NS(read=NS(format=lambda fmt: NS(option=lambda option, version: NS(load=read_table))))
DeltaTable = NS(forPath=lambda env, path: details(path))
scope = {**globals(), 'print': lambda *args: None}
for cell in (helpers, prepare, transfer, finish):
    try:
        exec(cell, scope)
    except (ValueError, FileExistsError, Interrupted) as err:
        output['error'] = type(err).__name__ + ': ' + str(err)
        break
print(json.dumps(dict(**output, storage=storage, reads=reads, writes=writes)))
