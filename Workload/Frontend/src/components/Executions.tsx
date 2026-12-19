import { useMemo } from 'react';
import { Button, ProgressBar, Select } from '@fluentui/react-components';
import { Pagination } from '@fabric-msft/fabric-react';
import { getString } from '@fabric-msft/localization';
import {
  BeakerRegular,
  CalendarClockRegular,
  CheckmarkCircleColor,
  ClockColor,
  DataTrendingColor,
  HistoryColor,
  ShieldCheckmarkColor,
  WarningColor,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { count, duration, metrics, utc } from '../model';
import type { Run } from '../types';
import { BookName, bytes, Clock, Feedback, State, states } from './common';
import { historyRows, nextBackup, period } from './executionHistory';
import ExecutionFilters from './ExecutionFilters';
import RecoveryCharts from './RecoveryCharts';
import './executions.css';

function RecoveryPoint({ run, alert = false }: { run?: Run; alert?: boolean }) {
  const { show, canExecute, dirty, busy, plan, refreshFailed, inventory } = useEditor(),
    t = useWords();
  const Icon = alert ? WarningColor : ShieldCheckmarkColor;
  const title = alert
    ? t('Copy needs review', 'Copie à examiner')
    : t('Last verified copy', 'Dernière copie vérifiée');
  const valid = run?.status === 'verified' && !!run.receipt;
  return (
    <div className={`point ${alert ? 'review' : 'safe'}`}>
      <Icon aria-hidden />
      <div>
        <h3>{title}</h3>
        {run ? (
          <>
            <button
              className="text-button"
              aria-label={`${title}: ${utc(run.receipt?.asOf ?? run.started)} UTC`}
              onClick={() => show({ kind: 'detail', run })}
            >
              {utc(run.receipt?.asOf ?? run.started)} UTC
            </button>
            <small>
              {run.receipt
                ? `${count(run, 'verified')}/${count(run, 'files')} ${t('files', 'fichiers')} · ${bytes(count(run, 'bytes'))}`
                : t(...states[run.status])}
            </small>
          </>
        ) : (
          <small>
            {t('No eligible copy in these results.', 'Aucune copie éligible parmi ces résultats.')}
          </small>
        )}
      </div>
      {run ? (
        valid ? (
          <Button
            icon={<BeakerRegular />}
            appearance="primary"
            disabled={
              !canExecute ||
              dirty ||
              busy ||
              !!plan.pending ||
              refreshFailed ||
              inventory.staleBooks?.includes(run.book.id)
            }
            onClick={() => show({ kind: 'restore', run })}
          >
            {t('Test restore', 'Tester la reprise')}
          </Button>
        ) : (
          <Button onClick={() => show({ kind: 'detail', run })}>{t('Review copy', 'Examiner')}</Button>
        )
      ) : null}
    </div>
  );
}
function Overview({ runs, summary }: { runs: Run[]; summary: ReturnType<typeof metrics> }) {
  const t = useWords();
  const { latest, finished, successful, rate, active } = summary;
  const copies = runs.filter((r) => !r.book.restore);
  const recent = runs.find((r) => !r.book.restore && ['failed', 'partial', 'unverified'].includes(r.status));
  const review =
    recent && (!latest || Date.parse(recent.started) > Date.parse(latest.started)) ? recent : undefined;
  const facts = [
    [
      HistoryColor,
      t('Backup attempts', 'Tentatives'),
      copies.length,
      `${copies.filter((r) => r.status === 'cancelled').length} ${t('cancelled', 'annulées')}`,
    ],
    [
      CheckmarkCircleColor,
      t('Verified copies', 'Copies vérifiées'),
      successful,
      `${finished} ${t('assessed', 'évaluées')}`,
    ],
    [ClockColor, t('In progress', 'En cours'), active, t('Running or queued', 'Actives ou en attente')],
    [
      DataTrendingColor,
      t('Verification rate', 'Taux de vérification'),
      rate === null ? null : `${rate.toLocaleString(t('en-US', 'fr-FR'))}%`,
      `${successful} / ${finished} ${t('assessed', 'évaluées')}`,
    ],
  ] as const;
  return (
    <>
      <dl className="metrics" aria-label={t('Filtered backup attempts', 'Tentatives de sauvegarde filtrées')}>
        {facts.map(([Icon, label, value, detail]) => (
          <div key={label}>
            <Icon aria-hidden />
            <div>
              <dt>{label}</dt>
              <dd className={value === null ? 'no-result' : undefined}>
                {value ?? t('No result', 'Pas de résultat')} <small>{detail}</small>
              </dd>
            </div>
          </div>
        ))}
      </dl>
      <div className="points">
        <RecoveryPoint run={latest} />
        {review ? <RecoveryPoint run={review} alert /> : null}
      </div>
    </>
  );
}

function Integrity({ run }: { run: Run }) {
  const t = useWords();
  const files = count(run, 'files');
  const verified = count(run, 'verified');
  if (files === undefined || verified === undefined)
    return <span className="muted">{t('No receipt', 'Sans preuve')}</span>;
  return (
    <div className="integrity">
      {verified}/{files}
      {files > 0 ? (
        <svg
          viewBox="0 0 100 6"
          preserveAspectRatio="none"
          role="img"
          aria-label={`${verified}/${files} ${t('files verified', 'fichiers vérifiés')}`}
        >
          <rect width="100" height="6" fill="var(--caution)" />
          <rect width={(100 * verified) / files} height="6" fill="var(--brand)" />
        </svg>
      ) : null}
    </div>
  );
}

const rowId = (run: Run) => `job-${run.book.id}-${run.id}`;
function HistoryTable({ runs, latest }: { runs: Run[]; latest?: Run }) {
  const { history, setHistory, inventory, gateway, show } = useEditor();
  const t = useWords();
  const maxDuration = useMemo(() => runs.reduce((max, r) => Math.max(max, duration(r) ?? 0), 1), [runs]);
  const { pageSize } = history;
  const pages = Math.ceil(runs.length / pageSize);
  const page = Math.min(history.page, pages);
  const offset = (page - 1) * pageSize;
  const go = (page: number) => setHistory((state) => ({ ...state, page }));
  const jump = (run: Run) => {
    go(Math.floor(runs.indexOf(run) / pageSize) + 1);
    requestAnimationFrame(() => document.getElementById(rowId(run))?.focus());
  };
  return (
    <>
      <div className="history-links">
        <button className="text-button" onClick={() => jump(runs[0])}>
          {t('Latest run', 'Dernière exécution')} : {utc(runs[0].started)} UTC
        </button>
        {latest ? (
          <button className="text-button" onClick={() => jump(latest)}>
            {t('Locate verified copy', 'Repérer la copie vérifiée')}
          </button>
        ) : null}
        {runs.length > 10 ? (
          <div className="pager">
            <Select
              size="small"
              aria-label={t('Rows per page', 'Lignes par page')}
              value={String(pageSize)}
              onChange={(_, d) => setHistory({ ...history, page: 1, pageSize: Number(d.value) })}
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size} {t('per page', 'par page')}
                </option>
              ))}
            </Select>
            {pages > 1 ? (
              <Pagination
                currentPage={page}
                totalPages={pages}
                key={t('en', 'fr')}
                labelNext={getString('Pagination_NextPage')}
                labelPrevious={getString('Pagination_PreviousPage')}
                onPageChange={(event) => go(event.detail.currentPage)}
              />
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="table-scroll">
        <table className="jobs" aria-label={t('Filtered executions', 'Exécutions filtrées')}>
          <thead>
            <tr>
              {[
                t('Status', 'État'),
                'Notebook',
                t('Started (UTC)', 'Début (UTC)'),
                t('Duration', 'Durée'),
                t('Files verified', 'Fichiers vérifiés'),
                t('Workspace', 'Espace de travail'),
                t('Execution ID', 'ID d’exécution'),
                t('Job', 'Tâche'),
              ].map((h) => (
                <th scope="col" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.slice(offset, offset + pageSize).map((run) => {
              const id = rowId(run);
              const open = () => show({ kind: 'detail', run });
              const stale = inventory.staleBooks?.includes(run.book.id);
              const elapsed = duration(run);
              return (
                <tr key={id}>
                  <td>
                    <button
                      className="text-button"
                      id={id}
                      aria-label={`${t('Details', 'Détails')} ${run.id}`}
                      aria-describedby={`${id}-status`}
                      onClick={open}
                    >
                      <span id={`${id}-status`}>
                        <State status={run.status} />
                        {stale ? <small className="attention"> {t('Stale', 'Ancienne')}</small> : null}
                      </span>
                    </button>
                  </td>
                  <td>
                    <BookName book={run.book} />
                  </td>
                  <td>
                    <time dateTime={run.started}>{utc(run.started)}</time>
                  </td>
                  <td>
                    <div className="duration">
                      <Clock run={run} />
                      {elapsed !== undefined ? (
                        <i aria-hidden style={{ width: `${(100 * elapsed) / maxDuration}%` }} />
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <Integrity run={run} />
                  </td>
                  <td>{run.book.restore?.target.workspace.name ?? gateway.context.workspace.name}</td>
                  <td>
                    <button
                      className="text-button"
                      title={run.id}
                      onClick={open}
                      aria-label={`${t('View execution', 'Voir l’exécution')} ${run.id}`}
                    >
                      <code>{run.id.slice(0, 8)}</code>
                    </button>
                  </td>
                  <td>
                    {run.book.restore ? t('Restore test', 'Test de reprise') : t('Backup', 'Sauvegarde')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function Executions() {
  const { plan, inventory, history, observedAt, refreshFailed, refresh, loading, busy, navigate, gateway } =
    useEditor();
  const t = useWords();
  const now = observedAt ?? gateway.sampleTime ?? Date.now();
  const { start, end } = period(history, now);
  const invalid = !!start && !!end && start > end;
  const filtered = !!(
    history.query ||
    history.status ||
    history.workspace ||
    history.integrity ||
    history.exercise ||
    history.source ||
    history.dataDate ||
    history.start !== undefined
  );
  const runs = useMemo(
    () => (invalid ? [] : historyRows(inventory, history, start, end)),
    [invalid, inventory, history, start, end]
  );
  const summary = useMemo(() => metrics(runs, now), [runs, now]);
  const next = useMemo(
    () => (refreshFailed ? undefined : nextBackup(plan, inventory, now)),
    [refreshFailed, plan, inventory, now]
  );
  const incomplete = refreshFailed || !!inventory.problems.length || !!inventory.staleBooks?.length;
  return (
    <section className="executions" aria-busy={loading}>
      <RecoveryCharts />
      {incomplete ? (
        <Feedback error={refreshFailed}>
          {observedAt === undefined || !inventory.runs.length
            ? t('Execution history is unavailable.', 'Historique des exécutions indisponible.')
            : t(
                'History may be incomplete or stale. Check the inventory before using these results.',
                'Historique incomplet ou ancien. Vérifiez l’inventaire avant d’utiliser ces résultats.'
              )}{' '}
          <Button size="small" disabled={loading || busy} onClick={() => void refresh(true)}>
            {t('Retry', 'Réessayer')}
          </Button>
        </Feedback>
      ) : null}
      {observedAt === undefined ? (
        loading ? (
          <div role="status" className="loading">
            {t('Loading execution history...', 'Chargement de l’historique...')}
            <ProgressBar />
          </div>
        ) : null
      ) : (
        <>
          <div className="execution-heading">
            <h3>{t('Execution history', 'Historique des exécutions')}</h3>
            <span className="muted" role="status">
              {loading
                ? t('Refreshing...', 'Actualisation...')
                : `${runs.length} ${t('results', 'résultats')}`}
            </span>
            <button className="text-button" onClick={() => navigate('Schedules')}>
              <CalendarClockRegular aria-hidden /> {t('Next plan backup', 'Prochaine sauvegarde du plan')} :{' '}
              {next === undefined
                ? t('Unavailable', 'Indisponible')
                : next === null
                  ? t('Not scheduled', 'Non planifiée')
                  : `${utc(next.toISOString())} UTC`}
            </button>
          </div>
          <ExecutionFilters start={start} end={end} invalid={invalid} filtered={filtered} />
          {!invalid && (!incomplete || inventory.runs.length > 0) ? (
            <>
              <Overview runs={runs} summary={summary} />
              {runs.length ? (
                <HistoryTable runs={runs} latest={summary.latest} />
              ) : (
                <div className="empty">
                  <HistoryColor aria-hidden />
                  <h3>
                    {filtered
                      ? t('No matching executions', 'Aucun résultat')
                      : t('No execution reported', 'Aucune exécution')}
                  </h3>
                  <p>
                    {filtered || inventory.runs.length
                      ? t('Change a date, status or search term.', 'Changez la date, l’état ou la recherche.')
                      : t(
                          'Run a notebook to see its history here.',
                          'Exécutez un notebook pour afficher son historique.'
                        )}
                  </p>
                  {!filtered && !inventory.runs.length ? (
                    <Button onClick={() => navigate('Configuration')}>
                      {t('Open configuration', 'Ouvrir la configuration')}
                    </Button>
                  ) : null}
                </div>
              )}
              <p className="pane-note">
                {t(
                  'Rate = verified backups / (verified + partial + failed). Tests and jobs without evidence are excluded.',
                  'Taux = copies vérifiées / (vérifiées + partielles + échecs). Tests et tâches sans preuve exclus.'
                )}
              </p>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
