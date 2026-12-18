import { useEffect, useState } from 'react';
import { Button, Field, Input, Select } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowDownloadRegular,
  BeakerRegular,
  CheckmarkCircleRegular,
  ClockColor,
  DatabaseColor,
  HistoryColor,
  ShieldCheckmarkColor,
  WarningRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { backupPaths, count, errorText, objectives, recoveryPaths, utc } from '../model';
import type { Deployment, Item, Run, Target } from '../types';
import { BookLink, BookName, bytes, Clock, Feedback, Modal, saveFile, State } from './common';

function Details({ run }: { run: Run }) {
  const { plan, inventory, gateway, show, writable, busy, dirty } = useEditor(),
    t = useWords();
  const other = inventory.runs.filter((r) => r.book.id === run.book.id).slice(0, 10);
  const receipt = run.receipt;
  const paths = !run.book.restore ? backupPaths(run.book) : [];
  const valid = !!receipt && run.status === 'verified' && !run.book.restore;
  return (
    <Modal
      drawer
      title={t('Execution details', 'Détail de l’exécution')}
      footer={
        <>
          <Button onClick={() => show()}>{t('Close', 'Fermer')}</Button>
          {valid && writable ? (
            <Button
              appearance="primary"
              disabled={busy || dirty || !!plan.pending}
              icon={<BeakerRegular />}
              onClick={() => show({ kind: 'restore', run })}
            >
              {t('Test restore', 'Tester la reprise')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="row">
        <BookName book={run.book} />
        <State status={run.status} />
      </div>
      <dl className="facts">
        <dt>{t('Started', 'Début')}</dt>
        <dd>{utc(run.started)} UTC</dd>
        <dt>{t('Ended', 'Fin')}</dt>
        <dd>{run.ended ? `${utc(run.ended)} UTC` : 'N/A'}</dd>
        <dt>{t('Duration', 'Durée')}</dt>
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
          {run.book.restore?.target.lake.name ??
            `${run.book.destination.account}/${run.book.destination.container}`}
        </dd>
      </dl>
      {other.length > 1 ? (
        <div className="row">
          <HistoryColor fontSize={22} />
          {t('Recent runs', 'Historique')}
          <div className="timeline">
            {other.reverse().map((r) => (
              <button
                key={r.id}
                className={r.status}
                aria-pressed={run.id === r.id}
                title={utc(r.started)}
                aria-label={`${utc(r.started)} UTC: ${r.status}`}
                onClick={() => show({ kind: 'detail', run: r })}
              />
            ))}
          </div>
        </div>
      ) : null}
      {run.message ? <Feedback error={run.status === 'failed'}>{run.message}</Feedback> : null}
      {!valid && !run.book.restore ? (
        <Feedback>
          {t(
            'Only a complete, verified backup is eligible for a restore test.',
            'Seule une sauvegarde complète et vérifiée permet un test de reprise.'
          )}
        </Feedback>
      ) : null}
      {receipt ? (
        <>
          <div className="section-title">
            <h3>{t('File checks', 'Contrôles des fichiers')}</h3>
            <b>
              {count(run, 'verified')}/{count(run, 'files')} · {bytes(count(run, 'bytes'))}
            </b>
          </div>
          <ul className="check-list">
            {receipt.checks.map((c, i) => (
              <li key={c.source}>
                <span>
                  {c.ok ? (
                    <CheckmarkCircleRegular className="ok" />
                  ) : (
                    <WarningRegular className="attention" />
                  )}
                </span>
                <div>
                  {run.book.sources[i].path}
                  {paths[i] && paths[i] !== run.book.sources[i].path ? <small>ADLS: {paths[i]}</small> : null}
                  <small>
                    {c.version != null ? `Delta v${c.version} · ` : ''}
                    {c.reason ?? bytes(c.bytes)}
                  </small>
                </div>
                <strong>
                  {c.verified}/{c.files}
                </strong>
              </li>
            ))}
          </ul>
          <dl className="facts">
            <dt>{t('Point', 'Point')}</dt>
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
                JSON.stringify({ demo: gateway.demo, jobId: run.id, receipt }, null, 2)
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

function Restore({ run }: { run: Run }) {
  const { plan, gateway, show, busy, perform, commands, commit, submitted } = useEditor(),
    t = useWords();
  const [spaces, setSpaces] = useState<Item[]>();
  const [workspace, setWorkspace] = useState<Item>();
  const [lakes, setLakes] = useState<(Item & { schema: string })[]>();
  const [target, selectTarget] = useState<Target>();
  const [preview, simulate] = useState<Deployment>();
  const [failure, fail] = useState('');
  const [confirming, confirm] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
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
  }, [gateway, attempt]);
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
  const restore = preview?.restore;
  const paths = restore ? recoveryPaths(preview.sources, restore.target, restore.attempt) : [];
  const act = () => {
    if (!target) return;
    if (confirming && preview) {
      void perform(t('Submitting test restore', 'Lancement du test'), async () =>
        submitted(await commands.restore(plan, run, preview, commit))
      );
    } else if (preview) confirm(true);
    else
      void perform(
        t('Checking the manifest and target', 'Vérification du manifeste et de la cible'),
        async () => simulate(await commands.simulate(plan, run, target))
      );
  };
  return (
    <Modal
      drawer
      title={
        confirming
          ? t('Confirm isolated restore', 'Confirmer la reprise isolée')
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
          <Button disabled={busy || !target || !!failure} appearance="primary" onClick={act}>
            {confirming
              ? t('Run restore test', 'Lancer le test')
              : preview
                ? t('Continue', 'Continuer')
                : t('Simulate', 'Simuler')}
          </Button>
        </>
      }
    >
      <div className="point safe">
        <ShieldCheckmarkColor />
        <div>
          <h3>{t('Verified recovery point', 'Point de reprise vérifié')}</h3>
          {utc(run.receipt!.asOf)} UTC · {bytes(count(run, 'bytes'))}
          <small>{run.receipt!.point}</small>
        </div>
      </div>
      {confirming && target ? (
        <>
          <h3>
            <DatabaseColor fontSize={22} /> {target.workspace.name} / {target.lake.name}
          </h3>
          <p>
            {t(
              'This creates and runs a notebook in the target workspace. The test writes new objects and a separate receipt. It does not overwrite the source.',
              'Un notebook sera créé et lancé dans la cible. Le test écrit de nouveaux objets et une preuve distincte, sans écraser la source.'
            )}
          </p>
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
          {preview ? (
            <Feedback>
              {gateway.demo
                ? t('Simulated checks passed on sample data.', 'Contrôles simulés sur données fictives.')
                : t(
                    'Manifest digest, source paths and target names checked. Spark will verify contents and write permissions at run time.',
                    'Empreinte, chemins et noms vérifiés. Spark vérifiera le contenu et les droits d’écriture pendant le test.'
                  )}
            </Feedback>
          ) : null}
        </>
      )}
      {preview ? (
        <>
          <h3>
            {t('Objects to create', 'Objets à créer')} ({paths.length})
          </h3>
          <ul className="mapping">
            {paths.map((path, i) => (
              <li key={path}>
                <strong>{preview.sources[i].path}</strong>
                <code>{path}</code>
              </li>
            ))}
          </ul>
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

function Gauge({ title, ms, goal }: { title: string; ms?: number; goal: number }) {
  const t = useWords();
  const ratio = ms !== undefined ? ms / (goal * 60000) : undefined;
  return (
    <div className={`gauge ${ratio === undefined ? '' : ratio > 1 ? 'attention' : 'ok'}`}>
      <h3>{title}</h3>
      <div className="gauge-value">
        {ms == null
          ? t('Not measured', 'Non mesuré')
          : ms < 60000
            ? `${Math.round(ms / 1000)} s`
            : `${Number((ms / 60000).toFixed(1))} min`}{' '}
        <small>/ {goal} min</small>
      </div>
      <div className="scale" aria-hidden>
        <span style={{ width: `${Math.min(100, 50 * (ratio ?? 0))}%` }} />
        <i />
      </div>
      {ratio === undefined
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
  const now = observedAt ?? gateway.sampleTime ?? Date.now();
  const { latest, exercise, age, elapsed } = objectives(plan, inventory.runs, now);
  const changed = plan.rpo !== rpo || plan.rto !== rto;
  const cannotExport = changed || dirty || loading || refreshFailed || !observedAt;
  const recalculate = () =>
    perform(t('Refreshing evidence', 'Actualisation des preuves'), async () => {
      await refresh(true);
    });
  const exportReport = (text: boolean) => {
    const report = {
      demo: gateway.demo,
      asOf: new Date(now).toISOString(),
      policy: { rpoMinutes: plan.rpo, rtoMinutes: plan.rto },
      scope: plan.sources.map((s) => s.path),
      ageMs: age ?? null,
      restoreMs: elapsed ?? null,
      backup: latest?.receipt ?? null,
      exercise: exercise?.receipt ?? null,
      exclusions: 'Workspace, roles, reports, semantic models and connections',
    };
    if (!text) return saveFile('FabricPRA-recovery.json', JSON.stringify(report, null, 2));
    const lines = [
      `FabricPRA recovery report${gateway.demo ? ' (sample data)' : ''}`,
      report.asOf,
      `RPO: ${plan.rpo} min, age: ${age == null ? 'not measured' : Math.round(age / 60000) + ' min'}`,
      `RTO: ${plan.rto} min, test: ${elapsed == null ? 'not measured' : Math.round(elapsed / 60000) + ' min'}`,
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
                dirty || busy || !changed || ![rpo, rto].every((v) => Number.isSafeInteger(v) && v > 0)
              }
              onClick={() => void persist({ rpo, rto })}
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
      <Gauge title={t('Recovery point age (RPO)', 'Âge du point (RPO)')} ms={age} goal={plan.rpo} />
      <Gauge title={t('Restore test duration (RTO)', 'Durée du test (RTO)')} ms={elapsed} goal={plan.rto} />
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
        <div className="fields">
          <Field required label="RPO (min)">
            <Input type="number" min={1} value={String(rpo || '')} onChange={(_, d) => setRpo(+d.value)} />
          </Field>
          <Field required label="RTO (min)">
            <Input type="number" min={1} value={String(rto || '')} onChange={(_, d) => setRto(+d.value)} />
          </Field>
        </div>
      ) : null}
      <h3>{t('Export recovery report', 'Exporter le rapport de reprise')}</h3>
      <div className="actions">
        <Button disabled={cannotExport} icon={<ArrowDownloadRegular />} onClick={() => exportReport(true)}>
          {t('Text report', 'Rapport texte')}
        </Button>
        <Button disabled={cannotExport} onClick={() => exportReport(false)}>
          JSON
        </Button>
      </div>
      {changed || dirty ? (
        <small>{t('Save changes before exporting.', 'Enregistrez avant l’export.')}</small>
      ) : null}
    </Modal>
  );
}

export default function Recovery() {
  const { panel } = useEditor();
  if (panel?.kind === 'detail') return <Details run={panel.run} />;
  if (panel?.kind === 'restore') return <Restore run={panel.run} />;
  return <Objectives />;
}
