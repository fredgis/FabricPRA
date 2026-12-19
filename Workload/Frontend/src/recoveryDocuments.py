"""Build the same portable files in a running notebook and when annotating an older point."""

import hashlib
import json
import re
from datetime import datetime, timezone


def _fields(source, keys):
    return {key: source[key] for key in keys if key in source}


def _label(value):
    return ' '.join(str(value).splitlines()).strip()


def recovery_files(spec, receipt, workspace, notebook, plan, schedules, notebook_text, captured_at,
                   *, origin='backup', warnings=(), execution=None, recheck=None):
    if (receipt['plan'] != spec['plan'] or receipt['signature'] != spec['signature'] or
            receipt['operation'] != 'backup' or not spec['sources'] or
            len(receipt['checks']) != len(spec['sources'])):
        raise ValueError('The recovery map and receipt do not describe the same backup')
    objects = []
    for i, (source, check) in enumerate(zip(spec['sources'], receipt['checks'])):
        lake, path = source['source'].split('/', 1)
        relative = source.get('backupPath', 'data/' + str(i))
        if check['source'] != source['source'] or check.get('backupPath', relative) != relative:
            raise ValueError('The recovery path does not match the recorded source')
        parts = path.split('/')
        item = dict(index=i, lakehouseId=lake, lakehouseName=source['lakehouseName'],
                    sourcePath=path, backupPath=relative, name=parts[-1], kind=source['kind'],
                    schema=parts[1] if source['kind'] == 'delta' and len(parts) == 3 else None)
        item.update(_fields(check, ('files', 'verified', 'bytes', 'omitted', 'errors', 'version',
                                    'ok', 'reason', 'digest', 'fingerprint', 'journal', 'checkedAt')))
        objects.append(item)
    ok = all(c['ok'] and c['files'] and c['verified'] == c['files'] and not c.get('errors')
             and not c.get('omitted') and c.get('digest') for c in objects)
    status = 'verified' if ok else 'partial' if any(c['verified'] for c in objects) else 'failed'
    point = receipt['point']
    folder = spec['plan'] + '/' + point
    when = datetime.fromisoformat(receipt['asOf'].replace('Z', '+00:00')).astimezone(timezone.utc)
    plan_info = _fields(plan, ('name', 'revision', 'schema', 'rpo', 'rto', 'maxExerciseDays', 'evidenceRetentionDays'))
    plan_info['id'] = spec['plan']
    book = _fields(notebook, ('id', 'name'))
    book.update(signature=spec['signature'], generator=spec['generator'],
                sha256=hashlib.sha256(notebook_text.encode('utf-8')).hexdigest())
    rules = {r['remoteId']: r for r in plan.get('rules', []) if r.get('remoteId') and r.get('notebookId') == book['id']}
    triggers = []
    for schedule in schedules:
        rule = rules.get(schedule['id'], {})
        config = _fields(schedule['configuration'], ('type', 'interval', 'times', 'weekdays', 'localTimeZoneId',
                                                      'startDateTime', 'endDateTime'))
        triggers.append(dict(id=schedule['id'], name=rule.get('name'), enabled=schedule['enabled'],
                             ruleId=rule.get('id'), configuration=config))
    result = dict(format='fabricpra/recovery/1', origin=origin, capturedAt=captured_at, status=status,
                  asOf=receipt['asOf'], point=point, manifestSha256=receipt['hash'],
                  workspace=dict(id=spec['workspace'], name=workspace), plan=plan_info,
                  notebook=book, schedules=triggers, objects=objects, metadataWarnings=list(warnings),
                  location=spec['root'] + '/' + point, executionId=execution)
    if spec.get('retry'):
        result['retryOf'] = spec['retry']['point']
    if recheck:
        if recheck['manifestSha256'] != receipt['hash'] or recheck['point'] != point:
            raise ValueError('The independent check belongs to another backup')
        result['independentCheck'] = recheck
    label = _label(book['name'])
    summary = [f"{status.upper()}  |  {when:%Y-%m-%d %H:%M:%S} UTC  |  {label}",
               f"Workspace: {_label(workspace)} ({spec['workspace']})",
               f"Plan: {_label(plan_info.get('name') or spec['plan'])} ({spec['plan']})",
               f"Notebook: {label} ({book['id']})", f'Point: {point}',
               f"Data: {result['location']}", f'Open: {folder}/RECOVERY.txt (relative to fabricpra/)',
               f"Manifest SHA-256: {receipt['hash']}",
               f"Sources verified: {sum(1 for c in objects if c['ok'])}/{len(objects)}"]
    if not ok:
        summary.append('INCOMPLETE: do not treat this as a verified point. Prefer an earlier verified copy.')
    if recheck:
        summary.append('Independent read-back: ' + _label(recheck['note']))
    if origin != 'backup':
        summary.append('Historical point. Names and schedules reflect the inventory at ' + captured_at + ', not necessarily the original run.')
    summary.extend('Metadata warning: ' + _label(message) for message in warnings)
    guide = summary + ['', 'MANUAL RECOVERY',
        '1. Preserve this point. Check manifest.json against the SHA-256 above and a trusted copy of the receipt.',
        '2. Use a separate recovery workspace with access to this container. Create the listed lakehouses and schemas.',
        '3. For files and folders copy the entire stored path to its original relative path. Never merge a live checkpoint.',
        '4. Read each table as Delta, including _delta_log. Write to a new table. The recorded source version is not the snapshot version.',
        '5. Check file counts, lengths, SHA-256 and Delta schema and rows before switching users. Do not overwrite originals.',
        '6. Review notebook.ipynb as backup code, not a restore script. Rebind IDs, paths and permissions before reuse.',
        '7. Recreate schedules disabled. Check the time zone and run identity before enabling them.',
        'See recovery.json for the source IDs, versioned mapping and schedule settings. No FabricPRA installation is needed.',
        '', 'STORED PATH  ->  ORIGINAL LAKEHOUSE / PATH']
    for obj in objects:
        status_text = 'OK' if obj['ok'] else 'INCOMPLETE'
        delta = ' | Delta v' + str(obj['version']) if 'version' in obj else ''
        guide.append(f"[{status_text}] {_label(obj['backupPath'])}  ->  {_label(obj['lakehouseName'])} / {_label(obj['sourcePath'])} | {obj['verified']}/{obj['files']} files{delta}")
    guide += ['', 'SCHEDULES AT METADATA CAPTURE']
    guide.extend(json.dumps(rule, ensure_ascii=False, sort_keys=True) for rule in triggers)
    if not triggers:
        guide.append('No schedules recorded. Check metadata warnings above.')
    def slug(text):
        return re.sub(r'[^A-Za-z0-9_.-]+', '_', text).strip('._-')[:60] or 'backup'
    key = f"{when:%Y-%m-%d_%H-%M-%SZ}__{status.upper()}__{slug(workspace)}__{slug(plan_info.get('name') or spec['plan'])}__{slug(label)}__{point}.txt"
    return {folder + '/notebook.ipynb': notebook_text,
            folder + '/recovery.json': json.dumps(result, indent=2, sort_keys=True, ensure_ascii=False) + '\n',
            folder + '/RECOVERY.txt': '\n'.join(guide) + '\n',
            'catalog/' + key: '\n'.join(summary) + '\n'}
