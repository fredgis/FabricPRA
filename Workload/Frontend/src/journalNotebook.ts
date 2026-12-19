import type { Cell, Deployment } from './types';

export function journalCells(book: Deployment, code: string, io: string, recordPaths: string): Cell[] {
  const portable = book.generator === '0.7.0';
  return [
    { title: 'Imports & configuration', code },
    {
      title: 'Inventories, Delta support and object journals',
      code: `${io}\n\n${helpers(book.generator !== '0.4.0', portable)}`,
    },
    {
      title: book.restore ? 'Check the recovery point and isolation' : 'Pin the recovery point',
      code: prepare(portable),
    },
    { title: 'Transfer and verify each object', code: transfer(portable) },
    { title: 'Write the manifest and report', code: book.restore ? finish : recordPaths + finish },
  ];
}

const legacyProtocol = String.raw`    if (details.get("format") != "delta" or details.get("minReaderVersion") != 1 or
            details.get("minWriterVersion") not in (1, 2) or
            props.get("delta.columnMapping.mode", "none") != "none" or
            any(name.startswith(("delta.constraints.", "delta.feature.")) for name in props) or
            any(str(props.get(name)).lower() == "true" for name in ("delta.enableDeletionVectors", "delta.enableChangeDataFeed"))):`;

// Fabric enables deletion vectors on new OneLake tables. Spark materializes the pinned logical rows.
const nativeProtocol = String.raw`    reader, writer = details.get("minReaderVersion"), details.get("minWriterVersion")
    features = set(details.get("tableFeatures") or [])
    vectors = str(props.get("delta.enableDeletionVectors")).lower() == "true"
    classic = reader == 1 and writer in (1, 2) and not vectors
    native = (reader, writer) == (3, 7) and vectors and "deletionVectors" in features
    if (details.get("format") != "delta" or not (classic or native) or
            not features.issubset({"deletionVectors", "appendOnly", "invariants"}) or
            props.get("delta.columnMapping.mode", "none") != "none" or
            any(name.startswith(("delta.constraints.", "delta.feature.")) for name in props) or
            str(props.get("delta.enableChangeDataFeed")).lower() == "true"):`;

const streamEvidence = String.raw`def _read_text(uri, limit):
    fs, path = _fs(uri)
    before = fs.getFileStatus(path)
    length = before.getLen()
    if length > limit:
        raise ValueError("Evidence exceeds its size limit")
    # A preview can stop at 100 KiB even when a larger byte count was requested.
    stream = fs.open(path)
    try:
        text = jvm.org.apache.commons.io.IOUtils.toString(stream, "UTF-8")
    finally:
        stream.close()
    after = fs.getFileStatus(path)
    if len(text.encode("utf-8")) != length or length != after.getLen() or _tag(before) != _tag(after):
        raise IOError("Incomplete or changed evidence")
    return text

def _write_text(uri, text, limit=16777216):
    data = text.encode("utf-8")
    if len(data) > limit:
        raise ValueError("Evidence exceeds its size limit")
    fs, path = _fs(uri)
    fs.mkdirs(path.getParent())
    stream = fs.create(path, False)
    try:
        stream.write(bytearray(data))
    finally:
        stream.close()
    if _read_text(uri, limit) != text:
        raise IOError("Evidence read-back mismatch")
    return _hash(text)

def _write(path, value):
    return _write_text(path, _json(value), 1048576 if path.endswith("/manifest.json") else 16777216)`;

