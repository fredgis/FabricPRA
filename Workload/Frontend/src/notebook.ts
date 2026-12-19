import type { Cell, Deployment } from './types';
import { journalCells } from './journalNotebook';
import recoveryDocuments from './recoveryDocuments.py?raw';
import captureMetadata from './captureMetadata.py?raw';
import { exerciseId } from './recoveryEvidence';
import {
  backupPaths,
  checkTarget,
  keyOf,
  manifestPath,
  recoveryPaths,
  uuid,
  validateGeneration,
  validateSelection,
} from './model';

const io = String.raw`def _json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)

def _hash(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()

def _fs(uri):
    path = jvm.org.apache.hadoop.fs.Path(uri)
    return path.getFileSystem(conf), path`;

const legacyInventory = String.raw`def _inventory(uri, *, restored_delta=False):
    fs, path = _fs(uri)
    prefix = path.toUri().getPath().rstrip("/")
    rows = []
    iterator = fs.listFiles(path, True)
    while iterator.hasNext():
        entry = iterator.next()
        filename = entry.getPath()
        absolute = filename.toUri().getPath()
        if absolute != prefix and not absolute.startswith(prefix + "/"):
            raise ValueError("Unexpected path in inventory")
        # OneLake virtualizes Iceberg sidecars under Tables; they can vanish between list and open.
        if restored_delta and absolute.startswith(prefix + "/metadata/"):
            continue
        stream = fs.open(filename)
        try:
            checksum = jvm.org.apache.commons.codec.digest.DigestUtils.sha256Hex(stream)
        finally:
            stream.close()
        rows.append((absolute[len(prefix):], entry.getLen(), checksum))
    if not rows:
        raise ValueError("No files found")
    return sorted(rows)`;

const copyAndCompare = String.raw`def _copy(src, dst):
    source_fs, source = _fs(src)
    target_fs, target = _fs(dst)
    if target_fs.exists(target):
        raise FileExistsError("Refusing to overwrite an existing path")
    target_fs.mkdirs(target.getParent())
    if not jvm.org.apache.hadoop.fs.FileUtil.copy(source_fs, source, target_fs, target, False, False, conf):
        raise IOError("Copy did not finish")

def _verify_delta(source, target):
    if source.dtypes != target.dtypes or source.exceptAll(target).limit(1).count() or target.exceptAll(source).limit(1).count():
        raise ValueError("Delta read-back mismatch")`;

function prepare(named: boolean) {
  const suffix = named ? '"/" + item["backupPath"]' : '"/data/" + str(i)';
  const checkPath = named ? ' or ref.get("backupPath") != item["backupPath"]' : '';
  return String.raw`started = datetime.now(timezone.utc).isoformat()
point = PLAN["restore"]["attempt"] if PLAN["restore"] else str(uuid.uuid4())
root = PLAN["root"] + "/" + point
checks = []
tasks = []
restore = PLAN["restore"]
if restore:
    if restore["workspace"].lower() == PLAN["workspace"].lower():
        raise ValueError("Use an isolated recovery workspace")
    origin = PLAN["root"] + "/" + restore["point"]
    manifest = notebookutils.fs.head(origin + "/manifest.json", 1048576)
    if _hash(manifest) != restore["digest"]:
        raise ValueError("Recovery manifest changed")
    original = json.loads(manifest)
    if original["operation"] != "backup" or original["plan"] != PLAN["plan"] or original["point"] != restore["point"] or len(original["checks"]) != len(PLAN["sources"]):
        raise ValueError("Recovery point mismatch")

for i, item in enumerate(PLAN["sources"]):
    if restore:
        src = origin + ${suffix}
        ref = original["checks"][i]
        if not ref["ok"] or ref["source"] != item["source"]${checkPath} or _hash(_json(_inventory(src))) != ref["digest"]:
            raise ValueError("Incomplete or modified backup")
        dst = restore["destinations"][i]
        target_fs, target = _fs(dst)
        if target_fs.exists(target):
            raise FileExistsError("Recovery target already exists")
    else:
        src = "abfss://" + PLAN["workspace"] + "@onelake.dfs.fabric.microsoft.com/" + item["source"]
        dst = root + ${suffix}
    tasks.append((item, src, dst))`;
}

const transfer = String.raw`for item, src, dst in tasks:
    check = dict(source=item["source"], files=0, verified=0, bytes=0, ok=False)
    stage = "Read source"
    try:
        if item["kind"] == "delta":
            version = DeltaTable.forPath(spark, src).history(1).select("version").first()[0]
            pinned = spark.read.format("delta").option("versionAsOf", version).load(src)
            stage = "Write Delta snapshot"
            pinned.write.format("delta").mode("errorifexists").save(dst)
            stage = "Compare Delta rows"
            _verify_delta(pinned, spark.read.format("delta").load(dst))
            stage = "Verify Delta files"
            data = _inventory(dst, restored_delta=bool(restore))
            check.update(version=version, files=len(data), verified=len(data))
        else:
            expected = _inventory(src)
            check["files"] = len(expected)
            stage = "Copy files"
            _copy(src, dst)
            stage = "Verify files"
            data = _inventory(dst)
            check["verified"] = len(set(expected).intersection(data))
            if data != expected or expected != _inventory(src):
                raise ValueError("File inventory changed or copy incomplete")
        check.update(ok=True, bytes=sum(row[1] for row in data), digest=_hash(_json(data)))
    except Exception as exc:
        check["reason"] = stage + ": " + type(exc).__name__
    checks.append(check)
    print(item["source"], check["verified"], "/", check["files"], "verified" if check["ok"] else "not verified")`;

