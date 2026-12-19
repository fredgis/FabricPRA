import { useEffect, useMemo, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { CalendarClockColor } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { utc } from '../model';
import { readOnlySchedules, reconcile, upcoming, type ScheduleRow } from '../schedules';
import type { Run } from '../types';
import { State, states } from './common';
import './scheduling.css';

export function CountFilters<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string; count: number }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const t = useWords();
  return (
    <div role="group" className="view-filters" aria-label={t(label)}>
      {options.map((option) => (
        <Button
          key={option.id}
          appearance="subtle"
          size="small"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {t(option.label)} <b>{option.count}</b>
        </Button>
      ))}
    </div>
  );
}

/** The calendar and notebook details project the same observation. A failed refresh is not an empty list. */
export function useScheduleView() {
  const { plan, inventory, refreshFailed } = useEditor();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 60000 - (Date.now() % 60000));
    return () => clearTimeout(timer);
  }, [now]);
  return useMemo(() => {
    const { rows, unlinked } = reconcile(
      plan,
      refreshFailed ? { ...inventory, schedules: {} } : inventory,
      now
    );
    const all: ScheduleRow[] = [...rows, ...readOnlySchedules(unlinked, now)];
    const byBook = new Map<string, ScheduleRow[]>();
    for (const row of all) {
      const id = row.rule.notebookId;
      if (!id) continue;
      const group = byBook.get(id) ?? [];
      group.push(row);
      byBook.set(id, group);
    }
    return { now, rows: all, byBook, unlinked };
  }, [inventory, plan, now, refreshFailed]);
}

export function RunStrip({
  runs,
  compact = false,
  stale = false,
}: {
  runs: Run[];
  compact?: boolean;
  stale?: boolean;
}) {
  const { show } = useEditor();
  const t = useWords();
  const recent = runs.slice(0, compact ? 4 : 10).reverse();
  if (!recent.length) return null;
  return (
    <ol className={compact ? 'run-strip compact' : 'run-strip'} aria-label={t('Recent notebook runs, UTC')}>
      {recent.map((run) => {
        const label = `${run.book.name} · ${utc(run.started)} UTC · ${t(states[run.status])}`;
        const mark = (
          <>
            <State status={run.status} />
            {!compact ? <time dateTime={run.started}>{utc(run.started).slice(11)}</time> : null}
          </>
        );
        return (
          <li key={`${run.book.id}/${run.id}`} className={run.status}>
            {stale ? (
              <span role="img" aria-label={label} title={label}>
                {mark}
              </span>
            ) : (
              <button title={label} aria-label={label} onClick={() => show({ kind: 'detail', run })}>
                {mark}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function UpcomingRuns({ rows, now }: { rows: ScheduleRow[]; now: number }) {
  const t = useWords();
  const next = upcoming(rows, now);
  if (!next.length) return null;
  return (
    <div className="next-runs">
      <span>
        <CalendarClockColor aria-hidden /> {t('Next runs')} · UTC
      </span>
      <ol>
        {next.map(({ date, rule }) => (
          <li key={`${rule.notebookId}/${rule.id}/${+date}`}>
            <time dateTime={date.toISOString()}>{utc(date.toISOString())}</time>
            <small title={rule.name}>{rule.name}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
