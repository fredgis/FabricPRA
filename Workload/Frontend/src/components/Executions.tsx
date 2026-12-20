import { useMemo } from 'react';
import { Button, Select } from '@fluentui/react-components';
import { Pagination, ProgressBar } from '@fabric-msft/fabric-react';
import { getString } from '@fabric-msft/localization';
import {
  ArrowSyncRegular,
  CheckmarkRegular,
  CheckmarkCircleRegular,
  ChevronRightRegular,
  HistoryRegular,
  InfoRegular,
  CalendarRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { count, displayDuration, duration, metrics, utc, pendingFor } from '../model';
import type { Run } from '../types';
import { backupKey } from '../insights';
import { BookName, Feedback, State, bytes } from './common';
import { choices, historyRows, nextBackup, period } from './executionHistory';
import ExecutionFilters from './ExecutionFilters';
import RecoveryCharts from './RecoveryCharts';
import './executions.css';

function SuccessRing({ success, partial, failed }: { success: number; partial: number; failed: number }) {
  const total = success + partial + failed;
  if (!total) return <InfoRegular aria-hidden className="tile-icon neutral" />;
  const segments = [
    ['verified', success, 0],
    ['partial', partial, success],
    ['failed', failed, success + partial],
  ] as const;
  return (
    <div
      className="success-ring"
      role="img"
      aria-label={`${success} verified, ${partial} partial, ${failed} failed`}
    >
      <svg viewBox="0 0 72 72" aria-hidden>
        {segments.map(([status, value, start]) =>
          value ? (
            <circle
              key={status}
              className={status}
              cx="36"
              cy="36"
              r="31"
              fill="none"
              stroke="currentColor"
              strokeWidth="8"
              pathLength="100"
              strokeDasharray={`${Math.max(0.01, (100 * value) / total - (value === total ? 0 : 0.7))} 100`}
              strokeDashoffset={(-100 * start) / total}
            />
          ) : null
        )}
      </svg>
      {success ? <CheckmarkRegular aria-hidden /> : <InfoRegular aria-hidden />}
    </div>
  );
}

function Overview({
  runs,
  summary,
  now,
  unavailable,
}: {
  runs: Run[];
  summary: ReturnType<typeof metrics>;
  now: number;
  unavailable: boolean;
}) {
  const { plan, inventory, gateway, history, show, navigate, refreshFailed, canExecute, dirty, busy } =
    useEditor();
  const t = useWords();
  const { latest, finished, successful, rate } = summary;
  const active = runs.filter((r) => r.status === 'running' || r.status === 'queued').length;
  const partial = runs.filter((r) => !r.book.restore && r.status === 'partial').length;
  const next = useMemo(
    () => (refreshFailed ? undefined : nextBackup(plan, inventory, now)),
    [refreshFailed, plan, inventory, now]
  );
  const space = choices(plan, gateway.context.workspace).workspaces.get(
    history.workspace || plan.workspaceId
  );
  const stamp = latest?.receipt?.asOf;
  const date = (d: Date) =>
    d.toLocaleDateString(t('en-US'), { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  const clock = (iso: string) => `${utc(iso).slice(11)} UTC`;
  const blocked =
    !latest ||
    !canExecute ||
    dirty ||
    busy ||
    !!pendingFor(plan, latest.book.id) ||
    refreshFailed ||
    inventory.staleBooks?.includes(latest.book.id);
  return (
    <dl className="metrics" aria-label={t('Filtered backup attempts')}>
      <div>
        <dt>{t('Last successful backup')}</dt>
        <dd>
          {stamp ? (
            <button className="tile-value" onClick={() => show({ kind: 'detail', run: latest })}>
              {clock(stamp)}
            </button>
          ) : (
            <span className="no-result">{unavailable ? t('Unavailable') : t('No verified copy')}</span>
          )}
          <small>
            {stamp ? (
              <>
                {date(new Date(stamp))} &nbsp;/&nbsp; <BookName book={latest.book} />
              </>
            ) : (
              t('No eligible copy in these results.')
            )}
          </small>
        </dd>
        {latest ? (
          <dd className="tile-drawing">
            <button
              className="tile-icon verified"
              aria-label={t('Test restore')}
              disabled={blocked}
              title={`${t('Test restore')} · ${count(latest, 'verified')}/${count(latest, 'files')} · ${bytes(count(latest, 'bytes'))}`}
              onClick={() => show({ kind: 'restore', run: latest })}
            >
              <CheckmarkCircleRegular aria-hidden />
            </button>
          </dd>
        ) : (
          <dd className="tile-drawing">
            <InfoRegular className="tile-icon neutral" aria-hidden />
          </dd>
        )}
      </div>
      <div>
        <dt>{t('Success rate')}</dt>
        <dd>
          {rate === null ? (
            <span className="no-result">{unavailable ? t('Unavailable') : t('No result')}</span>
          ) : (
            `${rate.toLocaleString(t('en-US'))}%`
          )}
          <small>
            {successful} {t('of')} {finished} {t('finished runs')}
          </small>
        </dd>
        <dd className="tile-drawing">
          <SuccessRing success={successful} partial={partial} failed={finished - successful - partial} />
        </dd>
      </div>
      <div>
        <dt>{t('Next schedule')}</dt>
        <dd>
          <button
            className={`tile-value ${next ? '' : 'no-result'}`}
            onClick={() => navigate('Schedules')}
            title={t('Next plan backup')}
          >
            {next ? (
              <time dateTime={next.date.toISOString()}>{clock(next.date.toISOString())}</time>
            ) : next === null ? (
              t('Not scheduled')
            ) : (
              t('Unavailable')
            )}
          </button>
          <small>{next ? `${date(next.date)}  /  ${next.rule.name}` : t('View schedules')}</small>
        </dd>
        <dd className="tile-drawing" aria-hidden>
          {next ? (
            <div className="calendar-tile">
              <span>{next.date.toLocaleDateString(t('en-US'), { timeZone: 'UTC', month: 'short' })}</span>
              <strong>{next.date.getUTCDate()}</strong>
            </div>
          ) : (
            <CalendarRegular className="tile-icon neutral" />
          )}
        </dd>
      </div>
      <div>
        <dt>{t('Active executions')}</dt>
        <dd>
          {unavailable ? <span className="no-result">{t('Unavailable')}</span> : active}
          <small>
            {history.workspace ||
            runs.every(
              (r) => r.book.workspaceId === plan.workspaceId || !['running', 'queued'].includes(r.status)
            )
              ? `${t('Running in')} ${space}`
              : t('Across workspaces')}
          </small>
        </dd>
        <dd className="tile-drawing">
          <div className="tile-icon running">
            <ArrowSyncRegular aria-hidden />
          </div>
        </dd>
      </div>
    </dl>
  );
}

const rowId = (run: Run) => `job-${run.book.id}-${run.id}`;
function HistoryTable({ runs, latest }: { runs: Run[]; latest?: Run }) {
  const { history, setHistory, inventory, gateway, show } = useEditor();
  const t = useWords();
  const maxDuration = useMemo(() => runs.reduce((max, r) => Math.max(max, duration(r) ?? 0), 1), [runs]);
  const { pageSize } = history;
  const pages = Math.ceil(runs.length / pageSize),
    page = Math.min(history.page, pages),
    offset = (page - 1) * pageSize;
  const go = (page: number) => setHistory((state) => ({ ...state, page }));
  const jump = (run: Run) => {
    go(Math.floor(runs.indexOf(run) / pageSize) + 1);
    requestAnimationFrame(() => document.getElementById(rowId(run))?.focus());
  };
  const review = runs.find((r) => !r.book.restore && ['partial', 'failed', 'unverified'].includes(r.status));
  const stamp = new Intl.DateTimeFormat(t('en-US'), {
    timeZone: 'UTC',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  return (
    <>
      <div className="table-scroll" role="region" aria-label={t('Execution history')} tabIndex={0}>
        <table className="jobs" aria-label={t('Filtered executions')}>
          <thead>
            <tr>
              {['ID', 'Status', 'Notebook', 'Workspace', 'Started (UTC)', 'Duration', 'Job', 'Details'].map(
                (name) => (
                  <th key={name} scope="col">
                    {name === 'Details' ? <span className="sr-only">{t(name)}</span> : t(name)}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {runs.slice(offset, offset + pageSize).map((run) => {
              const id = rowId(run),
                open = () => show({ kind: 'detail', run });
              const elapsed = duration(run),
                stale = inventory.staleBooks?.includes(run.book.id);
              const job = run.book.restore ? t('Restore test') : t('Backup');
              const files = run.receipt
                ? `${count(run, 'verified')}/${count(run, 'files')} ${t('files verified')}`
                : undefined;
              return (
                <tr key={id} className={`job-${run.status}`}>
                  <td>
                    <button
                      className="text-button run-id"
                      title={run.id}
                      onClick={open}
                      aria-label={`${t('View execution')} ${run.id}`}
                    >
                      {run.id.slice(0, 8)}
                    </button>
                  </td>
                  <td>
                    <button
                      className="run-status"
                      id={`${id}-status`}
                      aria-label={run === review ? t('Review copy') : undefined}
                      onClick={open}
                    >
                      <State status={run.status} />
                      {stale ? <small>{t('Stale')}</small> : null}
                    </button>
                  </td>
                  <td>
                    {run.book.restore ? (
                      <BookName book={run.book} />
                    ) : (
                      <button
                        className="text-button backup-link"
                        title={t('Backup map')}
                        onClick={() =>
                          show({ kind: 'map', selection: { kind: 'backup', key: backupKey(run) } })
                        }
                      >
                        <BookName book={run.book} />
                      </button>
                    )}
                  </td>
                  <td>{run.book.restore?.target.workspace.name ?? gateway.context.workspace.name}</td>
                  <td>
                    <time dateTime={run.started}>{stamp.format(new Date(run.started))}</time>
                  </td>
                  <td>
                    <div className="duration">
                      <span>{elapsed === undefined ? '-' : displayDuration(elapsed, t('en-US'))}</span>
                      {elapsed !== undefined ? (
                        <span className="duration-scale">
                          <i style={{ width: `${(100 * elapsed) / maxDuration}%` }} />
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <span className="job-key" title={`${job} · ${run.book.id}`}>
                      <span className="sr-only">{job}</span>
                      {run.book.id.slice(0, 8)}
                    </span>
                    {files ? <span role="img" className="sr-only" aria-label={files} /> : null}
                  </td>
                  <td>
                    <button
                      className="text-button run-detail"
                      id={id}
                      onClick={open}
                      aria-label={`${t('Details')} ${run.id}`}
                      aria-describedby={`${id}-status`}
                    >
                      {t('Details')}
                      <ChevronRightRegular aria-hidden />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="history-links">
        <button className="text-button" onClick={() => jump(runs[0])}>
          {t('Latest run')}
        </button>
        {latest ? (
          <button className="text-button" onClick={() => jump(latest)}>
            {t('Locate verified copy')}
          </button>
        ) : null}
        {runs.length > 10 ? (
          <div className="pager">
            <Select
              size="small"
              aria-label={t('Rows per page')}
              value={String(pageSize)}
              onChange={(_, d) => setHistory({ ...history, page: 1, pageSize: Number(d.value) })}
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} {t('per page')}
                </option>
              ))}
            </Select>
            {pages > 1 ? (
              <Pagination
                currentPage={page}
                totalPages={pages}
                key={t('en')}
                labelNext={getString('Pagination_NextPage')}
                labelPrevious={getString('Pagination_PreviousPage')}
                onPageChange={(event) => go(event.detail.currentPage)}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

export default function Executions() {
  const { inventory, history, observedAt, refreshFailed, refresh, loading, busy, navigate, gateway } =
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
  const incomplete = refreshFailed || !!inventory.problems.length || !!inventory.staleBooks?.length;
  const unavailable = incomplete && !inventory.runs.length;
  return (
    <section className="executions" aria-busy={loading}>
      {incomplete ? (
        <Feedback error={refreshFailed}>
          {unavailable
            ? t('Execution history is unavailable.')
            : t('History may be incomplete or stale. Check the inventory before using these results.')}{' '}
          <Button size="small" disabled={loading || busy} onClick={() => void refresh(true)}>
            {t('Retry')}
          </Button>
        </Feedback>
      ) : null}
      {observedAt === undefined && loading ? (
        <div role="status" className="loading">
          {t('Loading execution history...')}
          <ProgressBar />
        </div>
      ) : null}
      {observedAt !== undefined ? (
        <>
          <Overview runs={runs} summary={summary} now={now} unavailable={unavailable} />
          <RecoveryCharts />
          <section className="history-panel" aria-label={t('Execution history')}>
            <ExecutionFilters
              count={runs.length}
              start={start}
              end={end}
              invalid={invalid}
              filtered={filtered}
            />
            {!invalid && !unavailable ? (
              runs.length ? (
                <HistoryTable runs={runs} latest={summary.latest} />
              ) : (
                <div className="empty">
                  <HistoryRegular aria-hidden />
                  <h3>{filtered ? t('No matching executions') : t('No execution reported')}</h3>
                  <p>
                    {filtered || inventory.runs.length
                      ? t('Change a date, status or search term.')
                      : t('Run a notebook to see its history here.')}
                  </p>
                  {!filtered && !inventory.runs.length ? (
                    <Button onClick={() => navigate('Configuration')}>{t('Open configuration')}</Button>
                  ) : null}
                </div>
              )
            ) : null}
          </section>
        </>
      ) : null}
    </section>
  );
}
