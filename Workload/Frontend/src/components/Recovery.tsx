import { useEffect, useState, useRef } from 'react';
import { recoveryReport } from '../recoveryReport';
import { Button, Field, Input, Select, Checkbox } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowDownloadRegular,
  BeakerRegular,
  ClockColor,
  DatabaseColor,
  HistoryColor,
  MapRegular,
  ShieldCheckmarkColor,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import {
  count,
  definitionKey,
  displayDuration,
  errorText,
  manifestPath,
  metrics,
  objectives,
  pendingFor,
  receiptStatus,
  recoveryPaths,
  utc,
} from '../model';
import { exerciseId, expiredEvidence, resumeEligible } from '../recoveryEvidence';
import { monitoredPlan } from '../recoveryScope';
import { backupKey } from '../insights';
import type { Deployment, Item, Run, Target } from '../types';
import { BookLink, BookName, bytes, Clock, Feedback, Modal, saveFile, State, states } from './common';
import { RecoveryActions } from './RecoveryActions';
import { FileSummary, ObjectChecks, RunJournal, timestamp } from './TransferEvidence';

function originOf(run: Run, runs: Run[]) {
  const restore = run.book.restore;
  if (!restore) return run;
  return runs.find(
    (candidate) =>
      !candidate.book.restore &&
      candidate.status === 'verified' &&
      candidate.receipt?.point === restore.point &&
      candidate.receipt.hash === restore.digest
  );
}