const helpers = (native: boolean, portable: boolean) => String.raw`class EmptyInventory(Exception): pass
class UnsupportedDelta(Exception): pass

def _now():
    return datetime.now(timezone.utc).isoformat()

def _exists(uri):
    fs, path = _fs(uri)
    return fs.exists(path)

def _tag(status):
    # Some Hadoop clients expose no strong ETag. Those results cannot be deleted by the editor.
    try:
        value = status.getEtag()
        tag = str(value).strip('"') if value else ""
        return tag if tag and tag.isascii() and all(c.isalnum() or c in "_.:-" for c in tag) else None
    except Exception:
        return None

def _inventory(uri, *, restored_delta=False):
    fs, path = _fs(uri)
    prefix = path.toUri().getPath().rstrip("/")
    rows = []
    listing = fs.listFiles(path, True)
    while listing.hasNext():
        filename = listing.next().getPath()
        absolute = filename.toUri().getPath()
        relative = absolute[len(prefix):]
        if absolute != prefix and (not absolute.startswith(prefix + "/") or
                any(p in ("", ".", "..") for p in relative[1:].split("/")) or
                any(c in relative for c in "\\%?#")):
            raise ValueError("Unexpected inventory path")
        if restored_delta and relative.startswith("/metadata/"):
            continue
        before = fs.getFileStatus(filename)
        stream = fs.open(filename)
        try:
            checksum = jvm.org.apache.commons.codec.digest.DigestUtils.sha256Hex(stream)
        finally:
            stream.close()
        after = fs.getFileStatus(filename)
        if before.getLen() != after.getLen() or _tag(before) != _tag(after):
            raise IOError("Object changed during verification")
        rows.append([relative, after.getLen(), checksum, _tag(after)])
    if not rows:
        raise EmptyInventory()
    if len(set(r[0] for r in rows)) != len(rows):
        raise ValueError("Duplicate inventory entry")
    return sorted(rows)

def _fingerprint(rows):
    return _hash(_json([r[:3] for r in rows]))

def _delta(uri, version=None, *, snapshot=False):
    table = DeltaTable.forPath(spark, uri)
    latest = table.history(1).select("version").first()[0]
    details = table.detail().first().asDict()
    props = details.get("properties") or {}
${native ? nativeProtocol : legacyProtocol}
        raise UnsupportedDelta("Unsupported Delta protocol, features or constraints")
    if snapshot and latest != 0:
        raise ValueError("Expected a standalone version 0 snapshot")
    selected = latest if version is None else version
    if selected > latest or not _exists(uri + "/_delta_log/%020d.json" % selected):
        raise ValueError("Required Delta log is not available")
    frame = spark.read.format("delta").option("versionAsOf", selected).load(uri)
    if any("map<" in t or "void" == t for _, t in frame.dtypes):
        raise UnsupportedDelta("Unsupported Delta map or void type")
    return frame, selected, details.get("partitionColumns") or []

${
  portable
    ? streamEvidence
    : String.raw`def _write(path, value):
    text = _json(value)
    if len(text) > 1048576:
        raise ValueError("Evidence exceeds the one MiB limit")
    notebookutils.fs.mkdirs(path.rsplit("/", 1)[0])
    if notebookutils.fs.put(path, text, False) is False or notebookutils.fs.head(path, 1048576) != text:
        raise IOError("Evidence write or read-back failed")
    return _hash(text)`
}

def _journal(i, item, rows, failed=False):
    return dict(format="fabricpra/journal/1", plan=PLAN["plan"], exercise=exercise,
                source=item["source"], input=failed, files=rows,
                backup=restore["digest"] if restore else None,
                target=restore["destinations"][i] if restore else item["backupPath"])

def _journal_path(i):
    return PLAN["root"] + "/" + exercise + "/journal/" + str(i) + ".json"`;

const prepare = (portable: boolean) => String.raw`started = _now()
restore = PLAN["restore"]
retry = PLAN["retry"]
resume = restore and restore["resume"]
point = restore["attempt"] if restore else str(uuid.uuid4())
exercise = resume["exercise"] if resume else point
root = PLAN["root"] + "/" + point
tasks = []
checks = []
pinned = {}
prior = restore or retry${
  portable
    ? String.raw`
