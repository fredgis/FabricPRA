import { useMemo, useState } from 'react';
import { Button, Input, Switch } from '@fluentui/react-components';
import {
  AddRegular,
  CalendarClockColor,
  CalendarDataBarColor,
  DeleteRegular,
  EditRegular,
  SearchRegular,
} from '@fluentui/react-icons';
import { nextTimes, reconcile } from '../schedules';
import { useEditor, useWords } from '../context/WorkloadContext';
import { Feedback } from './common';
import { useScheduleChange } from './ScheduleEditor';

type Row = ReturnType<typeof reconcile>['rows'][number];
const labels = {
  active: ['Active', 'Actif'],
  paused: ['Paused', 'En pause'],
  draft: ['Draft', 'Brouillon'],
  missing: ['Missing in Fabric', 'Absent de Fabric'],
  unknown: ['Unavailable', 'Indisponible'],
  expired: ['Expired', 'Expiré'],
  unsupported: ['Manage in Fabric', 'Gérer dans Fabric'],
} as const;

export function ScheduleRows({ rows }: { rows: Row[] }) {
  const { plan, show, writable, busy, dirty, inventory } = useEditor(),
    t = useWords();
  const submit = useScheduleChange();
  return (
    <ul className="master-list schedule-list">
      {rows.map(({ rule, status }) => {
        const book = plan.notebooks.find((b) => b.id === rule.notebookId);
        const locked =
          busy ||
          dirty ||
          !['active', 'paused', 'draft', 'expired'].includes(status) ||
          (book && !inventory.available.some((b) => b.id === book.id));
        const label = labels[status];
        return (
          <li key={rule.id}>
            <div className="row">
              <CalendarClockColor fontSize={23} />
              <h3>{rule.name}</h3>
              <span className={`rule-status ${status}`}>{t(label[0], label[1])}</span>
            </div>
            <div className="rule-source">{book?.name ?? t('Not assigned', 'Non affecté')}</div>
            <div className="row">
              <span className="muted">
                {rule.cadence === 'Cron'
                  ? `${rule.minutes} min`
                  : rule.cadence === 'Daily'
                    ? t('Daily', 'Chaque jour')
                    : rule.days.map((d) => d.slice(0, 3)).join(', ')}{' '}
                {rule.cadence !== 'Cron' ? rule.time : ''} UTC
              </span>
              {writable ? (
                <div className="actions">
                  {book && ['active', 'paused'].includes(status) ? (
                    <Switch
                      aria-label={`${t('Enable', 'Activer')} ${rule.name}`}
                      checked={status === 'active'}
                      disabled={locked}
                      onChange={(_, d) => void submit({ ...rule, enabled: d.checked })}
                    />
                  ) : null}
                  <Button
                    appearance="subtle"
                    disabled={locked}
                    icon={<EditRegular />}
                    aria-label={`${t('Edit', 'Modifier')} ${rule.name}`}
                    title={t('Edit', 'Modifier')}
                    onClick={() => show({ kind: 'edit', rule })}
                  />
                  <Button
                    appearance="subtle"
                    disabled={locked}
                    icon={<DeleteRegular />}
                    aria-label={`${t('Delete', 'Supprimer')} ${rule.name}`}
                    title={t('Delete', 'Supprimer')}
                    onClick={() => show({ kind: 'delete', rule })}
                  />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Week({ rows }: { rows: Row[] }) {
  const { show, writable, dirty, busy } = useEditor(),
    t = useWords();
  const [today] = useState(() => new Date().setUTCHours(0, 0, 0, 0));
  const days = Array.from({ length: 7 }, (_, i) => new Date(today + i * 86400000));
  const map = useMemo(() => {
    const slots = new Map<string, Map<string, { time: string; count: number; row: Row }>>();
    for (const row of rows) {
      if (!['active', 'draft'].includes(row.status)) continue;
      for (const date of nextTimes(
        row.rule,
        Math.max(today - 1, Date.now()),
        row.rule.cadence === 'Cron' ? 10081 : 7
      )) {
        if (+date >= today + 7 * 86400000) break;
        const key = `${Math.floor((+date - today) / 86400000)}-${Math.floor(date.getUTCHours() / 3)}`;
        const cell = slots.get(key) ?? new Map<string, { time: string; count: number; row: Row }>();
        const entry = cell.get(row.rule.id);
        if (entry) entry.count++;
        else cell.set(row.rule.id, { row, time: date.toISOString().slice(11, 16), count: 1 });
        slots.set(key, cell);
      }
    }
    return slots;
  }, [today, rows]);
  const format = new Intl.DateTimeFormat(t('en-GB', 'fr-FR'), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return (
    <section className="week">
      <div className="view-heading">
        <h2>
          <CalendarDataBarColor />
          {format.format(days[0])} - {format.format(days[6])}
        </h2>
        <div className="legend">
          <span className="key active">{t('Active', 'Actif')}</span>
          <span className="key draft">{t('Draft preview', 'Brouillon')}</span>
        </div>
      </div>
      <div className="week-viewport">
        <table className="calendar">
          <thead>
            <tr>
              <th scope="col">UTC</th>
              {days.map((d) => (
                <th scope="col" key={+d}>
                  {d.toLocaleDateString(t('en-GB', 'fr-FR'), { weekday: 'short', timeZone: 'UTC' })}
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
                        ? Array.from(cell.values()).map(({ time, row, count }) => {
                            const content = (
                              <>
                                <strong>
                                  {time}
                                  {count > 1 ? ` ×${count}` : null}
                                </strong>
                                <span>{row.rule.name}</span>
                              </>
                            );
                            return writable && !dirty && !busy ? (
                              <button
                                className={`event ${row.status}`}
                                key={row.rule.id}
                                onClick={() => show({ kind: 'edit', rule: row.rule })}
                              >
                                {content}
                              </button>
                            ) : (
                              <div className={`event ${row.status}`} key={row.rule.id}>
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
      <p className="pane-note">
        {t(
          'Upcoming UTC times. Drafts are previews, not Fabric triggers.',
          'Prochaines dates en UTC. Les brouillons ne sont pas déclenchés par Fabric.'
        )}
      </p>
    </section>
  );
}

export default function Schedules() {
  const { plan, inventory, show, writable, busy, dirty, loading } = useEditor(),
    t = useWords();
  const [filter, setFilter] = useState('');
  const { rows, unlinked } = useMemo(() => reconcile(plan, inventory), [plan, inventory]);
  const matches = useMemo(
    () => rows.filter(({ rule }) => rule.name.toLowerCase().includes(filter.toLowerCase())),
    [rows, filter]
  );
  const search = t('Find a schedule', 'Rechercher un horaire');
  return (
    <div className="split">
      <section className="master pane">
        <div className="view-heading">
          <h2>{t('Schedules', 'Planifications')}</h2>
          {writable ? (
            <Button
              appearance="primary"
              icon={<AddRegular />}
              disabled={busy || dirty}
              onClick={() => show({ kind: 'edit' })}
            >
              {t('New schedule', 'Nouvel horaire')}
            </Button>
          ) : null}
        </div>
        <div className="tree-search">
          <Input
            type="search"
            aria-label={search}
            placeholder={search}
            contentBefore={<SearchRegular />}
            value={filter}
            onChange={(_, d) => setFilter(d.value)}
          />
        </div>
        {unlinked.length ? (
          <Feedback>
            {unlinked.length}{' '}
            {t(
              'unlinked triggers. Review them in Fabric before adding another schedule.',
              'déclencheurs non liés. Vérifiez-les dans Fabric avant tout ajout.'
            )}
          </Feedback>
        ) : null}
        {loading ? (
          <p role="status" className="hint">
            {t('Reading Fabric schedules...', 'Lecture des horaires Fabric...')}
          </p>
        ) : null}
        {matches.length ? (
          <ScheduleRows rows={matches} />
        ) : (
          <div className="empty">
            <CalendarClockColor />
            <p>
              {filter
                ? t('No matching schedules.', 'Aucun résultat.')
                : t(
                    'Create a draft or link a schedule to a notebook.',
                    'Créez un brouillon ou planifiez un notebook.'
                  )}
            </p>
          </div>
        )}
      </section>
      <Week rows={matches} />
    </div>
  );
}