function Details({ run: selected }: { run: Run }) {
  const { plan, inventory, gateway, show, canExecute, busy, dirty, refreshFailed } = useEditor(),
    t = useWords();
  const [cleaned, setCleaned] = useState<string>();
  const run = inventory.runs.find((r) => r.id === selected.id && r.book.id === selected.book.id) ?? selected;
  const other = inventory.runs.filter((r) => r.book.id === run.book.id).slice(0, 10);
  const {
    receipt,
    book: { restore },
  } = run;
  const expired = expiredEvidence(run, gateway.sampleTime ?? Date.now());
  const stale = refreshFailed || inventory.staleBooks?.includes(run.book.id);
  const pending = pendingFor(plan, run.book.id);
  const blocked = busy || dirty || !!pending || !!stale || !canExecute;
  const valid =
    !!receipt &&
    run.status === 'verified' &&
    !restore &&
    !expired &&
    receiptStatus(receipt, run.book, plan.itemId) === 'verified';
  const resume = resumeEligible(run) && !cleaned;
  const origin = originOf(run, inventory.runs);
  const lastGood = metrics(
    inventory.runs.filter((r) => r.book.id === run.book.id),
    gateway.sampleTime
  ).latest;
  return (
    <Modal
      drawer
      title={t('Execution details')}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Close')}
          </Button>
          {(valid || (resume && origin)) && canExecute ? (
            <Button
              appearance="primary"
              disabled={blocked}
              icon={<BeakerRegular />}
              onClick={() => show({ kind: 'restore', run })}
            >
              {resume ? t('Resume test') : t('Test restore')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="row">
        <BookName book={run.book} />
        <State status={run.status} />
        {!restore ? (
          <Button
            size="small"
            icon={<MapRegular />}
            onClick={() => show({ kind: 'map', selection: { kind: 'backup', key: backupKey(run) } })}
          >
            {t('Backup map')}
          </Button>
        ) : null}
      </div>
      <FileSummary run={run} />
      {run.message ? <Feedback error={run.status === 'failed'}>{run.message}</Feedback> : null}
      {stale ? <Feedback error>{t('History is out of date. Refresh before continuing.')}</Feedback> : null}
      {!valid && !restore ? (
        <Feedback>
          {expired
            ? t('This recovery point has expired. Choose another verified copy.')
            : run.status === 'partial'
              ? t('This incomplete copy did not replace the last verified point.')
              : !receipt
                ? t('No verified manifest is available. This run cannot be restored.')
                : t('Only a complete, verified backup is eligible for a restore test.')}
          {lastGood && lastGood.id !== run.id ? (
            <Button size="small" onClick={() => show({ kind: 'detail', run: lastGood })}>
              {t('View last verified copy')}
            </Button>
          ) : null}
        </Feedback>
      ) : null}
      {restore ? (
        <Feedback>
          {cleaned
            ? t('Verified test files removed. The original receipt is retained.')
            : run.status === 'verified'
              ? t('Isolated test verified. The backup is unchanged.')
              : resume
                ? origin
                  ? t('Test incomplete. Simulate again to check the saved transfers before resuming.')
                  : t('The matching verified point is unavailable. Resume is blocked.')
                : t('Only verified, journaled test results can be removed.')}
        </Feedback>
      ) : null}
      {dirty || pending ? (
        <small>{t('Save changes and resolve pending runs before continuing.')}</small>
      ) : null}
      {restore && !run.book.generator ? (
        <small>{t('This earlier test has no ownership journal. Resume and cleanup are unavailable.')}</small>
      ) : null}
      {!cleaned ? <RecoveryActions run={run} disabled={blocked} onCleaned={setCleaned} /> : null}
      <ObjectChecks run={run} />
      <RunJournal run={run} cleaned={cleaned} />
      <dl className="facts">
        <dt>{t('Job duration')}</dt>
        <dd>
          <Clock run={run} />
        </dd>
        <dt>{t('Execution ID')}</dt>
        <dd>
          <code>{run.id}</code>
        </dd>
        <dt>{t('Workspace')}</dt>
        <dd>{run.book.restore?.target.workspace.name ?? gateway.context.workspace.name}</dd>
        <dt>Destination</dt>
        <dd>
          {restore?.target.lake.name ??
            `${run.book.destination.account}/${run.book.destination.container}/${run.book.destination.prefix}`}
        </dd>
        {restore ? (
          <>
            <dt>{t('Backup point')}</dt>
            <dd>
              <code>{restore.point}</code>
            </dd>
            <dt>{t('Exercise ID')}</dt>
            <dd>
              <code>{exerciseId(restore)}</code>
            </dd>
          </>
        ) : null}
        {run.book.retry ? (
          <>
            <dt>{t('Retried point')}</dt>
            <dd>
              <code>{run.book.retry.point}</code>
            </dd>
          </>
        ) : null}
      </dl>
      {other.length > 1 ? (
        <div className="row">
          <HistoryColor aria-hidden fontSize={22} />
          {t('Recent runs')}
          <div className="timeline">
            {other.reverse().map((r) => (
              <button
                key={r.id}
                className={r.status}
                aria-pressed={run.id === r.id}
                title={utc(r.started)}
                aria-label={`${utc(r.started)} UTC: ${t(states[r.status])}`}
                onClick={() => show({ kind: 'detail', run: r })}
              />
            ))}
          </div>
        </div>
      ) : null}
      {receipt ? (
        <>
          <dl className="facts">
            <dt>{restore ? t('Attempt') : t('Point')}</dt>
            <dd>
              <code>{receipt.point}</code>
            </dd>
            {!restore ? (
              <>
                <dt>{t('ADLS point folder')}</dt>
                <dd>
                  <code>
                    {manifestPath(run.book.destination, plan.itemId, receipt.point).slice(
                      0,
                      -'manifest.json'.length
                    )}
                  </code>
                  {run.book.generator === '0.7.0' ? (
                    <small>{t('Open RECOVERY.txt here for the manual recovery map.')}</small>
                  ) : null}
                </dd>
              </>
            ) : null}
            <dt>SHA-256</dt>
            <dd>
              <code>{receipt.hash}</code>
            </dd>
          </dl>
          <Button
            icon={<ArrowDownloadRegular />}
            onClick={() =>
              saveFile(
                `PRA-${run.id}.json`,
                JSON.stringify(
                  {
                    demo: gateway.demo,
                    jobId: run.id,
                    started: run.started,
                    ended: run.ended,
                    status: run.status,
                    fabricStatus: run.fabricStatus,
                    invokeType: run.invokeType,
                    restore,
                    retry: run.book.retry,
                    receipt,
                    cleaned,
                  },
                  null,
                  2
                )
              )
            }
          >
            {t('Download receipt')}
          </Button>
        </>
      ) : null}
      {!gateway.demo ? <BookLink book={run.book}>{t('Open notebook in Fabric')}</BookLink> : null}
    </Modal>
  );
}

function Restore({ run: selected }: { run: Run }) {
  const {
      plan,
      gateway,
      inventory,
      show,
      busy,
      dirty,
      canExecute,
      refreshFailed,
      perform,
      commands,
      commit,
      submitted,
    } = useEditor(),
    t = useWords();
  const previous = selected.book.restore ? selected : undefined;
  const run = originOf(selected, inventory.runs);
  const [spaces, setSpaces] = useState<Item[]>();
  const [workspace, setWorkspace] = useState<Item>();
  const [lakes, setLakes] = useState<(Item & { schema: string })[]>();
  const [target, selectTarget] = useState<Target | undefined>(previous?.book.restore?.target);
  const [preview, simulate] = useState<Deployment>();
  const [reviewedAt, setReviewedAt] = useState('');
  const [failure, fail] = useState('');
  const [confirming, confirm] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (previous) return;
    let live = true;
    fail('');
    gateway
      .workspaces()
      .then((result) => {
        if (live) setSpaces(result);
      })
      .catch((e) => {
        if (live) fail(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [gateway, attempt, previous]);
  useEffect(() => {
    let live = true;
    if (workspace)
      gateway
        .lakes(workspace.id)
        .then((result) => {
          if (live) setLakes(result);
        })
        .catch((e) => {
          if (live) fail(errorText(e));
        });
    return () => {
      live = false;
    };
  }, [workspace, gateway, attempt]);
  if (
    !run?.receipt ||
    run.status !== 'verified' ||
    expiredEvidence(run, gateway.sampleTime ?? Date.now()) ||
    receiptStatus(run.receipt, run.book, plan.itemId) !== 'verified'
  )
    return (
      <Modal drawer title={t('Test restore')} footer={<Button onClick={() => show()}>{t('Close')}</Button>}>
        <Feedback error>{t('Select a complete, unexpired backup with a matching manifest.')}</Feedback>
      </Modal>
    );
  const restore = preview?.restore;
  const paths = restore ? recoveryPaths(preview.sources, restore.target, exerciseId(restore)) : [];
  const reused = restore?.resume?.checkpoints.filter(Boolean).length ?? 0;
  const blocked =
    !canExecute ||
    dirty ||
    !!pendingFor(plan, selected.book.id) ||
    refreshFailed ||
    inventory.staleBooks?.includes(selected.book.id);
  const act = () => {
    if (!target || blocked) return;
    if (confirming && preview) {
      void perform(t('Submitting test restore'), async () => {
        try {
          submitted(await commands.restore(plan, run, preview, commit, previous));
        } catch (e) {
          confirm(false);
          simulate(undefined);
          throw new Error(t(`Review and simulate again. ${errorText(e)}`));
        }
      });
    } else if (preview) confirm(true);
    else
      void perform(t('Checking the manifest and target'), async () => {
        simulate(await commands.simulate(plan, run, target, undefined, previous));
        setReviewedAt(new Date(gateway.sampleTime ?? Date.now()).toISOString());
      });
  };
  return (
    <Modal
      drawer
      title={confirming ? t('Confirm isolated restore') : previous ? t('Resume test') : t('Test restore')}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Cancel')}
          </Button>
          {confirming ? (
            <Button disabled={busy} onClick={() => confirm(false)}>
              {t('Back')}
            </Button>
          ) : null}
          <Button disabled={busy || blocked || !target || !!failure} appearance="primary" onClick={act}>
            {confirming
              ? previous
                ? t('Resume verified transfers')
                : t('Run restore test')
              : preview
                ? t('Continue')
                : t('Simulate')}
          </Button>
        </>
      }
    >
      <div className="point safe">
        <ShieldCheckmarkColor aria-hidden />
        <div>
          <h3>{t('Verified recovery point')}</h3>
          {utc(run.receipt.asOf)} UTC · {bytes(count(run, 'bytes'))}
          <small>{run.receipt.point}</small>
          <small>
            ADLS: {run.book.destination.account}/{run.book.destination.container}/
            {run.book.destination.prefix}
          </small>
        </div>
      </div>
      <FileSummary run={run} />
      {blocked ? (
        <Feedback error>{t('Check permissions, history and pending changes before restoring.')}</Feedback>
      ) : null}
      {(confirming || previous) && target ? (
        <>
          <h3>
            <DatabaseColor aria-hidden fontSize={22} /> {target.workspace.name} / {target.lake.name}
          </h3>
          {previous?.book.restore ? (
            <p>
              {t('Original exercise')}: <code>{exerciseId(previous.book.restore)}</code>.{' '}
              {t(
                'The target is fixed. Verified objects are checked in place. An unknown object blocks the test.'
              )}
            </p>
          ) : null}
          {confirming ? (
            <p>
              {t(
                'This creates and runs a notebook in the recovery workspace. It writes only new objects and a separate receipt. Existing data is never replaced.'
              )}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p>
            {t(
              'Choose a different workspace. Simulation reads metadata only. No notebook is created or started.'
            )}
          </p>
          <Field required label={t('Recovery workspace')}>
            <Select
              disabled={busy || !spaces?.length}
              value={workspace?.id ?? ''}
              onChange={(_, d) => {
                setWorkspace(spaces?.find((w) => w.id === d.value));
                selectTarget(undefined);
                simulate(undefined);
                setLakes(undefined);
                fail('');
              }}
            >
              <option value="">
                {!spaces
                  ? t('Loading...')
                  : spaces.length
                    ? t('Select a workspace')
                    : t('No other workspace available')}
              </option>
              {spaces?.map((w) => (
                <option value={w.id} key={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field required label={t('Target lakehouse')}>
            <Select
              disabled={busy || !lakes?.length}
              value={target?.lake.id ?? ''}
              onChange={(_, d) => {
                const lake = lakes?.find((l) => l.id === d.value);
                simulate(undefined);
                selectTarget(lake && workspace ? { workspace, lake, schema: lake.schema } : undefined);
              }}
            >
              <option value="">
                {workspace && !lakes
                  ? t('Loading...')
                  : lakes && !lakes.length
                    ? t('No lakehouse available')
                    : t('Select a lakehouse')}
              </option>
              {lakes?.map((l) => (
                <option value={l.id} key={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          {failure ? (
            <Feedback error>
              {failure} <Button onClick={() => retry(attempt + 1)}>{t('Retry')}</Button>
            </Feedback>
          ) : null}
        </>
      )}
      {preview && restore ? (
        <>
          <Feedback>
            <strong>
              {t('Simulation')} · {timestamp(reviewedAt)}
            </strong>
            <br />
            {gateway.demo
              ? t('Simulated checks passed on sample data.')
              : t(
                  'Manifest, object metadata, permissions and target conflicts checked. Spark will verify the content.'
                )}{' '}
            {t('No data written.')}
          </Feedback>
          <Button
            size="small"
            icon={<ArrowDownloadRegular />}
            onClick={() =>
              saveFile(
                `PRA-simulation-${restore.attempt}.json`,
                JSON.stringify(
                  {
                    demo: gateway.demo,
                    operation: 'simulation',
                    simulatedAt: reviewedAt,
                    written: false,
                    plan: plan.itemId,
                    point: restore.point,
                    digest: restore.digest,
                    target: restore.target,
                    exercise: exerciseId(restore),
                    sources: run.receipt?.checks,
                    paths,
                    checkpoints: restore.resume?.checkpoints,
                  },
                  null,
                  2
                )
              )
            }
          >
            {t('Download simulation')}
          </Button>
          <h3>
            {t('Objects to create')} ({paths.length - reused}){reused ? ` · ${t('Recheck')} (${reused})` : ''}
          </h3>
          <ObjectChecks run={run} preview={preview} />
        </>
      ) : null}
      <small>{t('Files and Delta snapshots only. No workspace, permission or report recovery.')}</small>
    </Modal>
  );
}

function Gauge({ title, ms, goal, stale }: { title: string; ms?: number; goal: number; stale?: boolean }) {
  const t = useWords();
  const ratio = goal && ms !== undefined && !stale ? ms / (goal * 60000) : undefined;
  return (
    <div className={`gauge ${ratio === undefined ? '' : ratio > 1 ? 'attention' : 'ok'}`}>
      <h3>{title}</h3>
      <div className="gauge-value">
        {ms == null ? t('Not measured') : displayDuration(ms, t('en-US'))}{' '}
        {goal > 0 ? <small>/ {displayDuration(goal * 60000, t('en-US'))}</small> : null}
      </div>
      <div className="scale" aria-hidden>
        <span style={{ width: `${Math.min(100, 50 * (ratio ?? 0))}%` }} />
        <i />
      </div>
      {!goal
        ? t('Not configured')
        : stale
          ? t('Stale evidence')
          : ratio === undefined
            ? t('No matching evidence')
            : ratio > 1
              ? `${t('Over target by')} ${displayDuration((ms ?? 0) - goal * 60000, t('en-US'))}`
              : t('Within target')}
    </div>
  );
}

function Objectives() {
  const { panel, recovery, policyPlan, basePlan } = useEditor();
  const [monitorId, setMonitorId] = useState(basePlan.objectiveNotebookId ?? '');
  const managing = panel?.kind === 'alerts';
  const plan = managing
    ? monitoredPlan({ ...basePlan, objectiveNotebookId: monitorId || undefined })
    : panel?.kind === 'objectives' && panel.monitored
      ? policyPlan
      : recovery.plan;
  const otherScope = definitionKey(plan) !== definitionKey(policyPlan);
  const ownerInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (panel?.kind !== 'alerts') return;
    const frame = requestAnimationFrame(() => ownerInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [panel?.kind]);
  const {
      gateway,
      inventory,
      show,
      persist,
      busy,
      writable,
      dirty,
      refresh,
      loading,
      observedAt,
      refreshFailed,
      perform,
    } = useEditor(),
    t = useWords();
  const [rpo, setRpo] = useState(plan.rpo),
    [rto, setRto] = useState(plan.rto);
  const [days, setDays] = useState(plan.maxExerciseDays ?? 30);
  const [retention, setRetention] = useState(plan.evidenceRetentionDays ?? 90);
  const [owner, setOwner] = useState(plan.objectiveOwner ?? '');
  const [shared, setShared] = useState(!!plan.sharedAlerts);
  const [archived, setArchived] = useState('');
  const invalidOwner = !!owner && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(owner);
  const dashboard = panel?.kind === 'objectives' && !panel.monitored;
  const now = (dashboard ? recovery.at : observedAt) ?? gateway.sampleTime ?? Date.now();
  const runs = dashboard ? recovery.runs : inventory.runs;
  const { latest, exercise, age, elapsed, stale } = objectives(plan, runs, now);
  const changed =
    monitorId !== (basePlan.objectiveNotebookId ?? '') ||
    plan.rpo !== rpo ||
    plan.rto !== rto ||
    days !== (plan.maxExerciseDays ?? 30) ||
    retention !== (plan.evidenceRetentionDays ?? 90) ||
    owner !== (plan.objectiveOwner ?? '') ||
    (!!owner && shared) !== !!plan.sharedAlerts;
  const incomplete = refreshFailed || !!inventory.staleBooks?.length || !!inventory.problems.length;
  const cannotExport = changed || dirty || busy || loading || incomplete || !observedAt;
  const recalculate = () =>
    perform(t('Refreshing evidence'), async () => {
      await refresh(true);
    });
  const exportReport = (text: boolean, archive = false) => {
    const report = recoveryReport(plan, runs, now, gateway.demo);
    if (archive && gateway.archiveReport)
      return void perform(t('Archiving report'), async () => {
        setArchived('');
        setArchived(await gateway.archiveReport!(plan, JSON.stringify(report, null, 2)));
      });
    if (!text) return saveFile('FabricPRA-recovery.json', JSON.stringify(report, null, 2));
    const lines = [
      `FabricPRA recovery report${gateway.demo ? ' (sample data)' : ''}`,
      report.asOf,
      `RPO: ${displayDuration(plan.rpo * 60000)}, age: ${age == null ? 'not measured' : displayDuration(age)}`,
      `RTO: ${displayDuration(plan.rto * 60000)}, test: ${elapsed == null ? 'not measured' : displayDuration(elapsed)}`,
      `Delta (ms): RPO ${report.varianceMs.rpo ?? 'N/A'}, RTO ${report.varianceMs.rto ?? 'N/A'}`,
      `Exercise validity: ${days} days. Expired: ${stale}. Archive retention: ${retention} days.`,
      ...report.scope,
    ];
    for (const evidence of [report.backup, report.exercise])
      if (evidence) {
        lines.push(
          '',
          `${evidence.operation}: ${evidence.point}`,
          evidence.asOf,
          `SHA-256: ${evidence.hash}`,
          ...evidence.checks.map((c) => `${c.source}: ${c.verified}/${c.files} files, ${c.bytes} bytes`)
        );
      }
    saveFile(
      'FabricPRA-recovery.txt',
      [...lines, '', `Excluded: ${report.exclusions}`].join('\n'),
      'text/plain'
    );
  };
  return (
    <Modal
      drawer
      title={t('Recovery objectives')}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Close')}
          </Button>
          {writable ? (
            <Button
              appearance="primary"
              disabled={
                dirty ||
                busy ||
                !changed ||
                invalidOwner ||
                ![rpo, rto].every((v) => Number.isSafeInteger(v) && v >= 0 && v <= 5256000) ||
                ![days, retention].every((v) => Number.isSafeInteger(v) && v >= 1 && v <= 3650)
              }
              onClick={() =>
                void persist({
                  ...(managing ? { objectiveNotebookId: monitorId || undefined } : {}),
                  rpo,
                  rto,
                  maxExerciseDays: days,
                  evidenceRetentionDays: retention,
                  objectiveOwner: owner.toLowerCase() || undefined,
                  sharedAlerts: !!owner && shared,
                })
              }
            >
              {t('Save objectives')}
            </Button>
          ) : null}
        </>
      }
    >
      {managing && writable && recovery.books.length ? (
        <Field
          label={t('Monitor backup')}
          hint={t('This selection controls alerts. The history filters only change the table.')}
        >
          <Select value={monitorId} onChange={(_, d) => setMonitorId(d.value)}>
            <option value="">
              {t('Saved selection')} ({basePlan.sources.length} {t('sources')})
            </option>
            {recovery.books.map((b) => (
              <option key={b.id} value={b.id}>
                {inventory.available.find((n) => n.id === b.id)?.name ?? b.name} · {b.sources.length}{' '}
                {t('sources')}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {!managing && recovery.book && panel?.kind === 'objectives' && !panel.monitored ? (
        <BookName book={recovery.book} />
      ) : null}
      <p>{t('RTO measures the last verified restore test for this exact copy.')}</p>
      {!managing && otherScope ? (
        <Feedback>
          {t('You are viewing a different backup. Manage alerts to change which one the plan monitors.')}
        </Feedback>
      ) : null}
      <div className="row objective-refresh">
        <Button
          icon={<ArrowClockwiseRegular />}
          disabled={busy || loading}
          onClick={() => void recalculate()}
        >
          {t('Refresh RPO/RTO')}
        </Button>
        <small role="status" aria-live="polite">
          <ClockColor fontSize={18} /> {dashboard && recovery.held ? `${t('Previous reading')} · ` : ''}
          {observedAt
            ? `${new Date(now).toISOString().slice(0, 19).replace('T', ' ')} UTC`
            : t('No reading yet')}
        </small>
      </div>
      {refreshFailed ? (
        <Feedback error>
          {t('Refresh failed. No new measurement is available.')} {inventory.problems[0]}
        </Feedback>
      ) : inventory.problems.length ? (
        <Feedback>{t('Incomplete inventory. Check the execution history.')}</Feedback>
      ) : null}
      <Gauge title={t('Recovery point age (RPO)')} ms={age} goal={plan.rpo} stale={incomplete} />
      <Gauge
        title={t('Restore test duration (RTO)')}
        ms={elapsed}
        goal={plan.rto}
        stale={stale || incomplete}
      />
      <div className="row">
        {latest ? (
          <Button size="small" onClick={() => show({ kind: 'detail', run: latest })}>
            {t('View copy')}
          </Button>
        ) : null}
        {exercise ? (
          <Button size="small" onClick={() => show({ kind: 'detail', run: exercise })}>
            {t('View test')}
          </Button>
        ) : null}
      </div>
      {writable ? (
        <>
          <div className="fields">
            <Field label="RPO (min)">
              <Input type="number" min={0} value={String(rpo)} onChange={(_, d) => setRpo(+d.value)} />
            </Field>
            <Field label="RTO (min)">
              <Input type="number" min={0} value={String(rto)} onChange={(_, d) => setRto(+d.value)} />
            </Field>
            <Field label={t('Test validity (days)')}>
              <Input
                type="number"
                min={1}
                max={3650}
                value={String(days || '')}
                onChange={(_, d) => setDays(+d.value)}
              />
            </Field>
            <Field label={t('Report retention (days)')}>
              <Input
                type="number"
                min={1}
                max={3650}
                value={String(retention || '')}
                onChange={(_, d) => setRetention(+d.value)}
              />
            </Field>
          </div>
          <small>{t('Set a target to 0 to disable it. Durations are in minutes.')}</small>
          <Field
            label={t('Alert owner (Entra object ID)')}
            validationMessage={invalidOwner ? t('Use a valid object ID.') : undefined}
            hint={t(
              'The owner sees alerts in Fabric. Enable the shared inbox for cross-device acknowledgement and background monitoring.'
            )}
          >
            <Input ref={ownerInput} value={owner} onChange={(_, d) => setOwner(d.value.trim())} />
          </Field>
          {gateway.alertInbox ? (
            <Checkbox
              label={t('Share incident state in ADLS')}
              disabled={!owner || invalidOwner}
              checked={!!owner && shared}
              onChange={(_, d) => setShared(d.checked === true)}
            />
          ) : null}
          {gateway.alertInbox && owner && shared ? (
            <small>
              {t(
                'To check targets while Fabric is closed, follow the background alert setup in Help > Installation. Email is optional.'
              )}
            </small>
          ) : null}
          {gateway.context.actor ? (
            <div className="objective-owner">
              <Button size="small" onClick={() => setOwner(gateway.context.actor!)}>
                {t('Assign to me')}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      <h3>{t('Export recovery report')}</h3>
      <div className="actions">
        <Button disabled={cannotExport} icon={<ArrowDownloadRegular />} onClick={() => exportReport(true)}>
          {t('Text report')}
        </Button>
        <Button disabled={cannotExport} onClick={() => exportReport(false)}>
          JSON
        </Button>
        {writable && gateway.archiveReport && !otherScope ? (
          <Button disabled={cannotExport || !latest} onClick={() => exportReport(false, true)}>
            {t('Archive in ADLS')}
          </Button>
        ) : null}
      </div>
      {archived ? (
        <Feedback>
          {t('Archived and verified')} : {archived}
        </Feedback>
      ) : null}
      {changed || dirty ? <small>{t('Save changes before exporting.')}</small> : null}
    </Modal>
  );
}

export default function Recovery() {
  const { panel } = useEditor();
  if (panel?.kind === 'detail') return <Details key={panel.run.id} run={panel.run} />;
  if (panel?.kind === 'restore') return <Restore run={panel.run} />;
  return <Objectives />;
}