onelake = notebookutils.conf.get("trident.onelake.endpoint").removeprefix("https://").rstrip("/")
if restore:
    target_root = "abfss://" + restore["workspace"] + "@" + onelake + "/" + restore["lakehouse"] + "/"
    restore["destinations"] = [target_root + path for path in restore["destinations"]]`
    : ''
}
if prior:
    if restore and (not restore.get("confirmedAt") or restore["workspace"].lower() == PLAN["workspace"].lower()):
        raise ValueError("A confirmed isolated target is required")
    origin = PLAN["root"] + "/" + prior["point"]
    manifest = ${portable ? '_read_text' : 'notebookutils.fs.head'}(origin + "/manifest.json", 1048576)
    if _hash(manifest) != prior["digest"]:
        raise ValueError("Manifest changed")
    original = json.loads(manifest)
    if (original["operation"] != "backup" or original["plan"] != PLAN["plan"] or original["point"] != prior["point"] or
            len(original["checks"]) != len(PLAN["sources"]) or (retry and original["signature"] != retry["signature"])):
        raise ValueError("Recovery point mismatch")
    if original.get("expiresAt") and datetime.fromisoformat(original["expiresAt"].replace("Z", "+00:00")) <= datetime.now(timezone.utc):
        raise ValueError("Expired recovery point")
    started = original["asOf"]

for i, item in enumerate(PLAN["sources"]):
    delta = item["kind"] == "delta"
    suffix = "/" + item["backupPath"]
    src = "abfss://" + PLAN["workspace"] + "@${portable ? '" + onelake + "' : 'onelake.dfs.fabric.microsoft.com'}/" + item["source"]
    dst = root + suffix
    if prior:
        ref = original["checks"][i]
        if ref["source"] != item["source"] or ref.get("backupPath", item["backupPath"]) != item["backupPath"]:
            raise ValueError("Source mapping changed")
        recorded = None
        if ref.get("journal"):
            text = ${portable ? '_read_text' : 'notebookutils.fs.head'}(origin + "/journal/" + str(i) + ".json", ${portable ? 16777216 : 1048576})
            if _hash(text) != ref["journal"]:
                raise ValueError("Backup object journal changed")
            recorded = json.loads(text)["files"]
        if ref["ok"]:
            src = origin + suffix
            objects = _inventory(src)
            if _fingerprint(objects) != ref["digest"] or (recorded is not None and recorded != objects):
                raise ValueError("Incomplete or modified backup")
            if delta:
                pinned[i] = _delta(src, snapshot=True)
        elif restore or not ref.get("retryable"):
            raise ValueError("A new full backup is required")
        elif delta:
            pinned[i] = _delta(src, ref["version"])
            pinned[i][0].count()
        else:
            objects = _inventory(src)
            if _fingerprint(objects) != ref["fingerprint"] or recorded != objects:
                raise ValueError("Source changed; start a new full backup")
    if restore:
        dst = restore["destinations"][i]
        checkpoint = resume and resume["checkpoints"][i]
        if checkpoint:
            text = ${portable ? '_read_text' : 'notebookutils.fs.head'}(_journal_path(i), ${portable ? 16777216 : 1048576})
            data = _inventory(dst, restored_delta=delta)
            if _hash(text) != checkpoint or text != _json(_journal(i, item, data)):
                raise ValueError("Changed or unauthorized recovery output")
            if delta:
                _verify_delta(pinned[i][0], _delta(dst, snapshot=True)[0])
            elif _fingerprint(data) != ref["digest"]:
                raise ValueError("Recovery output does not match the backup")
        elif _exists(dst) or _exists(_journal_path(i)):
            raise FileExistsError("Unjournaled recovery target; start a new simulation")
    tasks.append((item, src, dst))`;

