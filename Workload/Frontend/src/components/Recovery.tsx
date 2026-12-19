import { useEffect, useState } from 'react';
import { Button, Field, Input, Select } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowDownloadRegular,
  BeakerRegular,
  ClockColor,
  DatabaseColor,
  HistoryColor,
  ShieldCheckmarkColor,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { count, errorText, metrics, objectives, receiptStatus, recoveryPaths, utc } from '../model';
import { exerciseId, expiredEvidence, resumeEligible } from '../recoveryEvidence';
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
  const blocked = busy || dirty || !!plan.pending || !!stale || !canExecute;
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
      title={t('Execution details', 'Détail de l’exécution')}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Close', 'Fermer')}
          </Button>
          {(valid || (resume && origin)) && canExecute ? (
            <Button
              appearance="primary"
              disabled={blocked}
              icon={<BeakerRegular />}
              onClick={() => show({ kind: 'restore', run })}
            >
              {resume ? t('Resume test', 'Reprendre le test') : t('Test restore', 'Tester la reprise')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="row">
        <BookName book={run.book} />
        <State status={run.status} />
      </div>
      <FileSummary run={run} />
      {run.message ? <Feedback error={run.status === 'failed'}>{run.message}</Feedback> : null}
      {stale ? (
        <Feedback error>
          {t(
            'History is out of date. Refresh before continuing.',
            'Historique obsolète. Actualisez avant de continuer.'
          )}
        </Feedback>
      ) : null}
      {!valid && !restore ? (
        <Feedback>
          {expired
            ? t(
                'This recovery point has expired. Choose another verified copy.',
                'Ce point de reprise a expiré. Choisissez une autre copie vérifiée.'
              )
            : run.status === 'partial'
              ? t(
                  'This incomplete copy did not replace the last verified point.',
                  'Cette copie partielle ne remplace pas le dernier point vérifié.'
                )
              : !receipt
                ? t(
                    'No verified manifest is available. This run cannot be restored.',
                    'Aucun manifeste vérifié disponible. Cette exécution ne peut pas être restaurée.'
                  )
                : t(
                    'Only a complete, verified backup is eligible for a restore test.',
                    'Seule une sauvegarde complète et vérifiée permet un test de reprise.'
                  )}
          {lastGood && lastGood.id !== run.id ? (
            <Button size="small" onClick={() => show({ kind: 'detail', run: lastGood })}>
              {t('View last verified copy', 'Voir la dernière copie vérifiée')}
            </Button>
          ) : null}
        </Feedback>
      ) : null}
      {restore ? (
        <Feedback>
          {cleaned
            ? t(
                'Verified test files removed. The original receipt is retained.',
                'Fichiers de test vérifiés supprimés. La preuve d’origine est conservée.'
              )
            : run.status === 'verified'
              ? t(
                  'Isolated test verified. The backup is unchanged.',
                  'Test isolé vérifié. La sauvegarde est inchangée.'
                )
              : resume
                ? origin
                  ? t(
                      'Test incomplete. Simulate again to check the saved transfers before resuming.',
                      'Test incomplet. Simulez à nouveau pour vérifier les transferts avant de reprendre.'
                    )
                  : t(
                      'The matching verified point is unavailable. Resume is blocked.',
                      'Le point vérifié correspondant est indisponible. La reprise est bloquée.'
                    )
                : t(
                    'Only verified, journaled test results can be removed.',
                    'Seuls les résultats de test vérifiés et journalisés peuvent être supprimés.'
                  )}
        </Feedback>
      ) : null}
      {dirty || plan.pending ? (
        <small>
          {t(
            'Save changes and resolve pending runs before continuing.',
            'Enregistrez les modifications et traitez les exécutions en attente.'
          )}
        </small>
      ) : null}
      {restore && !run.book.generator ? (
        <small>
          {t(
            'This earlier test has no ownership journal. Resume and cleanup are unavailable.',
            'Cet ancien test n’a pas de journal de propriété. Reprise et nettoyage indisponibles.'
          )}
        </small>
      ) : null}
      {!cleaned ? <RecoveryActions run={run} disabled={blocked} onCleaned={setCleaned} /> : null}
      <ObjectChecks run={run} />
      <RunJournal run={run} cleaned={cleaned} />
      <dl className="facts">
        <dt>{t('Job duration', 'Durée de la tâche')}</dt>
        <dd>
          <Clock run={run} />
        </dd>
        <dt>{t('Execution ID', 'ID d’exécution')}</dt>
        <dd>
          <code>{run.id}</code>
        </dd>
        <dt>{t('Workspace', 'Espace de travail')}</dt>
        <dd>{run.book.restore?.target.workspace.name ?? gateway.context.workspace.name}</dd>
        <dt>Destination</dt>
        <dd>
          {restore?.target.lake.name ??
            `${run.book.destination.account}/${run.book.destination.container}/${run.book.destination.prefix}`}
        </dd>
        {restore ? (
          <>
            <dt>{t('Backup point', 'Point sauvegardé')}</dt>
            <dd>
              <code>{restore.point}</code>
            </dd>
            <dt>{t('Exercise ID', 'ID d’exercice')}</dt>
            <dd>
              <code>{exerciseId(restore)}</code>
            </dd>
          </>
        ) : null}
        {run.book.retry ? (
          <>
            <dt>{t('Retried point', 'Point relancé')}</dt>
            <dd>
              <code>{run.book.retry.point}</code>
            </dd>
          </>
        ) : null}
      </dl>
      {other.length > 1 ? (
        <div className="row">
          <HistoryColor aria-hidden fontSize={22} />
          {t('Recent runs', 'Historique')}
          <div className="timeline">
            {other.reverse().map((r) => (
              <button
                key={r.id}
                className={r.status}
                aria-pressed={run.id === r.id}
                title={utc(r.started)}
                aria-label={`${utc(r.started)} UTC: ${t(...states[r.status])}`}
                onClick={() => show({ kind: 'detail', run: r })}
              />
            ))}
          </div>
        </div>
      ) : null}
      {receipt ? (
        <>
          <dl className="facts">
            <dt>{restore ? t('Attempt', 'Tentative') : t('Point', 'Point')}</dt>
            <dd>
              <code>{receipt.point}</code>
            </dd>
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
            {t('Download receipt', 'Télécharger la preuve')}
          </Button>
        </>
      ) : null}
      {!gateway.demo ? (
        <BookLink book={run.book}>{t('Open notebook in Fabric', 'Ouvrir le notebook dans Fabric')}</BookLink>
      ) : null}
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
      <Modal
        drawer
        title={t('Test restore', 'Test de reprise')}
        footer={<Button onClick={() => show()}>{t('Close', 'Fermer')}</Button>}
      >
        <Feedback error>
          {t(
            'Select a complete, unexpired backup with a matching manifest.',
            'Choisissez une sauvegarde complète non expirée avec un manifeste correspondant.'
          )}
        </Feedback>
      </Modal>
    );
  const restore = preview?.restore;
  const paths = restore ? recoveryPaths(preview.sources, restore.target, exerciseId(restore)) : [];
  const reused = restore?.resume?.checkpoints.filter(Boolean).length ?? 0;
  const blocked =
    !canExecute ||
    dirty ||
    !!plan.pending ||
    refreshFailed ||
    inventory.staleBooks?.includes(selected.book.id);
  const act = () => {
    if (!target || blocked) return;
    if (confirming && preview) {
      void perform(t('Submitting test restore', 'Lancement du test'), async () => {
        try {
          submitted(await commands.restore(plan, run, preview, commit, previous));
        } catch (e) {
          confirm(false);
          simulate(undefined);
          throw new Error(
            t(`Review and simulate again. ${errorText(e)}`, `Vérifiez et simulez à nouveau. ${errorText(e)}`)
          );
        }
      });
    } else if (preview) confirm(true);
    else
      void perform(
        t('Checking the manifest and target', 'Vérification du manifeste et de la cible'),
        async () => {
          simulate(await commands.simulate(plan, run, target, undefined, previous));
          setReviewedAt(new Date(gateway.sampleTime ?? Date.now()).toISOString());
        }
      );
  };
  return (
    <Modal
      drawer
      title={
        confirming
          ? t('Confirm isolated restore', 'Confirmer la reprise isolée')
          : previous
            ? t('Resume test', 'Reprendre le test')
            : t('Test restore', 'Test de reprise')
      }
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Cancel', 'Annuler')}
          </Button>
          {confirming ? (
            <Button disabled={busy} onClick={() => confirm(false)}>
              {t('Back', 'Retour')}
            </Button>
          ) : null}
          <Button disabled={busy || blocked || !target || !!failure} appearance="primary" onClick={act}>
            {confirming
              ? previous
                ? t('Resume verified transfers', 'Reprendre les transferts')
                : t('Run restore test', 'Lancer le test')
              : preview
                ? t('Continue', 'Continuer')
                : t('Simulate', 'Simuler')}
          </Button>
        </>
      }
    >
      <div className="point safe">
        <ShieldCheckmarkColor aria-hidden />
        <div>
          <h3>{t('Verified recovery point', 'Point de reprise vérifié')}</h3>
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
        <Feedback error>
          {t(
            'Check permissions, history and pending changes before restoring.',
            'Vérifiez les droits, l’historique et les modifications en attente avant de restaurer.'
          )}
        </Feedback>
      ) : null}
      {(confirming || previous) && target ? (
        <>
          <h3>
            <DatabaseColor aria-hidden fontSize={22} /> {target.workspace.name} / {target.lake.name}
          </h3>
          {previous?.book.restore ? (
            <p>
              {t('Original exercise', 'Exercice d’origine')}: <code>{exerciseId(previous.book.restore)}</code>
              .{' '}
              {t(
                'The target is fixed. Verified objects are checked in place. An unknown object blocks the test.',
                'La cible est fixe. Les objets vérifiés sont contrôlés sur place. Un objet inconnu bloque le test.'
              )}
            </p>
          ) : null}
          {confirming ? (
            <p>
              {t(
                'This creates and runs a notebook in the recovery workspace. It writes only new objects and a separate receipt. Existing data is never replaced.',
                'Un notebook sera créé et lancé dans l’espace de reprise. Il écrit uniquement de nouveaux objets et une preuve distincte, sans remplacement.'
              )}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p>
            {t(
              'Choose a different workspace. Simulation reads metadata only. No notebook is created or started.',
              'Choisissez un autre espace de travail. La simulation lit les métadonnées sans créer ni lancer de notebook.'
            )}
          </p>
          <Field required label={t('Recovery workspace', 'Espace de reprise')}>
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
                  ? t('Loading...', 'Chargement...')
                  : spaces.length
                    ? t('Select a workspace', 'Choisir un espace')
                    : t('No other workspace available', 'Aucun autre espace accessible')}
              </option>
              {spaces?.map((w) => (
                <option value={w.id} key={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field required label={t('Target lakehouse', 'Lakehouse cible')}>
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
                  ? t('Loading...', 'Chargement...')
                  : lakes && !lakes.length
                    ? t('No lakehouse available', 'Aucun lakehouse accessible')
                    : t('Select a lakehouse', 'Choisir un lakehouse')}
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
              {failure} <Button onClick={() => retry(attempt + 1)}>{t('Retry', 'Réessayer')}</Button>
            </Feedback>
          ) : null}
        </>
      )}
      {preview && restore ? (
        <>
          <Feedback>
            <strong>
              {t('Simulation', 'Simulation')} · {timestamp(reviewedAt)}
            </strong>
            <br />
            {gateway.demo
              ? t('Simulated checks passed on sample data.', 'Contrôles simulés sur données fictives.')
              : t(
                  'Manifest, object metadata, permissions and target conflicts checked. Spark will verify the content.',
                  'Manifeste, métadonnées, droits et conflits vérifiés. Spark contrôlera le contenu.'
                )}{' '}
            {t('No data written.', 'Aucune donnée écrite.')}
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
            {t('Download simulation', 'Télécharger la simulation')}
          </Button>
          <h3>
            {t('Objects to create', 'Objets à créer')} ({paths.length - reused})
            {reused ? ` · ${t('Recheck', 'Revérifier')} (${reused})` : ''}
          </h3>
          <ObjectChecks run={run} preview={preview} />
        </>
      ) : null}
      <small>
        {t(
          'Files and Delta snapshots only. No workspace, permission or report recovery.',
          'Fichiers et instantanés Delta uniquement. Hors espaces, autorisations et rapports.'
        )}
      </small>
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
        {ms == null
          ? t('Not measured', 'Non mesuré')
          : ms < 60000
            ? `${Math.round(ms / 1000)} s`
            : `${Number((ms / 60000).toFixed(1))} min`}{' '}
        {goal > 0 ? <small>/ {goal} min</small> : null}
      </div>
      <div className="scale" aria-hidden>
        <span style={{ width: `${Math.min(100, 50 * (ratio ?? 0))}%` }} />
        <i />
      </div>
      {!goal
        ? t('Not configured', 'Non défini')
        : stale
          ? t('Stale evidence', 'Preuve ancienne')
          : ratio === undefined
            ? t('No matching evidence', 'Aucune preuve correspondante')
            : ratio > 1
              ? `${t('Over target by', 'Dépassement de')} ${Math.ceil((ms ?? 0) / 60000 - goal)} min`
              : t('Within target', 'Objectif atteint')}
    </div>
  );
}

