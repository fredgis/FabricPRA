import { useState } from 'react';
import { Button, Field, Input, Select } from '@fluentui/react-components';
import {
  BeakerRegular,
  ChartMultipleColor,
  CheckmarkCircleColor,
  ClockColor,
  DataTrendingColor,
  FilterDismissRegular,
  HistoryColor,
  SearchRegular,
  ShieldCheckmarkColor,
  WarningColor,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { count, duration, filterRuns, metrics, utc } from '../model';
import type { Run, Status } from '../types';
import { BookName, bytes, Clock, State, states } from './common';

function RecoveryPoint({ run, alert = false }: { run?: Run; alert?: boolean }) {
  const { show, writable, dirty, busy, plan } = useEditor(),
    t = useWords();
  const Icon = alert ? WarningColor : ShieldCheckmarkColor;
  const title = alert
    ? t('Copy needs review', 'Copie à examiner')
    : t('Last verified copy', 'Dernière copie vérifiée');
  const valid = run?.status === 'verified' && !!run.receipt;
  return (
    <div className={`point ${alert ? 'review' : 'safe'}`}>
      <Icon />
      <div>
        <h3>{title}</h3>
        {run ? (
          <>
            <button className="text-button" onClick={() => show({ kind: 'detail', run })}>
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
            disabled={!writable || dirty || busy || !!plan.pending}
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
function Overview({ runs }: { runs: Run[] }) {
  const t = useWords();
  const { latest, finished, successful, rate, active } = metrics(runs);
  const recent = runs.find((r) => !r.book.restore && ['failed', 'partial', 'unverified'].includes(r.status));
  const review =
    recent && (!latest || Date.parse(recent.started) > Date.parse(latest.started)) ? recent : undefined;
  const facts = [
    [
      HistoryColor,
      t('Backup attempts', 'Tentatives'),
      runs.filter((r) => !r.book.restore).length,
      t('All states', 'Tous états'),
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
      rate === null ? 'N/A' : `${rate}%`,
      `${successful} / ${finished} ${t('assessed', 'évaluées')}`,
    ],
  ] as const;
  return (
    <>
      <dl className="metrics">
        {facts.map(([Icon, label, value, detail]) => (
          <div key={label}>
            <Icon />
            <div>
              <dt>{label}</dt>
              <dd>
                {value} <small>{detail}</small>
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

export default function Executions() {
  const { inventory, loading, show, gateway } = useEditor(),
    t = useWords();
  const [query, setQuery] = useState(''),
    [state, filter] = useState(''),
    [start, from] = useState(''),
    [end, until] = useState('');
  const name = t('Notebook, source or ID', 'Notebook, source ou ID');
  const invalid = !!start && !!end && start > end;
  const runs = filterRuns(inventory.runs, query, state, start, end);
  const maxDuration = Math.max(1, ...runs.map((r) => duration(r) ?? 0));
  const filtered = !!(query || state || start || end);
  const clear = () => {
    setQuery('');
    filter('');
    from('');
    until('');
  };
  return (
    <section className="executions" aria-busy={loading}>
      <div className="view-heading">
        <h2>{t('Executions', 'Exécutions')}</h2>
        <Button icon={<ChartMultipleColor />} onClick={() => show({ kind: 'objectives' })}>
          {t('Recovery objectives', 'Objectifs de reprise')}
        </Button>
      </div>
      <Overview runs={runs} />
      <div className="toolbar">
        <Input
          type="search"
          aria-label={name}
          placeholder={name}
          contentBefore={<SearchRegular />}
          value={query}
          onChange={(_, d) => setQuery(d.value)}
        />
        <Select
          aria-label={t('Filter by status', 'Filtrer par état')}
          value={state}
          onChange={(_, d) => filter(d.value)}
        >
          <option value="">{t('All statuses', 'Tous les états')}</option>
          {(Object.keys(states) as Status[]).map((k) => (
            <option key={k} value={k}>
              {t(...states[k])}
            </option>
          ))}
        </Select>
        <Field label={t('From', 'Du')} orientation="horizontal">
          <Input type="date" value={start} onChange={(_, d) => from(d.value)} />
        </Field>
        <Field label={t('To', 'Au')} orientation="horizontal">
          <Input
            type="date"
            value={end}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'dates' : undefined}
            onChange={(_, d) => until(d.value)}
          />
        </Field>
        {filtered ? (
          <Button appearance="subtle" icon={<FilterDismissRegular />} onClick={clear}>
            {t('Clear', 'Effacer')}
          </Button>
        ) : null}
        <span className="muted" role="status">
          {loading ? t('Refreshing...', 'Actualisation...') : `${runs.length} ${t('results', 'résultats')}`}
        </span>
      </div>
      {invalid ? (
        <p className="problem" id="dates" role="alert">
          {t('End must not precede start.', 'La fin doit suivre le début.')}
        </p>
      ) : null}
      {runs.length ? (
        <div className="table-scroll">
          <table className="jobs">
            <thead>
              <tr>
                {[
                  t('Status', 'État'),
                  'Notebook',
                  t('Started (UTC)', 'Début (UTC)'),
                  t('Duration', 'Durée'),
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
              {runs.map((run) => (
                <tr key={run.id}>
                  <td>
                    <button
                      className="text-button"
                      aria-label={`${t('Details', 'Détails')} ${run.id}`}
                      onClick={() => show({ kind: 'detail', run })}
                    >
                      <State status={run.status} />
                    </button>
                  </td>
                  <td>
                    <BookName book={run.book} />
                  </td>
                  <td>{utc(run.started)}</td>
                  <td>
                    <div className="duration">
                      <Clock run={run} />
                      {run.ended ? (
                        <i aria-hidden style={{ width: `${(100 * (duration(run) ?? 0)) / maxDuration}%` }} />
                      ) : null}
                    </div>
                  </td>
                  <td>{run.book.restore?.target.workspace.name ?? gateway.context.workspace.name}</td>
                  <td>
                    <button
                      className="text-button"
                      title={run.id}
                      onClick={() => show({ kind: 'detail', run })}
                    >
                      <code>{run.id.slice(0, 8)}</code>
                    </button>
                  </td>
                  <td>
                    {run.book.restore ? t('Restore test', 'Test de reprise') : t('Backup', 'Sauvegarde')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <HistoryColor />
          <h3>
            {filtered
              ? t('No matching executions', 'Aucun résultat')
              : t('No execution reported', 'Aucune exécution')}
          </h3>
          <p>
            {filtered
              ? t('Change a date, status or search term.', 'Changez la date, l’état ou la recherche.')
              : t(
                  'Run a notebook to see its history here.',
                  'Exécutez un notebook pour afficher son historique.'
                )}
          </p>
        </div>
      )}
      <p className="pane-note">
        {t(
          'Rate = verified backups / (verified + partial + failed). Tests and jobs without evidence are excluded.',
          'Taux = copies vérifiées / (vérifiées + partielles + échecs). Tests et tâches sans preuve exclus.'
        )}
      </p>
    </section>
  );
}
