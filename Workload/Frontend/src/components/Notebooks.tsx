import { useMemo, useRef, useState } from 'react';
import { Button, Input, Radio, RadioGroup } from '@fluentui/react-components';
import {
  AddRegular,
  CalendarClockColor,
  ChevronLeftRegular,
  ChevronRightRegular,
  CloudColor,
  DatabaseColor,
  HistoryRegular,
  NotebookColor,
  SearchRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { backupPaths, count, currentGenerator, duration, utc } from '../model';
import { notebookPage, pageSize, type CatalogRow } from '../notebookCatalog';
import { canReadBook, canSchedule, observedSchedules, readOnlySchedules } from '../schedules';
import type { Deployment } from '../types';
import { Clock, Feedback, State } from './common';
import {
  NotebookCommands,
  NotebookName,
  NotebookRow,
  NotebookStatus,
  SourceSummary,
  type NotebookEntry,
} from './NotebookRow';
import { CountFilters, RunStrip, UpcomingRuns, useScheduleView } from './ScheduleActivity';
import { ScheduleRows } from './Schedules';
import UnlinkNotebook from './UnlinkNotebook';
import { useNotebookCatalog, useWorkspaceSchedules } from './useNotebookCatalog';

function LinkedSources({ book }: { book: Deployment }) {
  const { writable, busy, dirty, update, editNotebook } = useEditor();
  const t = useWords();
  const paths = book.restore ? [] : backupPaths(book);
  return (
    <>
      {canSchedule(book) && (book.layout !== 'named' || book.generator !== currentGenerator) ? (
        <Feedback>
          {book.layout !== 'named'
            ? t(
                'This notebook still writes numbered folders. Prepare a separate version with the original file and table names. Existing schedules will stay linked here.'
              )
            : t(
                'This notebook uses a previous version. Preparing a new one keeps existing schedules and backups intact.'
              )}{' '}
          {writable ? (
            <Button
              disabled={busy || dirty}
              size="small"
              onClick={() => {
                editNotebook();
                update({ sources: book.sources, destination: book.destination });
              }}
            >
              {t('Prepare new version')}
            </Button>
          ) : null}
        </Feedback>
      ) : null}
      <details className="linked-sources">
        <summary>{t('Source paths and notebook ID')}</summary>
        <code>{book.id}</code>
        {book.sources.map((s, i) => (
          <p key={s.lake.id + s.path}>
            {s.lake.name}/{s.path}
            {paths[i] && paths[i] !== s.path ? (
              <small>
                {' '}
                · {t('ADLS')}: {paths[i]}
              </small>
            ) : null}
          </p>
        ))}
      </details>
    </>
  );
}

function NotebookSchedules({ row, now }: { row: NotebookEntry; now: number }) {
  const { plan, show, inventory, writable, canExecute, busy, dirty, loading } = useEditor();
  const t = useWords();
  const book = row.book;
  const ready = row.scheduleState === 'ready';
  const locked =
    !book || !canExecute || dirty || busy || loading || !ready || !canReadBook(inventory, row.id);
  if (row.scheduleState === 'none') return null;
  return (
    <section>
      <div className="section-title">
        <h3>
          <CalendarClockColor aria-hidden />
          {t('Schedules')}
        </h3>
        {writable && book && row.managed && canSchedule(book) ? (
          <div className="actions">
            {plan.rules.some((r) => r.notebookId !== book.id) ? (
              <Button
                disabled={locked}
                appearance="subtle"
                onClick={() => show({ kind: 'edit', book, assign: true })}
              >
                {t('Assign existing')}
              </Button>
            ) : null}
            <Button icon={<AddRegular />} disabled={locked} onClick={() => show({ kind: 'edit', book })}>
              {t('Schedule')}
            </Button>
          </div>
        ) : null}
      </div>
      {row.scheduleState === 'failed' ? (
        <p className="problem">
          {t('Fabric schedules unavailable.')}
          {row.scheduleError ? ` (${row.scheduleError})` : ''}
          {row.scheduleAt ? ` ${t('Last read')} · ${utc(row.scheduleAt)} UTC` : null}
        </p>
      ) : !ready ? (
        <p role="status" className="hint">
          {t('Reading schedules…')}
        </p>
      ) : null}
      {ready ? <UpcomingRuns rows={row.rules} now={now} /> : null}
      {row.rules.length ? (
        <ScheduleRows rows={row.rules} now={now} readOnly={!row.managed || !book} />
      ) : ready ? (
        <p className="hint">{t('No Fabric schedules for this notebook.')}</p>
      ) : null}
    </section>
  );
}

function Detail({
  row,
  now,
  retry,
  done,
}: {
  row: NotebookEntry;
  now: number;
  retry: () => void;
  done: () => void;
}) {
  const { gateway, busy, loading, show } = useEditor();
  const t = useWords();
  const { book, runs } = row;
  const stale = row.stale || row.scheduleState === 'failed';
  const latest = runs[0];
  const longest = useMemo(() => runs.reduce((max, r) => Math.max(max, duration(r) ?? 0), 1), [runs]);
  return (
    <section className="book-detail pane" aria-label={t('Notebook details')}>
      <div className="view-heading">
        <h2>
          <NotebookName name={row.name} />
        </h2>
        <NotebookCommands row={row} />
      </div>
      {loading && book ? (
        <p role="status">{t('Loading notebook...')}</p>
      ) : stale ? (
        <Feedback error>
          {row.stale ? <NotebookStatus row={row} /> : t('Schedules unavailable.')}{' '}
          {book ? t('The link is preserved.') : null}{' '}
          <Button size="small" disabled={busy} onClick={retry}>
            {t('Retry')}
          </Button>
        </Feedback>
      ) : null}
      {book && row.state === 'missing' ? <UnlinkNotebook book={book} name={row.name} done={done} /> : null}
      {!book || !row.managed ? (
        <Feedback>
          {row.managed
            ? t('PRA notebook outside this plan. Schedules are read-only.')
            : t('External notebook. Manage it in Fabric, not in this plan.')}
        </Feedback>
      ) : null}
      <dl className="book-meta">
        <div>
          <dt>{t('Workspace')}</dt>
          <dd>{book?.restore?.target.workspace.name ?? gateway.context.workspace.name}</dd>
        </div>
        {!book ? (
          <div>
            <dt>{t('Notebook ID')}</dt>
            <dd>{row.id}</dd>
          </div>
        ) : null}
        {row.lastSeen && !row.stale ? (
          <div>
            <dt>{t('Last read')}</dt>
            <dd>
              <time dateTime={row.lastSeen}>{utc(row.lastSeen)} UTC</time>
            </dd>
          </div>
        ) : null}
      </dl>
      {book ? (
        <>
          <dl className="book-facts">
            <div>
              <dt>
                <DatabaseColor aria-hidden /> {t('Sources')} ({book.sources.length})
              </dt>
              <dd>
                <SourceSummary book={book} />
              </dd>
            </div>
            <div>
              <dt>
                {book.restore ? <DatabaseColor aria-hidden /> : <CloudColor aria-hidden />}
                {t('Destination')}
              </dt>
              <dd>
                {book.restore?.target.lake.name ??
                  `${book.destination.account}/${book.destination.container}`}
                {book.restore ? (
                  <small>
                    {t('Schema')}: {book.restore.target.schema}
                  </small>
                ) : book.destination.prefix ? (
                  <small>
                    {t('Folder path')}: {book.destination.prefix}
                  </small>
                ) : null}
              </dd>
            </div>
            {latest ? (
              <div>
                <dt>{row.stale ? t('Last known run') : t('Latest run')}</dt>
                <dd>
                  <State status={latest.status} />
                  <small>
                    <time dateTime={latest.started}>{utc(latest.started)} UTC</time>
                  </small>
                </dd>
              </div>
            ) : null}
          </dl>
          <LinkedSources book={book} />
        </>
      ) : null}
      <NotebookSchedules row={row} now={now} />
      <section>
        <div className="section-title">
          <h3>
            <HistoryRegular aria-hidden />
            {t('Run history')}
          </h3>
          {runs.length ? <small>{t('Oldest to latest')} · UTC</small> : null}
        </div>
        {runs.length ? (
          <>
            <RunStrip runs={runs} stale={row.stale} />
            <div className="history-heading" aria-hidden>
              <span>{t('Status')}</span>
              <span>{t('Started (UTC)')}</span>
              <span>{t('Duration')}</span>
              <span>{t('Verified files')}</span>
            </div>
            <ul className="history">
              {runs.map((r) => {
                const ms = duration(r);
                return (
                  <li key={r.id}>
                    <button disabled={row.stale} onClick={() => show({ kind: 'detail', run: r })}>
                      <State status={r.status} />
                      <time dateTime={r.started}>{utc(r.started)} UTC</time>
                      <span className="run-duration">
                        <Clock run={r} />
                        {ms !== undefined ? (
                          <span
                            aria-hidden
                            className={r.status}
                            style={{ width: `${(ms / longest) * 100}%` }}
                          />
                        ) : null}
                      </span>
                      <span>
                        <span className="file-label">{t('Verified files')}: </span>
                        {r.receipt ? `${count(r, 'verified')}/${count(r, 'files')}` : t('N/A')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="hint">
            {!book
              ? t('This notebook is outside the plan. View its history in Fabric.')
              : loading
                ? t('Reading history…')
                : row.stale
                  ? t('History unavailable.')
                  : t('No execution reported for this notebook.')}
          </p>
        )}
      </section>
    </section>
  );
}

type NotebookFilter = 'all' | 'backup' | 'restore' | 'outside';
const notebookKind = (row: CatalogRow) => (!row.book ? 'outside' : row.book.restore ? 'restore' : 'backup');

function Catalog() {
  const { plan, gateway, inventory, busy, loading, refresh, refreshFailed, navigate } = useEditor();
  const t = useWords();
  const searchBox = useRef<HTMLInputElement>(null);
  const { rows, reading, catalog, selected, select, query, search, all, setAll, retryCatalog } =
    useNotebookCatalog();
  const [kind, setKind] = useState<NotebookFilter>('all');
  const scoped = notebookPage(rows, all, query, selected);
  const counts = { backup: 0, restore: 0, outside: 0 };
  for (const row of scoped.matches) counts[notebookKind(row)]++;
  const { matches, active, visible, start } =
    kind === 'all'
      ? scoped
      : notebookPage(
          scoped.matches.filter((row) => notebookKind(row) === kind),
          true,
          '',
          selected
        );
  const workspace = useWorkspaceSchedules(active);
  const { byBook, now } = useScheduleView();
  const filter = t('Find a notebook');
  const entry = (row: CatalogRow): NotebookEntry => {
    if (row.book)
      return {
        ...row,
        rules: byBook.get(row.id) ?? [],
        scheduleState: row.book.restore
          ? 'none'
          : loading
            ? 'reading'
            : refreshFailed || !observedSchedules(inventory, row.id)
              ? 'failed'
              : 'ready',
      };
    const extra = workspace.cache[row.id];
    const items = !row.stale && extra?.items;
    return {
      ...row,
      rules: items
        ? readOnlySchedules(
            items.map((s) => ({ ...s, notebookId: row.id })),
            now
          )
        : [],
      scheduleState:
        workspace.reading === row.id
          ? 'reading'
          : extra?.failed || row.stale
            ? 'failed'
            : items
              ? 'ready'
              : 'idle',
      scheduleAt: extra?.at,
      scheduleError: extra?.status,
    };
  };
  const retry = (row: CatalogRow) => {
    if (row.book) void refresh();
    else if (row.stale) retryCatalog();
    else if (row.id === active.id) workspace.retrySchedules();
  };
  const renderRow = (row: CatalogRow) => (
    <NotebookRow
      key={row.key}
      row={entry(row)}
      active={active.key === row.key}
      now={now}
      select={() => select(row.key)}
      retry={() => retry(row)}
    />
  );
  const others = visible.filter((row) => !row.book);
  return (
    <div className="split notebook-catalog">
      <section className="master pane">
        <div className="view-heading">
          <h2>{t('Notebooks')}</h2>
          <small>
            {plan.notebooks.length} {t('linked to this plan')}
          </small>
        </div>
        <div className="tree-search">
          <RadioGroup
            layout="horizontal"
            aria-label={t('Notebook scope')}
            value={all ? 'all' : 'pra'}
            onChange={(_, d) => setAll(d.value === 'all')}
          >
            <Radio value="pra" label={t('PRA notebooks')} />
            <Radio value="all" disabled={!gateway.listNotebooks} label={t('All workspace')} />
          </RadioGroup>
          <Input
            ref={searchBox}
            type="search"
            value={query}
            onChange={(_, d) => search(d.value)}
            contentBefore={<SearchRegular aria-hidden />}
            aria-label={filter}
            placeholder={filter}
          />
          <CountFilters<NotebookFilter>
            label="Filter notebooks"
            value={kind}
            onChange={setKind}
            options={[
              { id: 'all', label: 'All', count: scoped.matches.length },
              { id: 'backup', label: 'Backups', count: counts.backup },
              { id: 'restore', label: 'Restore tests', count: counts.restore },
              { id: 'outside', label: 'Outside the plan', count: counts.outside },
            ]}
          />
        </div>
        {reading ? (
          <p className="hint" role="status">
            {t('Reading workspace…')}
          </p>
        ) : catalog.failed ? (
          <Feedback error>
            {t('Workspace listing unavailable.')}
            {catalog.status ? ` (${catalog.status})` : ''}{' '}
            {catalog.at ? `${t('Last read')} · ${utc(catalog.at)} UTC ` : null}
            <Button size="small" disabled={busy} onClick={retryCatalog}>
              {t('Retry listing')}
            </Button>
          </Feedback>
        ) : !gateway.listNotebooks ? (
          <p className="hint">{t('Workspace listing unavailable. Showing plan links.')}</p>
        ) : null}
        {matches.length > pageSize ? (
          <div className="catalog-pages">
            <span role="status">
              {start + 1} {t('to')} {start + visible.length} {t('of')} {matches.length}
            </span>
            <Button
              disabled={!start}
              size="small"
              icon={<ChevronLeftRegular />}
              aria-label={t('Previous notebooks')}
              onClick={() => select(matches[start - pageSize].key)}
            />
            <Button
              disabled={start + pageSize >= matches.length}
              size="small"
              icon={<ChevronRightRegular />}
              aria-label={t('Next notebooks')}
              onClick={() => select(matches[start + pageSize].key)}
            />
          </div>
        ) : null}
        <div className="catalog-results" key={start}>
          <ul className="master-list books" aria-label={t('Linked to this plan')}>
            {visible.filter((row) => row.book).map(renderRow)}
          </ul>
          {others.length ? (
            <>
              <h3>
                {t('Outside the plan')} · {gateway.context.workspace.name}
              </h3>
              <ul className="master-list" aria-label={t('Other workspace notebooks')}>
                {others.map(renderRow)}
              </ul>
            </>
          ) : null}
        </div>
      </section>
      {active ? (
        <Detail
          key={active.key}
          row={entry(active)}
          now={now}
          retry={() => retry(active)}
          done={() => {
            retryCatalog();
            searchBox.current?.focus();
          }}
        />
      ) : reading || catalog.failed ? null : (
        <div className="empty">
          <NotebookColor aria-hidden />
          <h2>{query || kind !== 'all' ? t('No matches') : t('No notebook in this scope')}</h2>
          <Button
            onClick={() => {
              if (query || kind !== 'all') {
                search('');
                setKind('all');
                searchBox.current?.focus();
              } else navigate('Configuration');
            }}
          >
            {kind !== 'all' ? t('Clear filters') : query ? t('Clear search') : t('Configuration')}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Notebooks() {
  const { gateway } = useEditor();
  return <Catalog key={`${gateway.context.workspace.id}/${gateway.context.itemId}`} />;
}
