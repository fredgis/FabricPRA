import { useState } from 'react';
import { Button, Input } from '@fluentui/react-components';
import {
  AddRegular,
  CalendarClockRegular,
  HistoryRegular,
  NotebookColor,
  OpenRegular,
  PlayRegular,
  SearchRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { backupPaths, count, utc } from '../model';
import { reconcile } from '../schedules';
import { BookLink, BookName, Clock, Feedback, State } from './common';
import { ScheduleRows } from './Schedules';
import type { Run } from '../types';

function Timeline({ runs }: { runs: Run[] }) {
  const { show } = useEditor();
  return (
    <div className="timeline">
      {runs
        .slice(0, 12)
        .reverse()
        .map((run) => (
          <button
            key={run.id}
            title={`${utc(run.started)} UTC: ${run.status}`}
            aria-label={`${utc(run.started)} UTC: ${run.status}`}
            className={run.status}
            onClick={() => show({ kind: 'detail', run })}
          />
        ))}
    </div>
  );
}
export default function Notebooks() {
  const { inventory, plan, gateway, show, loading, writable, dirty, busy, refresh, navigate, update } =
      useEditor(),
    t = useWords();
  const [selected, select] = useState('');
  const [query, search] = useState('');
  const matches = plan.notebooks.filter((book) =>
    [book.name, book.id, inventory.available.find((b) => b.id === book.id)?.name ?? ''].some((s) =>
      s.toLowerCase().includes(query.toLowerCase())
    )
  );
  const book = matches.find((b) => b.id === selected) ?? matches[0];
  const paths = book && !book.restore ? backupPaths(book) : [];
  const available = inventory.available.some((b) => b.id === book?.id);
  const runs = inventory.runs.filter((r) => r.book.id === book?.id);
  const rules = reconcile(plan, inventory).rows.filter((r) => r.rule.notebookId === book?.id);
  const filter = t('Find a notebook', 'Rechercher un notebook');
  const newRule = () => show({ kind: 'edit', book });
  return (
    <div className="split">
      <section className="master pane">
        <div className="view-heading">
          <h2>Notebooks</h2>
          <span className="muted">
            {matches.length} {t('linked', 'liés')}
          </span>
        </div>
        <div className="tree-search">
          <Input
            type="search"
            value={query}
            onChange={(_, d) => search(d.value)}
            contentBefore={<SearchRegular />}
            aria-label={filter}
            placeholder={filter}
          />
        </div>
        <ul className="master-list books">
          {matches.map((b) => {
            const jobs = inventory.runs.filter((r) => r.book.id === b.id);
            return (
              <li key={b.id} className={b.id === book.id ? 'current' : ''}>
                <button className="item-button" aria-pressed={b.id === book.id} onClick={() => select(b.id)}>
                  <BookName book={b} />
                  <small>
                    {b.restore
                      ? t('Restore test', 'Test de reprise')
                      : `${b.sources.length} ${t('sources', 'sources')}`}{' '}
                    · {b.restore?.target.lake.name ?? b.destination.container}
                  </small>
                </button>
                <div className="row">
                  {jobs.length ? <Timeline runs={jobs} /> : null}
                  <small>
                    {loading
                      ? t('Reading...', 'Lecture...')
                      : !inventory.available.some((n) => n.id === b.id)
                        ? t('Unavailable', 'Indisponible')
                        : `${jobs.length} ${t('runs', 'exécutions')}`}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
        {!matches.length ? (
          <p className="hint">
            {query
              ? t('No notebook matches.', 'Aucun résultat.')
              : t('No notebook linked yet.', 'Pas encore de notebook lié.')}
          </p>
        ) : null}
      </section>
      {book ? (
        <section className="book-detail pane">
          <div className="view-heading">
            <h2>
              <BookName book={book} />
            </h2>
            <div className="actions">
              {writable && !book.restore ? (
                <Button
                  appearance="primary"
                  disabled={dirty || busy || !available || !!plan.pending}
                  icon={<PlayRegular />}
                  onClick={() => show({ kind: 'execute', book })}
                >
                  {t('Run', 'Exécuter')}
                </Button>
              ) : null}
              {!gateway.demo && available ? (
                <BookLink book={book}>
                  <OpenRegular />
                  {t('Open in Fabric', 'Ouvrir dans Fabric')}
                </BookLink>
              ) : null}
            </div>
          </div>
          {loading ? (
            <p role="status">{t('Loading notebook...', 'Lecture du notebook...')}</p>
          ) : !available ? (
            <Feedback error>
              {t(
                'Cannot reach this notebook. The link is preserved.',
                'Notebook inaccessible. Le lien est conservé.'
              )}{' '}
              <Button size="small" onClick={() => void refresh()}>
                {t('Retry', 'Réessayer')}
              </Button>
            </Feedback>
          ) : null}
          <dl className="book-facts">
            <div>
              <dt>{t('Workspace', 'Espace de travail')}</dt>
              <dd>{book.restore?.target.workspace.name ?? gateway.context.workspace.name}</dd>
            </div>
            <div>
              <dt>{t('Sources', 'Sources')}</dt>
              <dd>{book.sources.length}</dd>
            </div>
            <div>
              <dt>Destination</dt>
              <dd>
                {book.restore?.target.lake.name ??
                  `${book.destination.account}/${book.destination.container}`}
              </dd>
            </div>
          </dl>
          {!book.restore && book.layout !== 'named' ? (
            <Feedback>
              {t(
                'This notebook still writes numbered folders. Prepare a separate version with the original file and table names. Existing schedules will stay linked here.',
                'Ce notebook écrit dans des dossiers numérotés. Préparez une version distincte avec les noms des fichiers et des tables. Les horaires actuels resteront liés à ce notebook.'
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
          {!book.restore ? (
            <section>
              <div className="section-title">
                <h3>
                  <CalendarClockRegular />
                  {t('Schedules', 'Planifications')}
                </h3>
                {writable ? (
                  <div className="actions">
                    {plan.rules.some((r) => r.notebookId !== book.id) ? (
                      <Button
                        disabled={dirty || busy || !available}
                        appearance="subtle"
                        onClick={() => show({ kind: 'edit', book, assign: true })}
                      >
                        {t('Assign existing', 'Affecter')}
                      </Button>
                    ) : null}
                    <Button icon={<AddRegular />} disabled={dirty || busy || !available} onClick={newRule}>
                      {t('Schedule', 'Planifier')}
                    </Button>
                  </div>
                ) : null}
              </div>
              {rules.length ? (
                <ScheduleRows rows={rules} />
              ) : (
                <p className="hint">
                  {t('No schedule linked to this notebook.', 'Aucune planification liée à ce notebook.')}
                </p>
              )}
            </section>
          ) : null}
          <section>
            <div className="section-title">
              <h3>
                <HistoryRegular />
                {t('Run history', 'Historique')}
              </h3>
              <Timeline runs={runs} />
            </div>
            {runs.length ? (
              <ul className="history">
                {runs.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => show({ kind: 'detail', run: r })}>
                      <State status={r.status} />
                      <span>{utc(r.started)} UTC</span>
                      <Clock run={r} />
                      <span>{r.receipt ? `${count(r, 'verified')}/${count(r, 'files')}` : 'N/A'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">
                {t('No execution reported for this notebook.', 'Aucune exécution pour ce notebook.')}
              </p>
            )}
          </section>
        </section>
      ) : (
        <div className="empty">
          <NotebookColor />
          <h3>
            {query
              ? t('No matches', 'Aucun résultat')
              : t('Deploy the first notebook', 'Déployer le premier notebook')}
          </h3>
          <Button onClick={() => (query ? search('') : navigate('Configuration'))}>
            {query ? t('Clear search', 'Effacer la recherche') : 'Configuration'}
          </Button>
        </div>
      )}
    </div>
  );
}
