import { useRef } from 'react';
import { Button, Input, Radio, RadioGroup } from '@fluentui/react-components';
import {
  AddRegular,
  CalendarClockColor,
  ChevronLeftRegular,
  ChevronRightRegular,
  HistoryRegular,
  NotebookColor,
  SearchRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { backupPaths, count, utc } from '../model';
import { notebookPage, pageSize, type CatalogRow } from '../notebookCatalog';
import { canReadBook, canSchedule, observedSchedules, readOnlySchedules } from '../schedules';
import type { Deployment } from '../types';
import { Clock, Feedback, State } from './common';
import {
  NotebookCommands,
  NotebookName,
  NotebookRow,
  NotebookStatus,
  type NotebookEntry,
} from './NotebookRow';
import { RunStrip, UpcomingRuns, useScheduleView } from './ScheduleActivity';
import { ScheduleRows } from './Schedules';
import UnlinkNotebook from './UnlinkNotebook';
import { useNotebookCatalog, useWorkspaceSchedules } from './useNotebookCatalog';

function LinkedSources({ book }: { book: Deployment }) {
  const { writable, busy, dirty, update, navigate } = useEditor();
  const t = useWords();
  const paths = book.restore ? [] : backupPaths(book);
  return (
    <>
      {canSchedule(book) && (book.layout !== 'named' || !book.generator) ? (
        <Feedback>
          {book.layout !== 'named'
            ? t(
                'This notebook still writes numbered folders. Prepare a separate version with the original file and table names. Existing schedules will stay linked here.',
                'Ce notebook écrit dans des dossiers numérotés. Préparez une version distincte avec les noms des fichiers et des tables. Les horaires actuels resteront liés à ce notebook.'
              )
            : t(
                'This notebook uses a previous version. Preparing a new one keeps existing schedules and backups intact.',
                'Ce notebook utilise une version antérieure. Préparer une nouvelle version préserve les horaires et sauvegardes existants.'
              )}{' '}
          {writable ? (
            <Button
              disabled={busy || dirty}
              size="small"
              onClick={() => {
                update({ sources: book.sources, destination: book.destination });
                navigate('Configuration');
              }}
            >
              {t('Prepare new version', 'Préparer la nouvelle version')}
            </Button>
          ) : null}
        </Feedback>
      ) : null}
      <details className="linked-sources">
        <summary>{t('Source paths and notebook ID', 'Chemins et ID du notebook')}</summary>
        <code>{book.id}</code>
        {book.sources.map((s, i) => (
          <p key={s.lake.id + s.path}>
            {s.lake.name}/{s.path}
            {paths[i] && paths[i] !== s.path ? <small> · ADLS: {paths[i]}</small> : null}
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
          {t('Schedules', 'Planifications')}
        </h3>
        {writable && book && row.managed && canSchedule(book) ? (
          <div className="actions">
            {plan.rules.some((r) => r.notebookId !== book.id) ? (
              <Button
                disabled={locked}
                appearance="subtle"
                onClick={() => show({ kind: 'edit', book, assign: true })}
              >
                {t('Assign existing', 'Affecter')}
              </Button>
            ) : null}
            <Button icon={<AddRegular />} disabled={locked} onClick={() => show({ kind: 'edit', book })}>
              {t('Schedule', 'Planifier')}
            </Button>
          </div>
        ) : null}
      </div>
      {row.scheduleState === 'failed' ? (
        <p className="problem">
          {t('Fabric schedules unavailable.', 'Horaires Fabric indisponibles.')}
          {row.scheduleError ? ` (${row.scheduleError})` : ''}
          {row.scheduleAt ? ` ${t('Last read', 'Dernière lecture')} · ${utc(row.scheduleAt)} UTC` : null}
        </p>
      ) : !ready ? (
        <p role="status" className="hint">
          {t('Reading schedules…', 'Lecture des horaires…')}
        </p>
      ) : null}
      {ready ? <UpcomingRuns rows={row.rules} now={now} /> : null}
      {row.rules.length ? (
        <ScheduleRows rows={row.rules} now={now} readOnly={!row.managed || !book} />
      ) : ready ? (
        <p className="hint">
          {t('No Fabric schedules for this notebook.', 'Aucun horaire Fabric pour ce notebook.')}
        </p>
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
  return (
    <section className="book-detail pane">
      <div className="view-heading">
        <h2>
          <NotebookName name={row.name} />
        </h2>
        <NotebookCommands row={row} />
      </div>
      {loading && book ? (
        <p role="status">{t('Loading notebook...', 'Lecture du notebook...')}</p>
      ) : stale ? (
        <Feedback error>
          {row.stale ? <NotebookStatus row={row} /> : t('Schedules unavailable.', 'Horaires indisponibles.')}{' '}
          {book ? t('The link is preserved.', 'Le lien est conservé.') : null}{' '}
          <Button size="small" disabled={busy} onClick={retry}>
            {t('Retry', 'Réessayer')}
          </Button>
        </Feedback>
      ) : null}
      {book && row.state === 'missing' ? <UnlinkNotebook book={book} name={row.name} done={done} /> : null}
      {!book || !row.managed ? (
        <Feedback>
          {row.managed
            ? t(
                'PRA notebook outside this plan. Schedules are read-only.',
                'Notebook PRA hors de ce plan. Les horaires sont en lecture seule.'
              )
            : t(
                'External notebook. Manage it in Fabric, not in this plan.',
                'Notebook externe. Gérez-le dans Fabric, pas dans ce plan.'
              )}
        </Feedback>
      ) : null}
      <dl className="book-facts">
        <div>
          <dt>{t('Workspace', 'Espace de travail')}</dt>
          <dd>{book?.restore?.target.workspace.name ?? gateway.context.workspace.name}</dd>
        </div>
        {book ? (
          <>
            <div>
              <dt>Sources</dt>
              <dd>{book.sources.length}</dd>
            </div>
            <div>
              <dt>Destination</dt>
              <dd>
                {book.restore?.target.lake.name ??
                  `${book.destination.account}/${book.destination.container}`}
              </dd>
            </div>
          </>
        ) : (
          <div>
            <dt>{t('Notebook ID', 'ID du notebook')}</dt>
            <dd>{row.id}</dd>
          </div>
        )}
        {row.lastSeen && !row.stale ? (
          <div>
            <dt>{t('Last read', 'Dernière lecture')}</dt>
            <dd>{utc(row.lastSeen)} UTC</dd>
          </div>
        ) : null}
      </dl>
      {book ? <LinkedSources book={book} /> : null}
      <NotebookSchedules row={row} now={now} />
      <section>
        <div className="section-title">
          <h3>
            <HistoryRegular aria-hidden />
            {t('Run history', 'Historique')}
          </h3>
          {runs.length ? <small>{t('Oldest to latest', 'Du plus ancien au plus récent')} · UTC</small> : null}
        </div>
        {runs.length ? (
          <>
            <RunStrip runs={runs} stale={row.stale} />
            <ul className="history">
              {runs.map((r) => (
                <li key={r.id}>
                  <button disabled={row.stale} onClick={() => show({ kind: 'detail', run: r })}>
                    <State status={r.status} />
                    <time dateTime={r.started}>{utc(r.started)} UTC</time>
                    <Clock run={r} />
                    <span>{r.receipt ? `${count(r, 'verified')}/${count(r, 'files')}` : 'N/A'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="hint">
            {!book
              ? t(
                  'This notebook is outside the plan. View its history in Fabric.',
                  'Ce notebook est hors du plan. Consultez son historique dans Fabric.'
                )
              : loading
                ? t('Reading history…', 'Lecture de l’historique…')
                : row.stale
                  ? t('History unavailable.', 'Historique indisponible.')
                  : t('No execution reported for this notebook.', 'Aucune exécution pour ce notebook.')}
          </p>
        )}
      </section>
    </section>
  );
}

function Catalog() {
  const { plan, gateway, inventory, busy, loading, refresh, refreshFailed, navigate } = useEditor();
  const t = useWords();
  const searchBox = useRef<HTMLInputElement>(null);
  const { rows, reading, catalog, selected, select, query, search, all, setAll, retryCatalog } =
    useNotebookCatalog();
  const { matches, active, visible, start } = notebookPage(rows, all, query, selected);
  const workspace = useWorkspaceSchedules(active);
  const { byBook, now } = useScheduleView();
  const filter = t('Find a notebook', 'Rechercher un notebook');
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
          <h2>Notebooks</h2>
          <small>
            {plan.notebooks.length} {t('linked to this plan', 'liés à ce plan')}
          </small>
        </div>
        <div className="tree-search">
          <RadioGroup
            layout="horizontal"
            aria-label={t('Notebook scope', 'Périmètre des notebooks')}
            value={all ? 'all' : 'pra'}
            onChange={(_, d) => setAll(d.value === 'all')}
          >
            <Radio value="pra" label={t('PRA notebooks', 'Notebooks PRA')} />
            <Radio
              value="all"
              disabled={!gateway.listNotebooks}
              label={t('All workspace', 'Tout l’espace')}
            />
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
        </div>
        {reading ? (
          <p className="hint" role="status">
            {t('Reading workspace…', 'Lecture de l’espace…')}
          </p>
        ) : catalog.failed ? (
          <Feedback error>
            {t('Workspace listing unavailable.', 'Liste de l’espace indisponible.')}
            {catalog.status ? ` (${catalog.status})` : ''}{' '}
            {catalog.at ? `${t('Last read', 'Dernière lecture')} · ${utc(catalog.at)} UTC ` : null}
            <Button size="small" disabled={busy} onClick={retryCatalog}>
              {t('Retry listing', 'Relire la liste')}
            </Button>
          </Feedback>
        ) : !gateway.listNotebooks ? (
          <p className="hint">
            {t(
              'Workspace listing unavailable. Showing plan links.',
              'Liste de l’espace indisponible. Seuls les liens du plan sont affichés.'
            )}
          </p>
        ) : null}
        {matches.length > pageSize ? (
          <div className="catalog-pages">
            <span role="status">
              {start + 1}–{start + visible.length} / {matches.length}
            </span>
            <Button
              disabled={!start}
              size="small"
              icon={<ChevronLeftRegular />}
              aria-label={t('Previous notebooks', 'Notebooks précédents')}
              onClick={() => select(matches[start - pageSize].key)}
            />
            <Button
              disabled={start + pageSize >= matches.length}
              size="small"
              icon={<ChevronRightRegular />}
              aria-label={t('Next notebooks', 'Notebooks suivants')}
              onClick={() => select(matches[start + pageSize].key)}
            />
          </div>
        ) : null}
        <div className="catalog-results" key={start}>
          <ul className="master-list books" aria-label={t('Linked to this plan', 'Liés à ce plan')}>
            {visible.filter((row) => row.book).map(renderRow)}
          </ul>
          {others.length ? (
            <>
              <h3>
                {t('Outside the plan', 'Hors plan')} · {gateway.context.workspace.name}
              </h3>
              <ul
                className="master-list"
                aria-label={t('Other workspace notebooks', 'Autres notebooks de l’espace')}
              >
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
          <h2>
            {query
              ? t('No matches', 'Aucun résultat')
              : t('No notebook in this scope', 'Aucun notebook dans ce périmètre')}
          </h2>
          <Button onClick={() => (query ? search('') : navigate('Configuration'))}>
            {query ? t('Clear search', 'Effacer la recherche') : 'Configuration'}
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
