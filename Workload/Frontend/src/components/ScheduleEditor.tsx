import { useId, useState } from 'react';
import {
  Button,
  Checkbox,
  Field,
  Input,
  Radio,
  RadioGroup,
  Select,
  Switch,
} from '@fluentui/react-components';
import { CalendarClockColor, CheckmarkCircleColor } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { errorText, utc } from '../model';
import {
  blankRule,
  canReadBook,
  canSchedule,
  changeSchedule,
  previewTimes,
  reconcile,
  ScheduleRepair,
  weekdays,
} from '../schedules';
import type { Rule } from '../types';
import { BookName, Feedback, Modal } from './common';
import './scheduling.css';

const messages: Record<string, string> = {
  'Enter a time in HH:mm format.': 'Saisissez une heure au format HH:mm.',
  'Select one or more weekdays.': 'Choisissez au moins un jour de la semaine.',
  'Choose an interval in minutes.': 'Choisissez un intervalle de 1 à 5 270 400 minutes.',
  'The schedule has expired.': 'Aucune date à venir. Vérifiez la période de validité.',
  'Unsupported recurrence.': 'Cette répétition n’est pas prise en charge.',
  'Enter a schedule name (1 to 100 characters).': 'Saisissez un nom de 1 à 100 caractères.',
  'Choose a linked backup notebook.': 'Choisissez un notebook de sauvegarde lié au plan.',
  'No permission to modify Fabric triggers.': 'Vous ne pouvez pas modifier les déclencheurs Fabric.',
  'Schedule no longer matches this plan.': 'L’horaire ne correspond plus à ce plan.',
  'Schedule no longer exists.': 'L’horaire n’existe plus.',
  'A schedule change is already in progress.': 'Une modification de la planification est déjà en cours.',
  'Fabric did not confirm this change. Refresh before retrying.':
    'Fabric n’a pas confirmé cette modification. Actualisez avant de réessayer.',
  'Unexpected Fabric schedule ID.': 'ID d’horaire Fabric inattendu.',
  'Deletion not confirmed. Check Fabric before retrying.':
    'Suppression non confirmée. Vérifiez l’horaire dans Fabric avant de réessayer.',
  'Reload the plan first.': 'Rechargez le plan avant de continuer.',
  'A matching Fabric schedule already exists. Review it before continuing.':
    'Un horaire Fabric identique existe déjà. Vérifiez-le avant de continuer.',
  'Schedule creation is unconfirmed. Retry the same change. If still unresolved, review the target in Fabric.':
    'Création non confirmée. Réessayez la même opération. Si le doute persiste, vérifiez la cible dans Fabric.',
  'Schedule reconciliation required. Check both notebooks in Fabric before retrying.':
    'Vérifiez les horaires des deux notebooks dans Fabric avant de réessayer.',
  'The new schedule is saved. Review the old trigger in Fabric.':
    'Le nouvel horaire est enregistré. Vérifiez l’ancien déclencheur dans Fabric.',
  'Linked schedule is unavailable. Check Fabric before making changes.':
    'L’horaire lié est indisponible. Vérifiez-le dans Fabric avant toute modification.',
  'Deleted in Fabric. Reload the plan and reconcile the remaining link.':
    'Horaire supprimé dans Fabric. Rechargez le plan et vérifiez le lien restant.',
};

export function useScheduleChange() {
  const {
      gateway,
      plan,
      perform,
      refresh,
      commit,
      notify,
      setPanel,
      dirty,
      writable,
      canExecute,
      refreshFailed,
    } = useEditor(),
    t = useWords();
  return (rule: Rule, remove = false) =>
    perform(t('Updating schedule', 'Mise à jour de la planification'), async () => {
      if (!writable || dirty || (!!rule.notebookId && (!canExecute || refreshFailed)))
        throw new Error(t('Reload the plan first.', 'Rechargez le plan.'));
      try {
        commit(await changeSchedule(gateway, plan, rule, remove));
        setPanel(undefined);
        notify({
          message: remove
            ? t('Schedule removed.', 'Horaire supprimé.')
            : !rule.notebookId
              ? t(
                  'Draft saved. It cannot run until linked.',
                  'Brouillon enregistré. Liez un notebook pour l’activer.'
                )
              : gateway.demo
                ? t('Sample schedule updated.', 'Horaire de démo mis à jour.')
                : t('Schedule confirmed by Fabric.', 'Horaire confirmé par Fabric.'),
        });
      } catch (error) {
        if (error instanceof ScheduleRepair && error.saved) {
          commit(error.saved);
          setPanel(undefined);
        }
        const detail = errorText(error);
        throw new Error(t(detail, messages[detail] ?? detail));
      } finally {
        await refresh();
      }
    });
}