const recordPaths = String.raw`notebookutils.fs.mkdirs(root + "/Files")
notebookutils.fs.mkdirs(root + "/Tables")
for item, check in zip(PLAN["sources"], checks):
    check["backupPath"] = item["backupPath"]
`;

const finish = String.raw`receipt = dict(format="fabricpra/2", operation="test" if restore else "backup",
               plan=PLAN["plan"], point=point, signature=PLAN["signature"], asOf=started, checks=checks)
payload = _json(receipt)
notebookutils.fs.mkdirs(root)
path = root + "/manifest.json"
notebookutils.fs.put(path, payload, False)
if notebookutils.fs.head(path, 1048576) != payload:
    raise IOError("Manifest verification failed")
receipt["hash"] = _hash(payload)
notebookutils.notebook.exit(_json(receipt))`;

/** Build the preview and deployed IPYNB from the same immutable selection. */
export function notebook(book: Deployment, planId: string, workspaceId: string): Cell[] {
  validateSelection(book);
  validateGeneration(book);
  if (!uuid.test(workspaceId) || !uuid.test(planId)) throw new Error('Invalid Fabric context.');
  const d = book.destination;
  const portable = book.generator === '0.7.0';
  const root =
    `abfss://${d.container}@${d.account}.dfs.core.windows.net/` +
    manifestPath(d, planId, planId).split('/').slice(0, -2).join('/');
  let restore = null;
  if (book.restore) {
    const { target, point, digest, attempt } = book.restore;
    checkTarget({ workspaceId }, target);
    if (!uuid.test(point) || !uuid.test(attempt) || !/^[a-f\d]{64}$/.test(digest))
      throw new Error('Invalid recovery point.');
    const dest = `abfss://${target.workspace.id}@onelake.dfs.fabric.microsoft.com/${target.lake.id}`;
    const paths = recoveryPaths(book.sources, target, exerciseId(book.restore));
    const destinations = portable ? paths : paths.map((path) => `${dest}/${path}`);
    restore = {
      workspace: target.workspace.id,
      ...(portable ? { lakehouse: target.lake.id } : {}),
      point,
      digest,
      attempt,
      destinations,
      ...(book.generator
        ? { resume: book.restore.resume ?? null, confirmedAt: book.restore.confirmedAt }
        : {}),
    };
  }
  const named = book.layout === 'named';
  const paths = backupPaths(book);
  const spec = {
    plan: planId,
    workspace: workspaceId,
    root,
    signature: book.signature,
    ...(portable ? { generator: book.generator } : {}),
    restore,
    ...(book.generator ? { retry: book.retry ?? null } : {}),
    sources: book.sources.map((s, i) => ({
      source: keyOf(s),
      ...(portable ? { lakehouseName: s.lake.name } : {}),
      kind: s.kind,
      ...(named || book.generator ? { backupPath: paths[i] } : {}),
    })),
  };
  const encoded = JSON.stringify(spec, null, 2).replaceAll('"""', '\\u0022\\u0022\\u0022');
  const code = `import json, uuid, hashlib\nfrom datetime import datetime, timezone\nfrom delta.tables import DeltaTable\nimport notebookutils\n\njvm = spark._jvm\nconf = spark._jsc.hadoopConfiguration()\nPLAN = json.loads(r"""${encoded}""")`;
  if (book.generator) {
    const cells = journalCells(book, code, `${io}\n\n${copyAndCompare}`, recordPaths);
    if (portable && !book.restore) {
      // Archive clean transfer cells, without outputs, user-added cells or a recursive copy of the publisher.
      const reference = ipynb(cells);
      const last = cells[cells.length - 1];
      const exit = last.code.lastIndexOf('notebookutils.notebook.exit(');
      if (exit < 0) throw new Error('The notebook has no receipt exit.');
      last.code = [
        last.code.slice(0, exit),
        recoveryDocuments,
        captureMetadata,
        `_publish_recovery(PLAN, receipt, "${reference}")`,
        last.code.slice(exit),
      ]
        .join('\n')
        .replaceAll('\r\n', '\n');
    }
    return cells;
  }
  return [
    { title: 'Imports & configuration', code },
    {
      title: 'File inventory and integrity checks',
      code: `${io}\n\n${legacyInventory}\n\n${copyAndCompare}`,
    },
    {
      title: restore ? 'Recheck the recovery point' : 'Prepare a unique recovery point',
      code: prepare(named),
    },
    { title: restore ? 'Restore to an isolated target' : 'Copy and read back', code: transfer },
    { title: 'Write the manifest and report', code: named && !restore ? recordPaths + finish : finish },
  ];
}

export function base64(text: string) {
  const bytes = new TextEncoder().encode(text);
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}

export function ipynb(cells: Cell[]) {
  return base64(
    JSON.stringify({
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        kernelspec: { name: 'synapse_pyspark', display_name: 'Synapse PySpark', language: 'python' },
        language_info: { name: 'python' },
      },
      cells: cells.map(({ title, code }, i) => ({
        cell_type: 'code',
        id: `pra-${i}`,
        metadata: { name: title },
        execution_count: null,
        outputs: [],
        source: code.split('\n').map((l) => l + '\n'),
      })),
    })
  );
}
