import type { ExecutionQuery } from '../types';

export function executionQuery(input: Record<string, unknown>): ExecutionQuery {
  const result: ExecutionQuery = {};
  for (const key of ['status', 'jobId', 'planId', 'workspaceId', 'notebookId', 'search'] as const) {
    const value = input[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 200) throw new Error(`Invalid ${key}`);
    result[key] = value.trim();
  }
  for (const key of ['from', 'until'] as const) {
    const value = input[key];
    if (!value) continue;
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value) ||
      !Number.isFinite(Date.parse(value))
    )
      throw new Error(`Invalid UTC bound: ${key}`);
    const day = value.slice(0, 10);
    if (new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day)
      throw new Error(`Invalid calendar date: ${key}`);
    result[key] = new Date(value).toISOString();
  }
  if (result.from && result.until && result.from >= result.until) throw new Error('End must follow start');
  for (const key of ['limit', 'offset'] as const) {
    if (input[key] === undefined) continue;
    const n = Number(input[key]);
    if (
      typeof input[key] !== 'string' ||
      !Number.isSafeInteger(n) ||
      n < 0 ||
      (key === 'limit' && (n < 1 || n > 500))
    )
      throw new Error(`Invalid ${key}`);
    result[key] = n;
  }
  return result;
}

export function executionFilter(options: ExecutionQuery = {}) {
  const conditions: string[] = [];
  const parameters: { name: string; value: string | number }[] = [];
  for (const key of ['jobId', 'workspaceId', 'notebookId', 'planId', 'status'] as const) {
    const value = options[key];
    if (!value) continue;
    if (key === 'status' && value === 'failed')
      conditions.push('(c.status = @status OR c.integrity = @status)');
    else if (key === 'status' && value === 'unverified')
      conditions.push(
        "(c.status = 'unknown' OR (c.status = 'completed' AND (NOT IS_DEFINED(c.integrity) OR c.integrity = @status)))"
      );
    else
      conditions.push(
        `c.${key === 'status' && ['verified', 'partial'].includes(value) ? 'integrity' : key} = @${key}`
      );
    parameters.push({ name: `@${key}`, value });
  }
  for (const key of ['from', 'until', 'search'] as const) {
    const value = options[key];
    if (!value) continue;
    conditions.push(
      key === 'search'
        ? '(CONTAINS(c.notebookName, @search, true) OR c.id = @search OR c.fabricJobInstanceId = @search OR c.notebookId = @search)'
        : `c.startedAt ${key === 'from' ? '>=' : '<'} @${key}`
    );
    parameters.push({ name: `@${key}`, value });
  }
  return { where: conditions.length ? ' WHERE ' + conditions.join(' AND ') : '', parameters };
}
