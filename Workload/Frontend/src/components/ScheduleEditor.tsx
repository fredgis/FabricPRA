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

export function useScheduleChange() {
  const {
      gateway,
      basePlan: plan,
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
    perform(t('Updating schedule'), async () => {
      if (!writable || dirty || (!!rule.notebookId && (!canExecute || refreshFailed)))
        throw new Error(t('Reload the plan first.'));
      try {
        commit(await changeSchedule(gateway, plan, rule, remove));
        setPanel(undefined);
        notify({
          message: remove
            ? t('Schedule removed.')
            : !rule.notebookId
              ? t('Draft saved. It cannot run until linked.')
              : gateway.demo
                ? t('Sample schedule updated.')
                : t('Schedule confirmed by Fabric.'),
        });
      } catch (error) {
        if (error instanceof ScheduleRepair && error.saved) {
          commit(error.saved);
          setPanel(undefined);
        }
        const detail = errorText(error);
        throw new Error(t(detail));
      } finally {
        await refresh();
      }
    });
}

export default function ScheduleEditor() {
  const {
      busy,
      dirty,
      panel,
      show,
      basePlan: plan,
      inventory,
      writable,
      gateway,
      canExecute,
      loading,
      refreshFailed,
    } = useEditor(),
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
        name: book ? t('Daily backup') : '',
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
      {panel?.kind === 'deployed' ? t('Skip') : t('Cancel')}
    </Button>
  );
  if (panel?.kind === 'delete')
    return (
      <Modal
        title={t('Delete schedule?')}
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
              {t('Delete schedule')}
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
            <p>{t('This removes the trigger, not its notebook or past recovery points.')}</p>
            <code>{panel.rule.remoteId}</code>
          </>
        ) : (
          t('Remove this draft from the plan.')
        )}
      </Modal>
    );
  const deployed = panel?.kind === 'deployed';
  const assign = mode === 'assign';
  const chosen = candidates.find((c) => c.rule.id === existing)?.rule;
  const rule = assign && chosen ? { ...chosen, notebookId: book?.id } : draft;
  const update = (v: Partial<Rule>) => setDraft((d) => ({ ...d, ...v }));
  const title = deployed
    ? t('Notebook deployed')
    : assign
      ? t('Assign schedule')
      : editing
        ? t('Edit schedule')
        : t('New schedule');
  const current = assign ? chosen : editing;
  const previous = plan.notebooks.find((n) => n.id === current?.notebookId);
  const missing = !!rule.notebookId && !linked.some((b) => b.id === rule.notebookId);
  let next: Date[] = [],
    issue = '';
  try {
    next = previewTimes({ ...rule, name: rule.name || 'Preview' });
  } catch (e) {
    const detail = errorText(e);
    issue = t(detail);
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
    ? t('Assign schedule')
    : !rule.notebookId
      ? t('Save draft')
      : editing
        ? t('Save changes')
        : t('Create schedule');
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
            <p>{t('No job was started. Schedule this notebook now or run it manually later.')}</p>
          ) : null}
        </>
      ) : null}
      {book && !editing ? (
        <RadioGroup aria-label={t('Schedule action')} value={mode} onChange={(_, d) => setMode(d.value)}>
          <Radio value="new" label={t('Create a new schedule')} />
          <Radio value="assign" disabled={!candidates.length} label={t('Assign to an existing schedule')} />
        </RadioGroup>
      ) : null}
      {assign ? (
        <Field label={t('Existing schedule')}>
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
            label={t('Schedule name')}
            required
            hint={!draft.name.trim() ? t('Name this schedule before saving.') : undefined}
          >
            <Input value={draft.name} maxLength={100} onChange={(_, d) => update({ name: d.value })} />
          </Field>
          {!book ? (
            <Field
              label="Notebook"
              hint={!canExecute ? t('Local drafts only. Workspace write access is required.') : undefined}
            >
              <Select
                disabled={!canExecute}
                value={draft.notebookId ?? ''}
                onChange={(_, d) => update({ notebookId: d.value || undefined })}
              >
                {!editing?.notebookId ? <option value="">{t('No notebook (draft only)')}</option> : null}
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
            <Field label={t('Repeat')}>
              <Select
                value={draft.cadence}
                onChange={(_, d) => update({ cadence: d.value as Rule['cadence'] })}
              >
                <option value="Daily">{t('Daily')}</option>
                <option value="Weekly">{t('Weekly')}</option>
                <option value="Cron">{t('Interval')}</option>
              </Select>
            </Field>
            {draft.cadence === 'Cron' ? (
              <Field
                required
                label={t('Every (minutes)')}
                hint={t('Fixed intervals only. One-time runs and CRON expressions are not supported.')}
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
              <Field required label={t('Time (UTC)')}>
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
              <legend>{t('Weekdays')}</legend>
              {[1, 2, 3, 4, 5, 6, 0].map((i) => (
                <Checkbox
                  key={i}
                  label={t(weekdays[i].slice(0, 3))}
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
            <summary>{t('Start and end (UTC)')}</summary>
            <div className="stack">
              <Field label={t('Not before')}>
                <Input
                  type="datetime-local"
                  value={draft.start?.slice(0, 16) ?? ''}
                  onChange={(_, d) => update({ start: d.value ? d.value + ':00' : undefined })}
                />
              </Field>
              <Field label={t('End')} hint={t('Default: one year from the first run.')}>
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
              label={t('Enable this schedule')}
            />
          ) : null}
        </>
      )}
      {previous && previous.id !== rule.notebookId ? (
        <Feedback>
          {t('Replaces the trigger on')} {name(previous.id)} · {previous.id}.
        </Feedback>
      ) : null}
      {rule.notebookId ? (
        <div className="trigger-target">
          <b>RunNotebook · {name(rule.notebookId)}</b>
          <small>
            {gateway.context.workspace.name} · {rule.notebookId}
          </small>
          <small>
            {t('Plan')} · {plan.itemId}
          </small>
        </div>
      ) : null}
      {missing && !loading ? (
        <Feedback error>{t('Notebook unavailable. Refresh the inventory.')}</Feedback>
      ) : null}
      {issue ? (
        <div id={issueId}>
          <Feedback error>{issue}</Feedback>
        </div>
      ) : (
        <div className="occurrences">
          <h3>
            <CalendarClockColor /> {t('Next times')} (UTC)
          </h3>
          {next.map((date) => (
            <span key={date.valueOf()}>{utc(date.toISOString())}</span>
          ))}
          <small>
            {!rule.notebookId
              ? t('Draft only. It will not run.')
              : !rule.enabled
                ? t('Preview only. The trigger is paused.')
                : gateway.demo
                  ? t('Demo: no Fabric trigger will be created.')
                  : t('Uses the identity that saves the Fabric schedule.')}
          </small>
        </div>
      )}
    </Modal>
  );
}
