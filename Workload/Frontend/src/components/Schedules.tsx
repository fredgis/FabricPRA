import { useMemo, useRef, useState } from 'react';
import { Button, Input, Switch } from '@fluentui/react-components';
import { Button as FabricButton } from '@fabric-msft/fabric-react';
import {
  AddRegular,
  CalendarClockColor,
  CalendarDataBarColor,
  ClockRegular,
  DeleteRegular,
  DraftsRegular,
  EditRegular,
  NotebookColor,
  PauseCircleRegular,
  PlayCircleRegular,
  SearchRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import {
  asNative,
  canReadBook,
  canSchedule,
  nextTimes,
  observedSchedules,
  weekdays,
  type ScheduleRow,
} from '../schedules';
import { useEditor, useWords } from '../context/WorkloadContext';
import { displayDuration, utc } from '../model';
import type { Rule } from '../types';
import { Feedback } from './common';
import { useScheduleChange } from './ScheduleEditor';
import { CountFilters, RunStrip, UpcomingRuns, useScheduleView } from './ScheduleActivity';

const labels = {
  active: 'Active',
  paused: 'Paused',
  draft: 'Draft',
  missing: 'Missing in Fabric',
  unknown: 'Unavailable',
  expired: 'Expired',
  unsupported: 'Manage in Fabric',
} as const;

type ScheduleFilter = 'all' | ScheduleRow['status'];
const mondayFirst = [...weekdays.slice(1), weekdays[0]];

function Recurrence({ rule }: { rule: Rule }) {
  const t = useWords();
  if (rule.cadence === 'Cron')
    return (
      <span className="rule-repeat">
        <ClockRegular aria-hidden /> {t('Every')} {displayDuration(rule.minutes * 60000, t('en-US'))}
      </span>
    );
  const scheduled = (day: string) => rule.cadence === 'Daily' || rule.days.includes(day);
  const days = mondayFirst
    .filter(scheduled)
    .map((day) => t(day.slice(0, 3)))
    .join(', ');
  return (
    <span className="rule-repeat">
      {t(rule.cadence)}
      <span className="rule-days" role="img" aria-label={days} title={days}>
        {mondayFirst.map((day) => (
          <span key={day} data-scheduled={scheduled(day)}>
            {t(day.slice(0, 3)).slice(0, 2)}
          </span>
        ))}
      </span>
    </span>
  );
}

function ScheduleActions({ row }: { row: ScheduleRow }) {
  const { plan, show, writable, canExecute, busy, dirty, inventory, loading, refreshFailed } = useEditor(),
    t = useWords();
  const submit = useScheduleChange();
  if (!writable || 'external' in row) return null;
  const { rule, status } = row;
  const book = plan.notebooks.find((b) => b.id === rule.notebookId);
  const locked =
    busy ||
    dirty ||
    !['active', 'paused', 'draft', 'expired'].includes(status) ||
    (!!rule.notebookId &&
      (!canExecute ||
        !book ||
        !canSchedule(book) ||
        !canReadBook(inventory, book.id) ||
        loading ||
        refreshFailed));
  return (
    <div className="actions">
      {book && ['active', 'paused'].includes(status) ? (
        <Switch
          aria-label={`${t('Enable')} ${rule.name}`}
          checked={status === 'active'}
          disabled={locked}
          onChange={(_, d) => void submit({ ...rule, enabled: d.checked })}
        />
      ) : null}
      <Button
        appearance="subtle"
        disabled={locked}
        icon={<EditRegular />}
        aria-label={`${t('Edit')} ${rule.name}`}
        title={t('Edit')}
        onClick={() => show({ kind: 'edit', rule })}
      />
      <Button
        appearance="subtle"
        disabled={locked}
        icon={<DeleteRegular />}
        aria-label={`${t('Delete')} ${rule.name}`}
        title={t('Delete')}
        onClick={() => show({ kind: 'delete', rule })}
      />
    </div>
  );
}

export function ScheduleRows({
  rows,
  now,
  history = false,
  readOnly = false,
}: {
  rows: ScheduleRow[];
  now: number;
  history?: boolean;
  readOnly?: boolean;
}) {
  const { plan, inventory, refreshFailed } = useEditor(),
    t = useWords();
  const date = new Intl.DateTimeFormat(t('en-GB'), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const runs = useMemo(() => {
    const byBook = new Map<string, typeof inventory.runs>();
    if (history)
      for (const run of inventory.runs) {
        const group = byBook.get(run.book.id) ?? [];
        group.push(run);
        byBook.set(run.book.id, group);
      }
    return byBook;
  }, [history, inventory]);
  return (
    <ul className="master-list schedule-list">
      {rows.map((row) => {
        const { rule, status } = row;
        const book =
          inventory.available.find((b) => b.id === rule.notebookId) ??
          plan.notebooks.find((b) => b.id === rule.notebookId);
        const jobs = book && runs.get(book.id);
        const stale = refreshFailed || (!!book && inventory.staleBooks?.includes(book.id));
        const next = status === 'active' ? nextTimes(rule, now, 1)[0] : undefined;
        const recurrence =
          status === 'unknown' || status === 'missing' || status === 'unsupported' ? undefined : rule;
        const label = labels[status];
        const Icon =
          status === 'active'
            ? PlayCircleRegular
            : status === 'paused'
              ? PauseCircleRegular
              : status === 'draft'
                ? DraftsRegular
                : WarningRegular;
        return (
          <li key={`${rule.notebookId}/${rule.id}`} data-status={status}>
            <div className="rule-time">
              {next ? (
                <time dateTime={next.toISOString()} title={`${utc(next.toISOString())} UTC`}>
                  <span>{t('Next run (UTC)')}</span>
                  <strong>{next.toISOString().slice(11, 16)}</strong>
                  <span>{date.format(next)}</span>
                </time>
              ) : recurrence?.cadence === 'Cron' ? (
                <>
                  <span>{t('Interval')}</span>
                  <strong className="interval-value">
                    {displayDuration(recurrence.minutes * 60000, t('en-US'))}
                  </strong>
                </>
              ) : recurrence ? (
                <>
                  <span>{t('Time (UTC)')}</span>
                  <strong>{recurrence.time}</strong>
                </>
              ) : (
                <CalendarClockColor aria-hidden fontSize={28} />
              )}
            </div>
            <div className="rule-description">
              <div className="rule-heading">
                <h3>{rule.name}</h3>
                <span className={`rule-status ${status}`}>
                  <Icon aria-hidden /> {t(label)}
                </span>
              </div>
              {history ? (
                <div className="rule-source">
                  {book ? <NotebookColor aria-hidden /> : null}
                  {book?.name ?? rule.notebookId ?? t('Not assigned')}
                </div>
              ) : null}
              {'external' in row ? <small>{t('Fabric only · read-only')}</small> : null}
            </div>
            {recurrence && (next || recurrence.cadence !== 'Cron') ? <Recurrence rule={recurrence} /> : null}
            <div className="rule-footer">
              {jobs?.length ? (
                <div className="schedule-history">
                  <small>{stale ? t('Last known runs') : t('Notebook runs')}</small>
                  <RunStrip runs={jobs} compact stale={stale} />
                </div>
              ) : null}
              {!readOnly ? <ScheduleActions row={row} /> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Week({ rows, now }: { rows: ScheduleRow[]; now: number }) {
  const { show, writable, canExecute, dirty, busy, inventory, loading } = useEditor(),
    t = useWords();
  const today = new Date(now).setUTCHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => new Date(today + i * 86400000));
  const map = useMemo(() => {
    const slots = new Map<string, Map<string, { time: string; count: number; row: ScheduleRow }>>();
    for (const row of rows) {
      if (row.status !== 'active' && row.status !== 'draft') continue;
      let rule = row.rule;
      if (row.status === 'draft') {
        try {
          const proposed = asNative(row.rule, now).configuration;
          rule = { ...rule, start: proposed.startDateTime, end: proposed.endDateTime };
        } catch {
          continue;
        }
      }
      const id = `${rule.notebookId}/${rule.id}`;
      for (const date of nextTimes(
        rule,
        now,
        rule.cadence === 'Cron' ? Math.ceil(10080 / rule.minutes) : 7
      )) {
        if (+date >= today + 7 * 86400000) break;
        const key = `${Math.floor((+date - today) / 86400000)}-${Math.floor(date.getUTCHours() / 3)}`;
        const cell = slots.get(key) ?? new Map();
        const entry = cell.get(id);
        if (entry) entry.count++;
        else cell.set(id, { row, time: date.toISOString().slice(11, 16), count: 1 });
        slots.set(key, cell);
      }
    }
    return slots;
  }, [today, rows, now]);
  const format = new Intl.DateTimeFormat(t('en-GB'), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return (
    <section className="week">
      <div className="view-heading">
        <h2>
          <CalendarDataBarColor aria-hidden />
          {format.format(days[0])} - {format.format(days[6])}
        </h2>
        <div className="legend">
          <span className="key active">{t('Active')}</span>
          <span className="key draft">{t('Draft preview')}</span>
        </div>
      </div>
      <UpcomingRuns rows={rows} now={now} />
      <div className="week-viewport">
        <table className="calendar" aria-label={t('Upcoming schedules, UTC')}>
          <thead>
            <tr>
              <th scope="col">UTC</th>
              {days.map((d) => (
                <th scope="col" key={+d}>
                  {d.toLocaleDateString(t('en-GB'), { weekday: 'short', timeZone: 'UTC' })}
                  <b>{d.getUTCDate()}</b>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 8 }, (_, i) => (
              <tr key={i}>
                <th scope="row">{String(i * 3).padStart(2, '0')}:00</th>
                {days.map((d, j) => {
                  const cell = map.get(`${j}-${i}`);
                  return (
                    <td key={+d} data-day={format.format(d)}>
                      {cell
                        ? Array.from(cell.values())
                            .sort((a, b) => a.time.localeCompare(b.time))
                            .map(({ time, row, count }) => {
                              const id = `${row.rule.notebookId}/${row.rule.id}`;
                              const content = (
                                <>
                                  <strong>
                                    {time}
                                    {count > 1 ? ` ×${count}` : null}
                                  </strong>
                                  <span>{row.rule.name}</span>
                                  {'external' in row ? <small>{t('Not linked')}</small> : null}
                                </>
                              );
                              return !('external' in row) &&
                                writable &&
                                !dirty &&
                                !busy &&
                                (!row.rule.notebookId ||
                                  (canExecute && !loading && canReadBook(inventory, row.rule.notebookId))) ? (
                                <button
                                  className={`event ${row.status}`}
                                  key={id}
                                  aria-label={`${format.format(d)} ${time} UTC · ${row.rule.name} · ${t(labels[row.status])}`}
                                  onClick={() => show({ kind: 'edit', rule: row.rule })}
                                >
                                  {content}
                                </button>
                              ) : (
                                <div className={`event ${row.status}`} key={id}>
                                  {content}
                                </div>
                              );
                            })
                        : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pane-note">{t('Upcoming UTC times. Drafts are previews, not Fabric triggers.')}</p>
    </section>
  );
}

export default function Schedules() {
  const { plan, inventory, show, writable, busy, dirty, loading, refreshFailed, refresh } = useEditor(),
    t = useWords();
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState<ScheduleFilter>('all');
  const searchBox = useRef<HTMLInputElement>(null);
  const { rows, unlinked, now } = useScheduleView();
  const incomplete =
    refreshFailed || plan.notebooks.some((b) => canSchedule(b) && !observedSchedules(inventory, b.id));
  const found = useMemo(() => {
    const query = filter.trim().toLocaleLowerCase();
    if (!query) return rows;
    const names = new Map([...plan.notebooks, ...inventory.available].map((book) => [book.id, book.name]));
    return rows.filter(({ rule }) =>
      [rule.name, rule.notebookId, rule.remoteId, names.get(rule.notebookId ?? '')].some((value) =>
        value?.toLocaleLowerCase().includes(query)
      )
    );
  }, [rows, filter, inventory, plan]);
  const matches = useMemo(
    () => (status === 'all' ? found : found.filter((row) => row.status === status)),
    [found, status]
  );
  const counts = new Map<ScheduleRow['status'], number>();
  for (const row of found) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const statuses = (Object.keys(labels) as ScheduleRow['status'][])
    .map((id) => ({ id, label: labels[id], count: counts.get(id) ?? 0 }))
    .filter(({ id, count }) => count || id === status || ['active', 'paused', 'draft'].includes(id));
  const filtered = status !== 'all' || !!filter.trim();
  const search = t('Find a schedule');
  return (
    <div className="split calendar-view">
      <section className="master pane">
        <div className="view-heading">
          <h2>{t('Schedules')}</h2>
          {writable ? (
            <FabricButton
              role="button"
              appearance="primary"
              disabled={busy || dirty}
              aria-disabled={busy || dirty}
              onClick={() => {
                if (!busy && !dirty) show({ kind: 'edit' });
              }}
            >
              <span slot="start" aria-hidden>
                <AddRegular />
              </span>
              {t('New schedule')}
            </FabricButton>
          ) : null}
        </div>
        <div className="tree-search">
          <Input
            ref={searchBox}
            type="search"
            aria-label={search}
            placeholder={search}
            contentBefore={<SearchRegular aria-hidden />}
            value={filter}
            onChange={(_, d) => setFilter(d.value)}
          />
          <CountFilters<ScheduleFilter>
            label="Filter schedules by status"
            value={status}
            onChange={setStatus}
            options={[{ id: 'all', label: 'All', count: found.length }, ...statuses]}
          />
        </div>
        {unlinked.length ? (
          <Feedback>
            {unlinked.length} {t('unlinked triggers. Review them in Fabric before adding another schedule.')}
          </Feedback>
        ) : null}
        {loading ? (
          <p role="status" className="hint">
            {t('Reading Fabric schedules...')}
          </p>
        ) : incomplete ? (
          <Feedback error>
            {t('Some Fabric schedules are unavailable. The calendar may be incomplete.')}{' '}
            <Button size="small" disabled={busy} onClick={() => void refresh()}>
              {t('Retry')}
            </Button>
          </Feedback>
        ) : null}
        {matches.length ? (
          <ScheduleRows rows={matches} now={now} history />
        ) : !incomplete && !loading ? (
          <div className="empty">
            <CalendarClockColor aria-hidden />
            <p>
              {filtered ? t('No matching schedules.') : t('Create a draft or link a schedule to a notebook.')}
            </p>
            {filtered ? (
              <Button
                onClick={() => {
                  setStatus('all');
                  setFilter('');
                  searchBox.current?.focus();
                }}
              >
                {t('Clear filters')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>
      <Week rows={matches} now={now} />
    </div>
  );
}
