import base64
import time


def _capture_metadata(spec, context):
    book = {'id': context['currentNotebookId'], 'name': context['currentNotebookName']}
    plan, schedules, warnings = {}, [], []
    workspace = spec['workspace']
    if context['currentWorkspaceId'] != workspace:
        raise ValueError('The backup is running outside its source workspace')

    # The source map comes from the deployed cells. Missing administrative metadata cannot hide a copy.
    try:
        token = notebookutils.credentials.getToken('pbi')
        import requests

        def call(path, method='GET', params=None):
            response = requests.request(method, 'https://api.fabric.microsoft.com/v1/' + path,
                headers={'Authorization': 'Bearer ' + token, 'x-ms-fabric-skill': 'spark-cli'},
                params=params, json={} if method == 'POST' else None, allow_redirects=False, timeout=15)
            if response.status_code not in (200, 202):
                raise IOError('Metadata unavailable')
            return response
    except Exception:
        return book, plan, schedules, ['Fabric plan settings and schedules were unavailable.']

    items = 'workspaces/' + str(uuid.UUID(workspace)) + '/items/'
    item = items + str(uuid.UUID(spec['plan']))
    try:
        metadata = call(item).json()
        if metadata['id'] != spec['plan'] or metadata['workspaceId'] != workspace:
            raise ValueError('Unexpected plan item')
        plan['name'] = metadata['displayName']
        response = call(item + '/getDefinition', 'POST')
        if response.status_code == 202:
            operation = 'operations/' + str(uuid.UUID(response.headers['x-ms-operation-id']))
            for _ in range(6):
                time.sleep(max(1, min(10, int(response.headers.get('Retry-After', '3')))))
                response = call(operation)
                status = response.json()['status']
                if status == 'Succeeded':
                    response = call(operation + '/result')
                    break
                if status != 'Running' and status != 'NotStarted':
                    raise IOError('Plan read failed')
        part, = [p for p in response.json()['definition']['parts'] if p['path'] == 'fabricpra.json']
        saved = json.loads(base64.b64decode(part['payload'], validate=True))
        if saved['itemId'] != spec['plan'] or saved['workspaceId'] != workspace:
            raise ValueError('Unexpected plan definition')
        plan.update(_fields(saved, ('revision', 'schema', 'rpo', 'rto', 'maxExerciseDays', 'evidenceRetentionDays', 'rules')))
    except Exception:
        warnings.append('Could not read the plan settings. Use the source paths recorded by this notebook.')

    try:
        route = items + str(uuid.UUID(book['id'])) + '/jobs/RunNotebook/schedules'
        params, seen = {}, set()
        while True:
            page = call(route, params=params).json()
            schedules.extend(page['value'])
            more = page.get('continuationToken')
            if not more:
                break
            if more in seen or len(seen) >= 100:
                raise ValueError('Incomplete schedule list')
            seen.add(more)
            params = {'continuationToken': more}
    except Exception:
        schedules = []
        warnings.append('Native schedules could not be read. Confirm them before scheduling another backup.')
    return book, plan, schedules, warnings


def _publish_recovery(spec, receipt, reference):
    context = notebookutils.runtime.context
    book, plan, schedules, warnings = _capture_metadata(spec, context)
    files = recovery_files(spec, receipt, context['currentWorkspaceName'], book, plan, schedules,
                           base64.b64decode(reference).decode('utf-8'), _now(), warnings=warnings)
    base = spec['root'].rsplit('/', 1)[0]
    for path, text in files.items():
        _write_text(base + '/' + path, text)
    for warning in warnings:
        print(warning)