const transfer = (portable: boolean) => String.raw`if _exists(root):
    raise FileExistsError("Refusing to reuse a point or attempt")

for i, (item, src, dst) in enumerate(tasks):
    ref = original["checks"][i] if prior else None
    checkpoint = resume and resume["checkpoints"][i]
    reuse = bool(retry and ref["ok"])
    check = dict(source=item["source"], files=0, verified=0, bytes=0, errors=0, omitted=0, ok=False, reused=bool(checkpoint or reuse))
    stage = "Read source"
    expected = None
    try:
        if not checkpoint and _exists(dst):
            raise FileExistsError("Refusing to overwrite a target")
        if item["kind"] == "delta":
            stage = "Read pinned Delta log and data"
            frame, version, partitions = pinned[i] if i in pinned else _delta(src)
            check["version"] = ref["version"] if reuse or restore else version
            stage = "Materialize Delta snapshot"
            if reuse:
                _copy(src, dst)
            elif not checkpoint:
                writer = frame.write.format("delta").mode("errorifexists")
                if partitions:
                    writer = writer.partitionBy(*partitions)
                writer.save(dst)
            stage = "Compare Delta version, schema and rows"
            actual = _delta(dst, snapshot=True)[0]
            if frame.schema != actual.schema:
                raise ValueError("Schema changed")
            _verify_delta(frame, actual)
            data = _inventory(dst, restored_delta=bool(restore))
            if reuse or restore:
                if _fingerprint(_inventory(src)) != ref["digest"] or (reuse and _fingerprint(data) != ref["digest"]):
                    raise ValueError("Delta inventory changed")
            check.update(files=len(data), verified=len(data), bytes=sum(row[1] for row in data))
        else:
            expected = _inventory(src)
            check.update(files=len(expected), fingerprint=_fingerprint(expected))
            if prior and check["fingerprint"] != (ref["digest"] if ref["ok"] else ref["fingerprint"]):
                raise ValueError("Version changed")
            stage = "Copy files"
            saved = {}
            if retry and not reuse:
                previous = origin + "/" + item["backupPath"]
                if _exists(previous):
                    try:
                        saved = {r[0]: r[:3] for r in _inventory(previous)}
                    except EmptyInventory:
                        pass
            if not checkpoint:
                for row in expected:
                    rel = row[0]
                    base = previous if saved.get(rel) == row[:3] else src
                    try:
                        _copy(base + rel, dst + rel)
                    except Exception:
                        check["errors"] += 1
            stage = "Verify file inventory"
            try:
                data = _inventory(dst) if _exists(dst) else []
            except EmptyInventory:
                data = []
            found = {r[0]: r[:3] for r in data}
            matched = [r for r in expected if found.get(r[0]) == r[:3]]
            check.update(verified=len(matched), bytes=sum(row[1] for row in matched),
                         omitted=sum(1 for row in expected if row[0] not in found))
            if len(matched) != len(data):
                check["errors"] += 1
            stage = "Detect source mutation"
            if expected != _inventory(src):
                expected = None
                raise ValueError("Source changed during copy")
            if check["errors"] or check["omitted"]:
                check["reason"] = "File inventory changed or transfer incomplete"
        if not check["errors"] and not check["omitted"]:
            stage = "Verify object journal"
            record = _journal(i, item, data)
            if checkpoint and _hash(_json(record)) != checkpoint:
                raise ValueError("Recovered file version changed")
            journal = checkpoint or _write(_journal_path(i), record)
            check.update(ok=True, digest=_fingerprint(data), journal=journal)
    except EmptyInventory:
        check.update(omitted=1, reason="Empty inventory: no files verified")
    except UnsupportedDelta as exc:
        check.update(errors=1, reason=str(exc), retryable=False)
    except Exception as exc:
        check["errors"] += 1
        check["reason"] = stage + ": " + type(exc).__name__
    if not restore and not check["ok"] and not reuse${portable ? ' and stage != "Verify object journal"' : ''}:
        if expected:
            try:
                check["journal"] = _write(_journal_path(i), _journal(i, item, expected, True))
                check["retryable"] = True
            except Exception:
                ${
                  portable
                    ? `check["errors"] = max(1, check["errors"])
                check["reason"] = check.get("reason", "Transfer incomplete") + "; source journal unavailable"`
                    : `check["errors"] += 1
                check["reason"] = "Source journal unavailable; run a new full backup"`
                }
        elif "version" in check:
            check.setdefault("retryable", True)
    check["checkedAt"] = _now()
    checks.append(check)
    print(item["source"], check["verified"], "/", check["files"], "errors", check["errors"], "omitted", check["omitted"])`;

const finish = String.raw`totals = {k: sum(c[k] for c in checks) for k in ("files", "verified", "bytes", "errors", "omitted") if all(k in c for c in checks)}
receipt = dict(format="fabricpra/2", operation="test" if restore else "backup", totals=totals,
               plan=PLAN["plan"], point=point, signature=PLAN["signature"], asOf=started, checks=checks)
if restore:
    receipt["confirmedAt"] = restore["confirmedAt"]
receipt["hash"] = _write(root + "/manifest.json", receipt)
notebookutils.notebook.exit(_json(receipt))`;
