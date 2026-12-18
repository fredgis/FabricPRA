import { useState } from 'react';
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
import { blankRule, changeSchedule, previewTimes, reconcile, weekdays } from '../schedules';
import type { Rule } from '../types';
import { BookName, Feedback, Modal } from './common';

export function useScheduleChange() {
  const { gateway, plan, perform, refresh, commit, notify, setPanel, dirty, writable } = useEditor(),
    t = useWords();
  return (rule: Rule, remove = false) =>
    perform(t('Updating schedule', 'Mise à jour de la planification'), async () => {
      if (!writable || dirty || (await gateway.load()).revision !== plan.revision)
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
      } finally {
        await refresh();
      }
    });
}

const dayFR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
export default function ScheduleEditor() {
  const { busy, panel, show, plan, inventory, writable, gateway } = useEditor(),
    t = useWords();
  const submit = useScheduleChange();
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
  const candidates = reconcile(plan, inventory).rows.filter(
    (r) => r.status === 'draft' || (['active', 'paused'].includes(r.status) && r.rule.notebookId !== book?.id)
  );
  const [existing, choose] = useState(candidates[0]?.rule.id ?? '');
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
              disabled={!writable || busy}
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
  const linked = plan.notebooks.filter((b) => !b.restore && inventory.available.some((n) => n.id === b.id));
  const missing = !!rule.notebookId && !linked.some((b) => b.id === rule.notebookId);
  let next: Date[] = [],
    issue = '';
  try {
    next = previewTimes({ ...rule, name: rule.name || 'Preview' });
  } catch (e) {
    issue = errorText(e);
  }
  const disabled = busy || !writable || !rule.name.trim() || !!issue || missing || (assign && !chosen);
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
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <>
          <Field label={t('Schedule name', 'Nom de la planification')} required>
            <Input value={draft.name} maxLength={100} onChange={(_, d) => update({ name: d.value })} />
          </Field>
          {!book ? (
            <Field label="Notebook">
              <Select
                value={draft.notebookId ?? ''}
                onChange={(_, d) => update({ notebookId: d.value || undefined })}
              >
                {!editing?.notebookId ? (
                  <option value="">{t('No notebook (draft only)', 'Aucun notebook (brouillon)')}</option>
                ) : null}
                {linked.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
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
              <Field required label={t('Every (minutes)', 'Toutes les (minutes)')}>
                <Input
                  type="number"
                  min={1}
                  value={String(draft.minutes || '')}
                  onChange={(_, d) => update({ minutes: Number(d.value) })}
                />
              </Field>
            ) : (
              <Field required label={t('Time (UTC)', 'Heure (UTC)')}>
                <Input type="time" value={draft.time} onChange={(_, d) => update({ time: d.value })} />
              </Field>
            )}
          </div>
          {draft.cadence === 'Weekly' ? (
            <fieldset className="weekdays">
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
          {t('Replaces the trigger on', 'Remplace le déclencheur de')} {previous.name}.
        </Feedback>
      ) : null}
      {missing ? (
        <Feedback error>
          {t(
            'Notebook unavailable. Refresh the inventory.',
            'Notebook indisponible. Actualisez l’inventaire.'
          )}
        </Feedback>
      ) : null}
      {issue ? (
        <Feedback error>{issue}</Feedback>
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
