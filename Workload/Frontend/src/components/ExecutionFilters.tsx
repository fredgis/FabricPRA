import { Button, Field, Input, Select } from '@fluentui/react-components';
import { FilterDismissRegular, FilterRegular, SearchRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import type { Status } from '../types';
import { states } from './common';
import { choices, initialHistory, type HistoryFilters } from './executionHistory';

export default function ExecutionFilters({
  start,
  end,
  invalid,
  filtered,
}: {
  start: string;
  end: string;
  invalid: boolean;
  filtered: boolean;
}) {
  const { plan, gateway, history, setHistory } = useEditor();
  const t = useWords();
  const { workspaces, sources } = choices(plan, gateway.context.workspace);
  const change = (patch: Partial<HistoryFilters>) =>
    setHistory((current) => ({ ...current, page: 1, ...patch }));
  const name = t('Notebook, source or ID', 'Notebook, source ou ID');
  const range = history.start === undefined ? 'week' : !start && !end ? 'all' : 'custom';
  const more = [history.dataDate, history.source, history.exercise, history.integrity].filter(Boolean).length;
  const options = (Object.keys(states) as Status[]).map((k) => (
    <option key={k} value={k}>
      {t(...states[k])}
    </option>
  ));
  return (
    <>
      <div className="toolbar" role="group" aria-label={t('Execution filters', 'Filtres des exécutions')}>
        <Input
          type="search"
          aria-label={name}
          placeholder={name}
          contentBefore={<SearchRegular aria-hidden />}
          value={history.query}
          onChange={(_, d) => change({ query: d.value })}
        />
        <Select
          aria-label={t('Filter by status', 'Filtrer par état')}
          value={history.status}
          onChange={(_, d) => change({ status: d.value })}
        >
          <option value="">{t('All statuses', 'Tous les états')}</option>
          {options}
        </Select>
        <Select
          className="workspace-filter"
          aria-label={t('Filter by workspace', 'Filtrer par espace de travail')}
          value={history.workspace}
          onChange={(_, d) => change({ workspace: d.value })}
        >
          <option value="">{t('All workspaces', 'Tous les espaces')}</option>
          {Array.from(workspaces, ([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t('Period', 'Période')}
          value={range}
          onChange={(_, { value }) =>
            change(
              value === 'week'
                ? { start: undefined, end: undefined }
                : value === 'all'
                  ? { start: '', end: '' }
                  : { start, end }
            )
          }
        >
          <option value="week">{t('Last 7 days', '7 derniers jours')}</option>
          <option value="all">{t('All dates', 'Toutes les dates')}</option>
          <option value="custom">{t('Custom', 'Personnalisée')}</option>
        </Select>
        <Field label={t('From', 'Du')} orientation="horizontal">
          <Input type="date" value={start} onChange={(_, d) => change({ start: d.value, end })} />
        </Field>
        <Field label={t('To', 'Au')} orientation="horizontal">
          <Input
            type="date"
            value={end}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'dates' : undefined}
            onChange={(_, d) => change({ start, end: d.value })}
          />
        </Field>
        <span className="muted">
          {history.dataDate ? t('Data date', 'Date des données') : t('Start', 'Début')} (UTC)
        </span>
        <Button
          appearance={more ? 'secondary' : 'subtle'}
          aria-expanded={history.expanded}
          aria-controls="more-filters"
          icon={<FilterRegular />}
          onClick={() => change({ expanded: !history.expanded, page: history.page })}
        >
          {t('More filters', 'Autres filtres')}
          {more ? ` (${more})` : ''}
        </Button>
        {filtered ? (
          <Button
            appearance="subtle"
            icon={<FilterDismissRegular />}
            onClick={() => setHistory({ ...initialHistory, pageSize: history.pageSize })}
          >
            {t('Clear', 'Effacer')}
          </Button>
        ) : null}
      </div>
      <div className="advanced-filters" id="more-filters" hidden={!history.expanded}>
        <Field label={t('Date basis', 'Filtrer sur')}>
          <Select
            value={history.dataDate ? 'data' : 'started'}
            onChange={(_, d) => change({ dataDate: d.value === 'data' })}
          >
            <option value="started">{t('Run start', 'Début de l’exécution')} (UTC)</option>
            <option value="data">{t('Data date', 'Date des données')} (UTC)</option>
          </Select>
        </Field>
        <Field label="Source">
          <Select value={history.source} onChange={(_, d) => change({ source: d.value })}>
            <option value="">{t('All sources', 'Toutes les sources')}</option>
            {Array.from(sources, ([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Integrity', 'Intégrité')}>
          <Select value={history.integrity} onChange={(_, d) => change({ integrity: d.value })}>
            <option value="">{t('All checks', 'Tous les contrôles')}</option>
            <option value="verified">{t(...states.verified)}</option>
            <option value="partial">{t(...states.partial)}</option>
            <option value="failed">{t('Failed checks', 'Contrôles échoués')}</option>
            <option value="missing">{t('No receipt', 'Sans preuve')}</option>
          </Select>
        </Field>
        <Field label={t('Last exercise', 'Dernier exercice')}>
          <Select value={history.exercise} onChange={(_, d) => change({ exercise: d.value })}>
            <option value="">{t('All attempts', 'Toutes les tentatives')}</option>
            <option value="none">{t('No recorded exercise', 'Aucun exercice enregistré')}</option>
            {options}
          </Select>
        </Field>
        {history.dataDate || history.exercise ? (
          <small>
            {t(
              'Data dates require a backup receipt. Last exercise matches verified copies across all dates and workspaces.',
              'La date des données exige un reçu de sauvegarde. Le dernier exercice concerne les copies vérifiées, toutes dates et tous espaces confondus.'
            )}
          </small>
        ) : null}
      </div>
      {invalid ? (
        <p className="problem" id="dates" role="alert">
          {t('End must not precede start.', 'La fin doit suivre le début.')}
        </p>
      ) : null}
    </>
  );
}