const dayFR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
export default function ScheduleEditor() {
  const { busy, dirty, panel, show, plan, inventory, writable, gateway, canExecute, loading, refreshFailed } =
      useEditor(),
    t = useWords();
  const submit = useScheduleChange();
  const issueId = useId();
  const book = panel?.kind === 'edit' || panel?.kind === 'deployed' ? panel.book : undefined;
  const editing = panel?.kind === 'edit' ? panel.rule : undefined;
  const [mode, setMode] = useState(panel?.kind === 'edit' && panel.assign ? 'assign' : 'new');
  const [draft, setDraft] = useState<Rule>(
    () =>
      editing ?? {
        ...blankRule(),
        name: book ? t('Daily backup', 'Sauvegarde quotidienne') : '',
        notebookId: book?.id,
      }
  );
  const linked = plan.notebooks.filter(
    (b) =>
      canExecute &&
      !refreshFailed &&
      canSchedule(b) &&
      canReadBook(inventory, b.id) &&
      !!inventory.schedules[b.id]
  );
  const names = new Map([...plan.notebooks, ...inventory.available].map((n) => [n.id, n.name]));
  const name = (id: string) => names.get(id) ?? id;
  const candidates = reconcile(plan, inventory).rows.filter(
    (r) =>
      r.status === 'draft' ||
      (['active', 'paused'].includes(r.status) &&
        r.rule.notebookId !== book?.id &&
        linked.some((b) => b.id === r.rule.notebookId))
  );
  const [selection, choose] = useState('');
  const existing = selection || candidates[0]?.rule.id || '';
  const cancel = (
    <Button disabled={busy} onClick={() => show()}>
      {panel?.kind === 'deployed' ? t('Skip', 'Passer') : t('Cancel', 'Annuler')}
    </Button>
  );
  if (panel?.kind === 'delete')
    return (
      <Modal
        title={t('Delete schedule?', 'Supprimer la planification ?')}
        footer={
          <>
            {cancel}
            <Button
              appearance="primary"
              disabled={
                !writable ||
                busy ||
                dirty ||
                (!!panel.rule.remoteId && (loading || !linked.some((b) => b.id === panel.rule.notebookId)))
              }
              onClick={() => void submit(panel.rule, true)}
            >
              {t('Delete schedule', 'Supprimer')}
            </Button>
          </>
        }
      >
        <b>{panel.rule.name}</b>
        {panel.rule.remoteId ? (
          <>
            {panel.rule.notebookId ? (
              <p>
                RunNotebook · {name(panel.rule.notebookId)} · {panel.rule.notebookId}
              </p>
            ) : null}
            <p>
              {t(
                'This removes the trigger, not its notebook or past recovery points.',
                'Seul le déclencheur sera supprimé, sans toucher au notebook ni aux points de reprise.'
              )}
            </p>
            <code>{panel.rule.remoteId}</code>
          </>
        ) : (
          t('Remove this draft from the plan.', 'Supprimer ce brouillon du plan.')
        )}
      </Modal>
    );
  const deployed = panel?.kind === 'deployed';
  const assign = mode === 'assign';
  const chosen = candidates.find((c) => c.rule.id === existing)?.rule;
  const rule = assign && chosen ? { ...chosen, notebookId: book?.id } : draft;
  const update = (v: Partial<Rule>) => setDraft((d) => ({ ...d, ...v }));
  const title = deployed
    ? t('Notebook deployed', 'Notebook déployé')
    : assign
      ? t('Assign schedule', 'Affecter un horaire')
      : editing
        ? t('Edit schedule', 'Modifier la planification')
        : t('New schedule', 'Nouvelle planification');
  const current = assign ? chosen : editing;
  const previous = plan.notebooks.find((n) => n.id === current?.notebookId);
  const missing = !!rule.notebookId && !linked.some((b) => b.id === rule.notebookId);
  let next: Date[] = [],
    issue = '';
  try {
    next = previewTimes({ ...rule, name: rule.name || 'Preview' });
  } catch (e) {
    const detail = errorText(e);
    issue = t(detail, messages[detail] ?? detail);
  }
  const disabled =
    busy ||
    dirty ||
    !writable ||
    !rule.name.trim() ||
    !!issue ||
    missing ||
    (!!rule.notebookId && loading) ||
    (assign && !chosen);
  const cta = assign
    ? t('Assign schedule', 'Affecter')
    : !rule.notebookId
      ? t('Save draft', 'Enregistrer le brouillon')
      : editing
        ? t('Save changes', 'Enregistrer')
        : t('Create schedule', 'Créer');
  return (
    <Modal
      title={title}
      drawer={!deployed}
      footer={
        <>
          {cancel}
          <Button appearance="primary" disabled={disabled} onClick={() => void submit(rule)}>
            {cta}
          </Button>
        </>
      }
    >
      {book ? (
        <>
          <div className="row">
            {deployed ? <CheckmarkCircleColor fontSize={24} /> : null}
            <BookName book={book} />
          </div>
          {deployed ? (
            <p>
              {t(
                'No job was started. Schedule this notebook now or run it manually later.',
                'Aucune exécution lancée. Planifiez le notebook ou lancez-le manuellement plus tard.'
              )}
            </p>
          ) : null}
        </>
      ) : null}
      {book && !editing ? (
        <RadioGroup
          aria-label={t('Schedule action', 'Action')}
          value={mode}
          onChange={(_, d) => setMode(d.value)}
        >
          <Radio value="new" label={t('Create a new schedule', 'Créer une planification')} />
          <Radio
            value="assign"
            disabled={!candidates.length}
            label={t('Assign to an existing schedule', 'Affecter à un horaire existant')}
          />
        </RadioGroup>
      ) : null}
      {assign ? (
        <Field label={t('Existing schedule', 'Horaire existant')}>
          <Select value={existing} onChange={(_, d) => choose(d.value)}>
            {candidates.map(({ rule: r }) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {candidates.some(({ rule: other }) => other.id !== r.id && other.name === r.name)
                  ? ` · ${r.id}`
                  : ''}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <>
          <Field
            label={t('Schedule name', 'Nom de la planification')}
            required
            hint={
              !draft.name.trim()
                ? t('Name this schedule before saving.', 'Nommez cet horaire avant l’enregistrement.')
                : undefined
            }
          >
            <Input value={draft.name} maxLength={100} onChange={(_, d) => update({ name: d.value })} />
          </Field>
          {!book ? (
            <Field
              label="Notebook"
              hint={
                !canExecute
                  ? t(
                      'Local drafts only. Workspace write access is required.',
                      'Brouillons uniquement. Un accès en écriture à l’espace est requis.'
                    )
                  : undefined
              }
            >
              <Select
                disabled={!canExecute}
                value={draft.notebookId ?? ''}
                onChange={(_, d) => update({ notebookId: d.value || undefined })}
              >
                {!editing?.notebookId ? (
                  <option value="">{t('No notebook (draft only)', 'Aucun notebook (brouillon)')}</option>
                ) : null}
                {linked.map((b) => (
                  <option key={b.id} value={b.id}>
                    {name(b.id)}
                    {linked.some((other) => other.id !== b.id && name(other.id) === name(b.id))
                      ? ` · ${b.id}`
                      : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="fields">
            <Field label={t('Repeat', 'Répéter')}>
              <Select
                value={draft.cadence}
                onChange={(_, d) => update({ cadence: d.value as Rule['cadence'] })}
              >
                <option value="Daily">{t('Daily', 'Tous les jours')}</option>
                <option value="Weekly">{t('Weekly', 'Chaque semaine')}</option>
                <option value="Cron">{t('Interval', 'Intervalle')}</option>
              </Select>
            </Field>
            {draft.cadence === 'Cron' ? (
              <Field
                required
                label={t('Every (minutes)', 'Toutes les (minutes)')}
                hint={t(
                  'Fixed intervals only. One-time runs and CRON expressions are not supported.',
                  'Intervalle fixe uniquement. Les exécutions uniques et expressions CRON ne sont pas prises en charge.'
                )}
              >
                <Input
                  type="number"
                  min={1}
                  max={5270400}
                  aria-invalid={!!issue}
                  aria-describedby={issue ? issueId : undefined}
                  value={String(draft.minutes || '')}
                  onChange={(_, d) => update({ minutes: Number(d.value) })}
                />
              </Field>
            ) : (
              <Field required label={t('Time (UTC)', 'Heure (UTC)')}>
                <Input
                  type="time"
                  value={draft.time}
                  onChange={(_, d) => update({ time: d.value })}
                  aria-invalid={!draft.time}
                  aria-describedby={!draft.time ? issueId : undefined}
                />
              </Field>
            )}
          </div>
          {draft.cadence === 'Weekly' ? (
            <fieldset
              className="weekdays"
              aria-invalid={!draft.days.length}
              aria-describedby={!draft.days.length ? issueId : undefined}
            >
              <legend>{t('Weekdays', 'Jours de la semaine')}</legend>
              {[1, 2, 3, 4, 5, 6, 0].map((i) => (
                <Checkbox
                  key={i}
                  label={t(weekdays[i].slice(0, 3), dayFR[i])}
                  checked={draft.days.includes(weekdays[i])}
                  onChange={(_, d) =>
                    update({
                      days: d.checked
                        ? [...draft.days, weekdays[i]]
                        : draft.days.filter((day) => day !== weekdays[i]),
                    })
                  }
                />
              ))}
            </fieldset>
          ) : null}
          <details>
            <summary>{t('Start and end (UTC)', 'Début et fin (UTC)')}</summary>
            <div className="stack">
              <Field label={t('Not before', 'À partir de')}>
                <Input
                  type="datetime-local"
                  value={draft.start?.slice(0, 16) ?? ''}
                  onChange={(_, d) => update({ start: d.value ? d.value + ':00' : undefined })}
                />
              </Field>
              <Field
                label={t('End', 'Fin')}
                hint={t(
                  'Default: one year from the first run.',
                  'Par défaut : un an après le premier lancement.'
                )}
              >
                <Input
                  type="datetime-local"
                  value={draft.end?.slice(0, 16) ?? ''}
                  onChange={(_, d) => update({ end: d.value ? d.value + ':00' : undefined })}
                />
              </Field>
            </div>
          </details>
          {draft.notebookId ? (
            <Switch
              checked={draft.enabled}
              onChange={(_, d) => update({ enabled: d.checked })}
              label={t('Enable this schedule', 'Activer cette planification')}
            />
          ) : null}
        </>
      )}
      {previous && previous.id !== rule.notebookId ? (
        <Feedback>
          {t('Replaces the trigger on', 'Remplace le déclencheur de')} {name(previous.id)} · {previous.id}.
        </Feedback>
      ) : null}
      {rule.notebookId ? (
        <div className="trigger-target">
          <b>RunNotebook · {name(rule.notebookId)}</b>
          <small>
            {gateway.context.workspace.name} · {rule.notebookId}
          </small>
          <small>
            {t('Plan', 'Plan')} · {plan.itemId}
          </small>
        </div>
      ) : null}
      {missing && !loading ? (
        <Feedback error>
          {t(
            'Notebook unavailable. Refresh the inventory.',
            'Notebook indisponible. Actualisez l’inventaire.'
          )}
        </Feedback>
      ) : null}
      {issue ? (
        <div id={issueId}>
          <Feedback error>{issue}</Feedback>
        </div>
      ) : (
        <div className="occurrences">
          <h3>
            <CalendarClockColor /> {t('Next times', 'Prochaines dates')} (UTC)
          </h3>
          {next.map((date) => (
            <span key={date.valueOf()}>{utc(date.toISOString())}</span>
          ))}
          <small>
            {!rule.notebookId
              ? t('Draft only. It will not run.', 'Un brouillon ne se déclenche pas.')
              : !rule.enabled
                ? t('Preview only. The trigger is paused.', 'Aperçu uniquement. Déclencheur en pause.')
                : gateway.demo
                  ? t(
                      'Demo: no Fabric trigger will be created.',
                      'Démo : aucun déclencheur Fabric ne sera créé.'
                    )
                  : t(
                      'Uses the identity that saves the Fabric schedule.',
                      'Utilise le compte qui enregistre la planification Fabric.'
                    )}
          </small>
        </div>
      )}
    </Modal>
  );
}
