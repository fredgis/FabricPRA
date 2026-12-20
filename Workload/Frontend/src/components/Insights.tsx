import { useMemo, useRef, useState } from 'react';
import { Button, Input, Select } from '@fluentui/react-components';
import { ProgressBar } from '@fabric-msft/fabric-react';
import {
  ChartMultipleRegular,
  ChevronLeftRegular,
  ChevronRightRegular,
  DismissRegular,
  MapRegular,
  NotebookColor,
  SearchRegular,
  TableRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { count, displayDuration, keyOf, utc } from '../model';
import { sourceLabel, type Backup, type ObjectHistory } from '../insights';
import { bytes, Feedback, State } from './common';
import { SourceIcon } from './OneLakeTreeBrowser';
import { useInsights } from './useInsights';
import {
  backupFilters,
  tableFilters,
  Coverage,
  Durations,
  Outcomes,
  VolumeFlow,
  type Explore,
} from './InsightCharts';
import './insights.css';

function accepts(row: Backup | ObjectHistory, filter: string) {
  if (filter === 'all') return true;
  if ('run' in row) {
    if (filter === 'expired') return row.expired;
    if (filter === 'active') return row.run.status === 'running' || row.run.status === 'queued';
    return row.run.status === filter;
  }
  switch (filter) {
    case 'covered':
      return !!row.latest;
    case 'missing':
      return !row.latest;
    case 'onTime':
      return row.withinRpo === true;
    case 'overdue':
      return row.withinRpo === false;
    case 'tested':
      return !!row.latest?.backup.test;
    case 'untested':
      return !!row.latest && !row.latest.backup.test;
    default:
      return false;
  }
}

function matches(row: Backup | ObjectHistory, q: string) {
  if (!q) return true;
  const has = (s?: string) => !!s?.toLowerCase().includes(q);
  const refers = (b: Backup) =>
    has(b.name) || has(b.run.id) || has(b.run.book.id) || has(b.run.receipt?.point);
  if ('run' in row)
    return (
      refers(row) ||
      row.objects.some(({ source }) => has(source.lake.name) || has(source.path) || has(sourceLabel(source)))
    );
  return (
    has(row.source.lake.name) ||
    has(row.source.path) ||
    has(sourceLabel(row.source)) ||
    row.entries.some((e) => refers(e.backup))
  );
}

function Strip({ colors, label }: { colors: string[]; label: string }) {
  return (
    <span className="ins-strip">
      <span aria-hidden className={colors.length > 24 ? 'ins-dense' : ''}>
        {colors.map((tone, i) => (
          <i className={`ins-tone ${tone}`} key={i} />
        ))}
      </span>
      <small>{label}</small>
    </span>
  );
}

function BackupRow({ item }: { item: Backup }) {
  const { show } = useEditor();
  const t = useWords();
  const { run, objects, name, expired } = item;
  const passed = objects.filter(({ check }) => check?.ok).length;
  const checks = objects.map(({ check }) =>
    !check
      ? run.status === 'running' || run.status === 'queued'
        ? run.status
        : 'unknown'
      : check.ok
        ? 'verified'
        : 'partial'
  );
  return (
    <button
      className="ins-entry"
      onClick={() => show({ kind: 'map', selection: { kind: 'backup', key: item.key } })}
    >
      <span className="ins-name">
        <NotebookColor aria-hidden />
        <span>
          <b>{name}</b>
          <small>{utc(run.started)} UTC</small>
        </span>
      </span>
      {expired ? <b className="attention">{t('Expired')}</b> : <State status={run.status} />}
      <Strip
        colors={checks}
        label={run.receipt ? `${passed}/${objects.length} ${t('objects checked')}` : t('No receipt')}
      />
      <span className="ins-quantity">
        {run.receipt ? bytes(count(run, 'bytes')) : t('N/A')}
        <small>
          {run.receipt
            ? `${count(run, 'verified')}/${count(run, 'files')} ${t('files')}`
            : run.id.slice(0, 8)}
        </small>
      </span>
      <MapRegular className="ins-map-icon" aria-label={t('Backup map')} />
    </button>
  );
}

function TableRow({ item }: { item: ObjectHistory }) {
  const { show } = useEditor();
  const t = useWords();
  const { source, latest, age, withinRpo } = item;
  const cells = item.entries
    .slice(0, 12)
    .reverse()
    .map(({ backup }) => (backup.expired ? 'expired' : backup.run.status));
  const state = !latest
    ? 'No verified copy'
    : withinRpo === undefined
      ? 'Verified'
      : withinRpo
        ? 'Within RPO'
        : 'Over RPO';
  return (
    <button
      className="ins-entry"
      onClick={() => show({ kind: 'map', selection: { kind: 'source', key: keyOf(source) } })}
    >
      <span className="ins-name">
        <SourceIcon kind="delta" />
        <span>
          <b>{sourceLabel(source)}</b>
          <small>{source.lake.name}</small>
        </span>
      </span>
      <b className={withinRpo === false ? 'attention' : latest ? 'ok' : 'ins-muted'}>{t(state)}</b>
      <Strip colors={cells} label={`${item.copies} ${t('usable points')}`} />
      <span className="ins-quantity">
        {age === undefined ? t('N/A') : displayDuration(age, t('en-US'))}
        <small>{latest?.check?.version != null ? `Delta v${latest.check.version}` : t('No version')}</small>
      </span>
      <MapRegular className="ins-map-icon" aria-label={t('Table map')} />
    </button>
  );
}

const size = 10;
export default function Insights() {
  const { inventory, observedAt, loading, busy, refresh, navigate, gateway } = useEditor();
  const { view, incomplete } = useInsights();
  const t = useWords();
  const [mode, choose] = useState<'backup' | 'table'>('backup');
  const [filter, pick] = useState('all');
  const [query, search] = useState('');
  const [page, go] = useState(0);
  const explorer = useRef<HTMLElement>(null);
  const tables = mode === 'table';
  const explore: Explore = (mode, value) => {
    choose(mode);
    pick(value);
    search('');
    go(0);
  };
  const drill: Explore = (mode, value) => {
    explore(mode, value);
    explorer.current?.focus({ preventScroll: true });
    if ((explorer.current?.getBoundingClientRect().top ?? 0) > window.innerHeight * 0.6)
      explorer.current?.scrollIntoView({ block: 'start' });
  };
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (tables ? view.tables : view.backups).filter((row) => accepts(row, filter) && matches(row, q));
  }, [tables, view, filter, query]);
  const pages = Math.ceil(rows.length / size);
  const current = Math.min(page, Math.max(0, pages - 1));
  const start = current * size;
  const label = t(tables ? 'Table maps' : 'Backup maps');
  if (observedAt === undefined && loading)
    return (
      <div role="status" className="loading">
        {t('Reading backup history and table checks...')}
        <ProgressBar />
      </div>
    );
  return (
    <section className="insights" aria-busy={loading}>
      <header className="ins-between ins-title">
        <h2>
          <ChartMultipleRegular aria-hidden />
          {t('Backup health')}
        </h2>
        <span>
          {gateway.context.workspace.name} · {t('All available history')}{' '}
          {observedAt ? `(${utc(new Date(observedAt).toISOString())} UTC)` : ''}
        </span>
      </header>
      {incomplete ? (
        <Feedback>
          {t('History is incomplete. Check access and refresh before exporting maps.')}{' '}
          <Button size="small" disabled={busy || loading} onClick={() => void refresh(true)}>
            {t('Retry')}
          </Button>
        </Feedback>
      ) : null}
      {!view.backups.length && !view.tables.length ? (
        <div className="ins-empty ins-panel">
          <MapRegular aria-hidden />
          <h3>{incomplete ? t('No readable backups') : t('No backup history yet')}</h3>
          {!incomplete ? (
            <>
              <p>{t('Run a backup to map its sources and recovery point.')}</p>
              <Button onClick={() => navigate('Configuration')}>{t('Open configuration')}</Button>
            </>
          ) : null}
        </div>
      ) : (
        <>
          <div className="ins-summary ins-panel">
            <Outcomes view={view} explore={drill} />
            <Durations view={view} />
            <Coverage view={view} explore={drill} />
          </div>
          <div className="ins-exploration">
            <section
              ref={explorer}
              tabIndex={-1}
              className="ins-explorer ins-panel"
              aria-label={t('Recovery maps')}
            >
              <div className="ins-controls">
                <div role="group" aria-label={t('Explore by')}>
                  <Button
                    appearance="subtle"
                    icon={<MapRegular />}
                    aria-pressed={!tables}
                    onClick={() => explore('backup', 'all')}
                  >
                    {t('By backup')}
                  </Button>
                  <Button
                    appearance="subtle"
                    icon={<TableRegular />}
                    aria-pressed={tables}
                    onClick={() => explore('table', 'all')}
                  >
                    {t('By table')}
                  </Button>
                </div>
                <Input
                  type="search"
                  aria-label={t('Search maps')}
                  placeholder={t('Search maps')}
                  contentBefore={<SearchRegular aria-hidden />}
                  value={query}
                  onChange={(_, d) => {
                    search(d.value);
                    go(0);
                  }}
                />
                <Select
                  aria-label={t('Filter maps')}
                  value={filter}
                  onChange={(_, d) => {
                    pick(d.value);
                    go(0);
                  }}
                >
                  {Object.entries(tables ? tableFilters : backupFilters).map(([key, value]) => (
                    <option value={key} key={key}>
                      {t(value)}
                    </option>
                  ))}
                </Select>
                {query || filter !== 'all' ? (
                  <Button
                    icon={<DismissRegular />}
                    appearance="subtle"
                    aria-label={t('Clear search')}
                    title={t('Clear search')}
                    onClick={() => explore(mode, 'all')}
                  />
                ) : null}
              </div>
              <div className="ins-between ins-count">
                <b role="status">
                  {rows.length}{' '}
                  {tables
                    ? t(rows.length === 1 ? 'table' : 'tables')
                    : t(rows.length === 1 ? 'backup' : 'backups')}
                </b>
                <small>
                  {tables
                    ? t('Select a table to trace its backups.')
                    : t('Select a backup to map its objects.')}
                </small>
              </div>
              {rows.length ? (
                <>
                  <div className="ins-entry ins-head" aria-hidden>
                    <span>{tables ? t('Table / Lakehouse') : t('Notebook / Start (UTC)')}</span>
                    <span>{tables ? t('Recovery point') : t('Outcome')}</span>
                    <span>{tables ? t('Recent attempts') : t('Object checks')}</span>
                    <span>{tables ? t('Point age') : t('Volume')}</span>
                  </div>
                  <ul className="ins-rows" aria-label={label}>
                    {rows.slice(start, start + size).map((item) =>
                      'run' in item ? (
                        <li key={item.key}>
                          <BackupRow item={item} />
                        </li>
                      ) : (
                        <li key={keyOf(item.source)}>
                          <TableRow item={item} />
                        </li>
                      )
                    )}
                  </ul>
                  {pages > 1 ? (
                    <div className="ins-pagination">
                      <Button
                        icon={<ChevronLeftRegular />}
                        disabled={!current}
                        aria-label={t('Previous page')}
                        onClick={() => go(current - 1)}
                      />
                      {current + 1} / {pages}
                      <Button
                        icon={<ChevronRightRegular />}
                        disabled={current + 1 >= pages}
                        aria-label={t('Next page')}
                        onClick={() => go(current + 1)}
                      />
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="ins-muted">
                  {tables && !view.tables.length
                    ? t('No Delta tables in the linked backups.')
                    : t('No matching maps')}
                </p>
              )}
            </section>
            <VolumeFlow view={view} />
          </div>
          {inventory.problems.length ? null : (
            <small>{t('Coverage reflects retained Fabric receipts, not a live check of storage.')}</small>
          )}
        </>
      )}
    </section>
  );
}
