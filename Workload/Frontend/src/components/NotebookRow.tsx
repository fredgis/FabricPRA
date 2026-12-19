import { useId, useState } from 'react';
import { Button } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  CalendarClockRegular,
  ChevronDownRegular,
  ChevronRightRegular,
  NotebookColor,
  OpenRegular,
  PlayRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { utc } from '../model';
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
          ? t('Access denied', 'Accès refusé')
          : row.state === 'missing'
            ? t('Not found', 'Introuvable')
            : row.state === 'available'
              ? t('History unavailable', 'Historique indisponible')
              : t('Unavailable', 'Indisponible')}
        {row.lastSeen ? (
          <small>
            {t('Last seen', 'Dernière lecture')} · {utc(row.lastSeen)} UTC
          </small>
        ) : null}
      </span>
    );
  return (
    <span>
      {!row.managed
        ? t('External · read-only', 'Externe · lecture seule')
        : !row.book
          ? t('PRA · not in this plan', 'PRA · hors plan')
          : row.book.restore
            ? t('Restore test', 'Test de reprise')
            : row.book.retry
              ? t('Backup retry', 'Nouvel essai')
              : t('Linked to this plan', 'Lié à ce plan')}
    </span>
  );
}

export function NotebookCommands({ row, compact = false }: { row: NotebookEntry; compact?: boolean }) {
  const { gateway, inventory, plan, writable, canExecute, dirty, busy, loading, refreshFailed, show } =
    useEditor();
  const t = useWords();
  const book = row.book;
  const enabled = row.state === 'available' && !refreshFailed && (!book || canReadBook(inventory, book.id));
  const locked = !enabled || !canExecute || busy || dirty || loading;
  return (
    <div className="actions">
      {writable && row.managed && book && canSchedule(book) ? (
        <>
          <Button
            appearance={compact ? 'subtle' : 'primary'}
            size={compact ? 'small' : 'medium'}
            disabled={locked || !!plan.pending}
            aria-label={compact ? `${t('Run', 'Exécuter')} ${row.name}` : undefined}
            icon={<PlayRegular />}
            onClick={() => show({ kind: 'execute', book })}
          >
            {t('Run', 'Exécuter')}
          </Button>
          {compact ? (
            <Button
              appearance="subtle"
              size="small"
              disabled={locked || row.scheduleState !== 'ready'}
              aria-label={`${t('Schedule', 'Planifier')} ${row.name}`}
              icon={<CalendarClockRegular />}
              onClick={() => show({ kind: 'edit', book })}
            >
              {t('Schedule', 'Planifier')}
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
          <OpenRegular aria-hidden /> {t('Open in Fabric', 'Ouvrir dans Fabric')}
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
          aria-label={`${expanded ? t('Collapse', 'Réduire') : t('Expand', 'Développer')} ${row.name} · ${row.id}`}
          onClick={() => {
            select();
            toggle(!expanded);
          }}
        />
        <button className="item-button" aria-pressed={active} onClick={select}>
          <NotebookName name={row.name} />
          <small>
            {loading && row.book && !row.lastSeen ? (
              t('Reading...', 'Lecture...')
            ) : (
              <NotebookStatus row={row} />
            )}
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
        <small>{t('No run reported', 'Aucune exécution signalée')}</small>
      ) : null}
      <div className="notebook-next">
        {row.scheduleState !== 'none' ? (
          <small>
            <CalendarClockRegular aria-hidden />{' '}
            {row.scheduleState === 'reading'
              ? t('Reading schedules…', 'Lecture des horaires…')
              : row.scheduleState === 'failed'
                ? t('Schedules unavailable', 'Horaires indisponibles')
                : row.scheduleState === 'idle'
                  ? t('Select to read schedules', 'Sélectionnez pour lire les horaires')
                  : next
                    ? `${t('Next', 'Départ')} · ${utc(next.date.toISOString())} UTC`
                    : row.rules.some((r) => ['unsupported', 'missing'].includes(r.status))
                      ? t('Check schedules in Fabric', 'Vérifiez les horaires dans Fabric')
                      : t('No active schedule', 'Aucun horaire actif')}
          </small>
        ) : null}
        {retryable && !loading ? (
          <Button
            size="small"
            disabled={busy}
            icon={<ArrowClockwiseRegular />}
            aria-label={`${t('Retry', 'Réessayer')} ${row.name}`}
            onClick={() => {
              select();
              retry();
            }}
          >
            {t('Retry', 'Réessayer')}
          </Button>
        ) : null}
      </div>
      <div className="notebook-expansion" id={region} hidden={!expanded}>
        <small>{row.id}</small>
        {row.book ? (
          <small>
            {row.book.sources.length} {t('sources', 'sources')} ·{' '}
            {row.book.restore?.target.lake.name ?? row.book.destination.container}
          </small>
        ) : null}
        <NotebookCommands row={row} compact />
      </div>
    </li>
  );
}