function Objectives() {
  const {
      plan,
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
  const [archived, setArchived] = useState('');
  const invalidOwner = !!owner && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(owner);
  const now = observedAt ?? gateway.sampleTime ?? Date.now();
  const { latest, exercise, age, elapsed, stale } = objectives(plan, inventory.runs, now);
  const changed =
    plan.rpo !== rpo ||
    plan.rto !== rto ||
    days !== (plan.maxExerciseDays ?? 30) ||
    retention !== (plan.evidenceRetentionDays ?? 90) ||
    owner !== (plan.objectiveOwner ?? '');
  const incomplete = refreshFailed || !!inventory.staleBooks?.length || !!inventory.problems.length;
  const cannotExport = changed || dirty || busy || loading || incomplete || !observedAt;
  const recalculate = () =>
    perform(t('Refreshing evidence', 'Actualisation des preuves'), async () => {
      await refresh(true);
    });
  const exportReport = (text: boolean, archive = false) => {
    const report = {
      demo: gateway.demo,
      asOf: new Date(now).toISOString(),
      policy: {
        rpoMinutes: plan.rpo,
        rtoMinutes: plan.rto,
        maxExerciseDays: days,
        retentionDays: retention,
        timeZone: 'UTC',
      },
      varianceMs: {
        rpo: age === undefined || !plan.rpo ? null : age - plan.rpo * 60000,
        rto: elapsed === undefined || !plan.rto ? null : elapsed - plan.rto * 60000,
      },
      exerciseExpired: stale,
      scope: plan.sources.map((s) => s.path),
      ageMs: age ?? null,
      restoreMs: elapsed ?? null,
      backup: latest?.receipt ?? null,
      exercise: exercise?.receipt ?? null,
      exclusions: 'Workspace, roles, reports, semantic models and connections',
    };
    if (archive && gateway.archiveReport)
      return void perform(t('Archiving report', 'Archivage du rapport'), async () => {
        setArchived('');
        setArchived(await gateway.archiveReport!(plan, JSON.stringify(report, null, 2)));
      });
    if (!text) return saveFile('FabricPRA-recovery.json', JSON.stringify(report, null, 2));
    const lines = [
      `FabricPRA recovery report${gateway.demo ? ' (sample data)' : ''}`,
      report.asOf,
      `RPO: ${plan.rpo} min, age: ${age == null ? 'not measured' : Math.round(age / 60000) + ' min'}`,
      `RTO: ${plan.rto} min, test: ${elapsed == null ? 'not measured' : Math.round(elapsed / 60000) + ' min'}`,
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
      title={t('Recovery objectives', 'Objectifs de reprise')}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Close', 'Fermer')}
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
                  rpo,
                  rto,
                  maxExerciseDays: days,
                  evidenceRetentionDays: retention,
                  objectiveOwner: owner.toLowerCase() || undefined,
                })
              }
            >
              {t('Save objectives', 'Enregistrer')}
            </Button>
          ) : null}
        </>
      }
    >
      <p>
        {t(
          'Current configuration, independent of table filters. RTO uses the last verified exercise for this exact copy.',
          'Configuration courante, indépendamment des filtres. Le RTO porte sur le dernier exercice vérifié de cette copie exacte.'
        )}
      </p>
      <div className="row objective-refresh">
        <Button
          icon={<ArrowClockwiseRegular />}
          disabled={busy || loading}
          onClick={() => void recalculate()}
        >
          {t('Refresh RPO/RTO', 'Actualiser RPO/RTO')}
        </Button>
        <small role="status" aria-live="polite">
          <ClockColor fontSize={18} />{' '}
          {observedAt
            ? `${new Date(observedAt).toISOString().slice(0, 19).replace('T', ' ')} UTC`
            : t('No reading yet', 'Aucune mesure')}
        </small>
      </div>
      {refreshFailed ? (
        <Feedback error>
          {t(
            'Refresh failed. No new measurement is available.',
            'Échec de l’actualisation. Aucune nouvelle mesure disponible.'
          )}{' '}
          {inventory.problems[0]}
        </Feedback>
      ) : inventory.problems.length ? (
        <Feedback>
          {t(
            'Incomplete inventory. Check the execution history.',
            'Inventaire incomplet. Vérifiez l’historique des exécutions.'
          )}
        </Feedback>
      ) : null}
      <Gauge
        title={t('Recovery point age (RPO)', 'Âge du point (RPO)')}
        ms={age}
        goal={plan.rpo}
        stale={incomplete}
      />
      <Gauge
        title={t('Restore test duration (RTO)', 'Durée du test (RTO)')}
        ms={elapsed}
        goal={plan.rto}
        stale={stale || incomplete}
      />
      <div className="row">
        {latest ? (
          <Button size="small" onClick={() => show({ kind: 'detail', run: latest })}>
            {t('View copy', 'Voir la copie')}
          </Button>
        ) : null}
        {exercise ? (
          <Button size="small" onClick={() => show({ kind: 'detail', run: exercise })}>
            {t('View test', 'Voir le test')}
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
            <Field label={t('Test validity (days)', 'Validité du test (jours)')}>
              <Input
                type="number"
                min={1}
                max={3650}
                value={String(days || '')}
                onChange={(_, d) => setDays(+d.value)}
              />
            </Field>
            <Field label={t('Report retention (days)', 'Conservation (jours)')}>
              <Input
                type="number"
                min={1}
                max={3650}
                value={String(retention || '')}
                onChange={(_, d) => setRetention(+d.value)}
              />
            </Field>
          </div>
          <small>
            {t(
              'Set a target to 0 to disable it. Durations are in minutes.',
              '0 désactive un objectif. Les durées sont en minutes.'
            )}
          </small>
          <Field
            label={t('Alert owner (Entra object ID)', 'Responsable des alertes (ID objet Entra)')}
            validationMessage={invalidOwner ? t('Use a valid object ID.', 'ID objet non valide.') : undefined}
            hint={t(
              'Fabric shows alerts to this operator while the plan is open.',
              'Fabric avertit ce responsable quand il consulte le plan.'
            )}
          >
            <Input value={owner} onChange={(_, d) => setOwner(d.value.trim())} />
          </Field>
          {gateway.context.actor ? (
            <div className="objective-owner">
              <Button size="small" onClick={() => setOwner(gateway.context.actor!)}>
                {t('Assign to me', 'Me désigner')}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      <h3>{t('Export recovery report', 'Exporter le rapport de reprise')}</h3>
      <div className="actions">
        <Button disabled={cannotExport} icon={<ArrowDownloadRegular />} onClick={() => exportReport(true)}>
          {t('Text report', 'Rapport texte')}
        </Button>
        <Button disabled={cannotExport} onClick={() => exportReport(false)}>
          JSON
        </Button>
        {writable && gateway.archiveReport ? (
          <Button disabled={cannotExport || !latest} onClick={() => exportReport(false, true)}>
            {t('Archive in ADLS', 'Archiver dans ADLS')}
          </Button>
        ) : null}
      </div>
      {archived ? (
        <Feedback>
          {t('Archived and verified', 'Archivé et vérifié')} : {archived}
        </Feedback>
      ) : null}
      {changed || dirty ? (
        <small>{t('Save changes before exporting.', 'Enregistrez avant l’export.')}</small>
      ) : null}
    </Modal>
  );
}

export default function Recovery() {
  const { panel } = useEditor();
  if (panel?.kind === 'detail') return <Details key={panel.run.id} run={panel.run} />;
  if (panel?.kind === 'restore') return <Restore run={panel.run} />;
  return <Objectives />;
}
