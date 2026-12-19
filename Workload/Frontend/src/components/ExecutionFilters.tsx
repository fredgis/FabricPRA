import { Button, Field, Input, Select } from '@fluentui/react-components';
import { FilterDismissRegular, FilterRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import type { Status } from '../types';
import { states } from './common';
import { choices, initialHistory, type HistoryFilters } from './executionHistory';

export default function ExecutionFilters({
  start,
  end,
  invalid,
  filtered,
  count,
}: {
  start: string;
  end: string;
  invalid: boolean;
  filtered: boolean;
  count: number;
}) {
  const { plan, gateway, history, setHistory } = useEditor();
  const t = useWords();
  const { workspaces, sources } = choices(plan, gateway.context.workspace);
  const change = (patch: Partial<HistoryFilters>) =>
    setHistory((current) => ({ ...current, page: 1, ...patch }));
  const name = t('Notebook, source or ID');
  const range = history.start === undefined ? 'week' : !start && !end ? 'all' : 'custom';
  const more = [history.dataDate, history.source, history.exercise, history.integrity].filter(Boolean).length;
  const options = (Object.keys(states) as Status[]).map((k) => (
    <option key={k} value={k}>
      {t(states[k])}
    </option>
  ));
  return (
    <>
      <div className="toolbar" role="group" aria-label={t('Execution filters')}>
        <Button
          appearance={more ? 'secondary' : 'subtle'}
          aria-expanded={history.expanded}
          aria-controls="more-filters"
          icon={<FilterRegular />}
          aria-label={t('More filters')}
          title={t('More filters')}
          onClick={() => change({ expanded: !history.expanded, page: history.page })}
        >
          {more || undefined}
        </Button>
        <Field label={t('Status')}>
          <Select
            aria-label={t('Filter by status')}
            value={history.status}
            onChange={(_, d) => change({ status: d.value })}
          >
            <option value="">{t('All')}</option>
            {options}
          </Select>
        </Field>
        <Field label={t('Workspace')}>
          <Select
            className="workspace-filter"
            aria-label={t('Filter by workspace')}
            value={history.workspace}
            onChange={(_, d) => change({ workspace: d.value })}
          >
            <option value="">{t('All workspaces')}</option>
            {Array.from(workspaces, ([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('From')}>
          <Input type="date" value={start} onChange={(_, d) => change({ start: d.value, end })} />
        </Field>
        <Field label={t('To')}>
          <Input
            type="date"
            value={end}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'dates' : undefined}
            onChange={(_, d) => change({ start, end: d.value })}
          />
        </Field>
        <Field label={t('Notebook / Job')}>
          <Input
            type="search"
            aria-label={name}
            placeholder={t('Search')}
            value={history.query}
            onChange={(_, d) => change({ query: d.value })}
          />
        </Field>
        {filtered ? (
          <Button
            appearance="subtle"
            icon={<FilterDismissRegular />}
            onClick={() => setHistory({ ...initialHistory, pageSize: history.pageSize })}
          >
            {t('Clear')}
          </Button>
        ) : null}
        <span className="result-count" role="status">
          {count} {t('results')}
          {range === 'week'
            ? ` ${t('in the last 7 days')}`
            : ` · ${history.dataDate ? t('Data date') : t('Start')} (UTC)`}
        </span>
      </div>
      <div className="advanced-filters" id="more-filters" hidden={!history.expanded}>
        <Field label={t('Period')}>
          <Select
            value={range}
            onChange={(_, { value }) =>
              change(
                value === 'week'
                  ? { start: undefined, end: undefined }
                  : value === 'all'
                    ? { start: '', end: '' }
                    : { start, end }
              )
            }
          >
            <option value="week">{t('Last 7 days')}</option>
            <option value="all">{t('All dates')}</option>
            <option value="custom">{t('Custom')}</option>
          </Select>
        </Field>
        <Field label={t('Date basis')}>
          <Select
            value={history.dataDate ? 'data' : 'started'}
            onChange={(_, d) => change({ dataDate: d.value === 'data' })}
          >
            <option value="started">{t('Run start')} (UTC)</option>
            <option value="data">{t('Data date')} (UTC)</option>
          </Select>
        </Field>
        <Field label="Source">
          <Select value={history.source} onChange={(_, d) => change({ source: d.value })}>
            <option value="">{t('All sources')}</option>
            {Array.from(sources, ([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Integrity')}>
          <Select value={history.integrity} onChange={(_, d) => change({ integrity: d.value })}>
            <option value="">{t('All checks')}</option>
            <option value="verified">{t(states.verified)}</option>
            <option value="partial">{t(states.partial)}</option>
            <option value="failed">{t('Failed checks')}</option>
            <option value="missing">{t('No receipt')}</option>
          </Select>
        </Field>
        <Field label={t('Last exercise')}>
          <Select value={history.exercise} onChange={(_, d) => change({ exercise: d.value })}>
            <option value="">{t('All attempts')}</option>
            <option value="none">{t('No recorded exercise')}</option>
            {options}
          </Select>
        </Field>
        {history.dataDate || history.exercise ? (
          <small>
            {t(
              'Data dates require a backup receipt. Last exercise matches verified copies across all dates and workspaces.'
            )}
          </small>
        ) : null}
      </div>
      {invalid ? (
        <p className="problem" id="dates" role="alert">
          {t('End must not precede start.')}
        </p>
      ) : null}
    </>
  );
}
