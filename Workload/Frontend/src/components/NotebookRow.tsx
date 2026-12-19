import { useId, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Button as FabricButton } from '@fabric-msft/fabric-react';
import {
  ArrowClockwiseRegular,
  CalendarClockRegular,
  ChevronDownRegular,
  ChevronRightRegular,
  EditRegular,
  NotebookColor,
  OpenRegular,
  PlayRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { pendingFor, utc } from '../model';
import type { CatalogRow } from '../notebookCatalog';
import { canReadBook, canSchedule, upcoming, type ScheduleRow } from '../schedules';
import { State } from './common';
import { RunStrip } from './ScheduleActivity';

export type NotebookEntry = CatalogRow & {
  rules: ScheduleRow[];
  scheduleState: 'idle' | 'reading' | 'failed' | 'ready' | 'none';
  scheduleAt?: string;
  scheduleError?: number;
};

export function NotebookName({ name }: { name: string }) {
  return (
    <span className="book-name" title={name}>
      <NotebookColor aria-hidden />
      <span>{name}</span>
    </span>
  );
}

export function NotebookStatus({ row }: { row: CatalogRow }) {
  const t = useWords();
  if (row.stale)
    return (
      <span className="attention">
        <WarningRegular aria-hidden />{' '}
        {row.state === 'denied'
          ? t('Access denied')
          : row.state === 'missing'
            ? t('Not found')
            : row.state === 'available'
              ? t('History unavailable')
              : t('Unavailable')}
        {row.lastSeen ? (
          <small>
            {t('Last seen')} · {utc(row.lastSeen)} UTC
          </small>
        ) : null}
      </span>
    );
  return (
    <span>
      {!row.managed
        ? t('External · read-only')
        : !row.book
          ? t('PRA · not in this plan')
          : row.book.restore
            ? t('Restore test')
            : row.book.retry
              ? t('Backup retry')
              : t('Linked to this plan')}
    </span>
  );
}

export function NotebookCommands({ row, compact = false }: { row: NotebookEntry; compact?: boolean }) {
  const {
    gateway,
    inventory,
    plan,
    writable,
    canExecute,
    dirty,
    busy,
    loading,
    refreshFailed,
    show,
    editNotebook,
  } = useEditor();
  const t = useWords();
  const book = row.book;
  const enabled = row.state === 'available' && !refreshFailed && (!book || canReadBook(inventory, book.id));
  const locked = !enabled || !canExecute || busy || dirty || loading;
  return (
    <div className="actions">
      {writable && row.managed && book && canSchedule(book) ? (
        <>
          {!compact ? (
            <Button
              appearance="subtle"
              disabled={locked}
              icon={<EditRegular />}
              onClick={() => editNotebook(book)}
            >
              {t('Edit configuration')}
            </Button>
          ) : null}
          <FabricButton
            role="button"
            appearance={compact ? 'subtle' : 'primary'}
            size={compact ? 'small' : 'medium'}
            disabled={locked || !!pendingFor(plan, book.id)}
            aria-label={compact ? `${t('Run')} ${row.name}` : undefined}
            title={
              pendingFor(plan, book.id)
                ? 'A request for this notebook is already pending. Refresh its history.'
                : undefined
            }
            aria-disabled={locked || !!pendingFor(plan, book.id)}
            onClick={() => {
              if (!locked && !pendingFor(plan, book.id)) show({ kind: 'execute', book });
            }}
          >
            <span slot="start" aria-hidden>
              <PlayRegular />
            </span>
            {t('Run')}
          </FabricButton>
          {compact ? (
            <Button
              appearance="subtle"
              size="small"
              disabled={locked || row.scheduleState !== 'ready'}
              aria-label={`${t('Schedule')} ${row.name}`}
              icon={<CalendarClockRegular />}
              onClick={() => show({ kind: 'edit', book })}
            >
              {t('Schedule')}
            </Button>
          ) : null}
        </>
      ) : null}
      {!gateway.demo && enabled ? (
        <a
          className="inline-link"
          rel="noopener noreferrer"
          target="_blank"
          href={`https://app.fabric.microsoft.com/groups/${row.workspaceId}/synapsenotebooks/${row.id}`}
        >
          <OpenRegular aria-hidden /> {t('Open in Fabric')}
        </a>
      ) : null}
    </div>
  );
}

export function NotebookRow({
  row,
  now,
  active,
  select,
  retry,
}: {
  row: NotebookEntry;
  now: number;
  active: boolean;
  select: () => void;
  retry: () => void;
}) {
  const { loading, busy } = useEditor();
  const t = useWords();
  const [expanded, toggle] = useState(false);
  const region = useId();
  const last = row.runs[0];
  const next = upcoming(row.rules, now, 1)[0];
  const retryable = row.stale || row.scheduleState === 'failed';
  return (
    <li className={active ? 'current' : ''}>
      <div className="notebook-heading">
        <Button
          icon={expanded ? <ChevronDownRegular /> : <ChevronRightRegular />}
          appearance="subtle"
          size="small"
          aria-expanded={expanded}
          aria-controls={region}
          aria-label={`${expanded ? t('Collapse') : t('Expand')} ${row.name} · ${row.id}`}
          onClick={() => {
            select();
            toggle(!expanded);
          }}
        />
        <button className="item-button" aria-pressed={active} onClick={select}>
          <NotebookName name={row.name} />
          <small>
            {loading && row.book && !row.lastSeen ? t('Reading...') : <NotebookStatus row={row} />}
            {' · '}
            {row.id.slice(0, 8)}
          </small>
        </button>
      </div>
      {last ? (
        <div className="notebook-recent">
          <div>
            <State status={last.status} />
            <small>
              <time dateTime={last.started}>{utc(last.started)} UTC</time>
            </small>
          </div>
          <RunStrip runs={row.runs} compact stale={row.stale} />
        </div>
      ) : row.book && !row.stale && !loading ? (
        <small>{t('No run reported')}</small>
      ) : null}
      <div className="notebook-next">
        {row.scheduleState !== 'none' ? (
          <small>
            <CalendarClockRegular aria-hidden />{' '}
            {row.scheduleState === 'reading'
              ? t('Reading schedules…')
              : row.scheduleState === 'failed'
                ? t('Schedules unavailable')
                : row.scheduleState === 'idle'
                  ? t('Select to read schedules')
                  : next
                    ? `${t('Next')} · ${utc(next.date.toISOString())} UTC`
                    : row.rules.some((r) => ['unsupported', 'missing'].includes(r.status))
                      ? t('Check schedules in Fabric')
                      : t('No active schedule')}
          </small>
        ) : null}
        {retryable && !loading ? (
          <Button
            size="small"
            disabled={busy}
            icon={<ArrowClockwiseRegular />}
            aria-label={`${t('Retry')} ${row.name}`}
            onClick={() => {
              select();
              retry();
            }}
          >
            {t('Retry')}
          </Button>
        ) : null}
      </div>
      <div className="notebook-expansion" id={region} hidden={!expanded}>
        <small>{row.id}</small>
        {row.book ? (
          <small>
            {row.book.sources.length} {t('sources')} ·{' '}
            {row.book.restore?.target.lake.name ?? row.book.destination.container}
          </small>
        ) : null}
        <NotebookCommands row={row} compact />
      </div>
    </li>
  );
}
