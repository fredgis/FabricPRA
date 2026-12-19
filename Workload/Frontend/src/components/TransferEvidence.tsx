import { ArrowRightRegular, CheckmarkCircleRegular, WarningRegular } from '@fluentui/react-icons';
import { useWords } from '../context/WorkloadContext';
import { backupPaths, count, recoveryPaths } from '../model';
import { exerciseId } from '../recoveryEvidence';
import type { Check, Deployment, Run } from '../types';
import { bytes } from './common';
import { SourceIcon } from './OneLakeTreeBrowser';
import './recovery.css';

export const timestamp = (value: string) =>
  `${new Date(value).toISOString().slice(0, 19).replace('T', ' ')} UTC`;

function FileBar({ verified, files, label }: { verified: number; files: number; label: string }) {
  const t = useWords();
  if (!files) return <small>{t('No files to verify', 'Aucun fichier à vérifier')}</small>;
  return (
    <div
      className="integrity-track"
      role="img"
      aria-label={`${label}: ${verified}/${files} ${t('files verified', 'fichiers vérifiés')}`}
    >
      <span style={{ width: `${(100 * verified) / files}%` }} />
    </div>
  );
}

export function FileSummary({ run }: { run: Run }) {
  const t = useWords();
  const files = count(run, 'files'),
    verified = count(run, 'verified');
  if (!run.receipt || files == null || verified == null) return null;
  const gap = files - verified;
  const issue =
    gap === 1
      ? t('1 file not verified', '1 fichier non vérifié')
      : `${gap} ${t('files not verified', 'fichiers non vérifiés')}`;
  return (
    <section className="integrity-summary">
      <div className="section-title">
        <h3 className={gap ? 'attention' : undefined}>
          {gap ? (
            <>
              <WarningRegular aria-hidden />
              {issue}
            </>
          ) : (
            t('File checks', 'Contrôles des fichiers')
          )}
        </h3>
        <strong>
          {verified}/{files} {t('verified', 'vérifiés')}
        </strong>
      </div>
      <FileBar files={files} verified={verified} label={t('Total', 'Total')} />
      <div className="integrity-counts">
        <span>
          {t('Verified volume', 'Volume vérifié')} <b>{bytes(count(run, 'bytes'))}</b>
        </span>
        <span>
          {t('Omissions', 'Omissions')} <b>{count(run, 'omitted') ?? 'N/A'}</b>
        </span>
        <span>
          {t('Errors', 'Erreurs')} <b>{count(run, 'errors') ?? 'N/A'}</b>
        </span>
      </div>
    </section>
  );
}

function CheckResult({ check }: { check: Check }) {
  const t = useWords();
  const reason = check.reason;
  const failure = reason?.startsWith('Unsupported Delta')
    ? t('Unsupported Delta variant', 'Variante Delta non prise en charge')
    : reason?.startsWith('Empty inventory')
      ? t('Empty inventory', 'Inventaire vide')
      : reason?.startsWith('File inventory')
        ? t('File list changed or copy incomplete', 'Liste modifiée ou copie incomplète')
        : t('Check failed', 'Échec du contrôle');
  return (
    <>
      <div className="integrity-counts">
        <span className={check.ok ? 'ok' : 'attention'}>
          {check.ok ? (
            <>
              <CheckmarkCircleRegular aria-hidden />{' '}
              {check.reused ? t('Rechecked', 'Revérifié') : t('Verified', 'Vérifié')}
            </>
          ) : (
            <>
              <WarningRegular aria-hidden /> {failure}
            </>
          )}
        </span>
        <span>{bytes(check.bytes)}</span>
        <span>
          {t('Omissions', 'Omissions')} {check.omitted ?? 'N/A'}
        </span>
        <span>
          {t('Errors', 'Erreurs')} {check.errors ?? 'N/A'}
        </span>
      </div>
      {check.checkedAt ? <time dateTime={check.checkedAt}>{timestamp(check.checkedAt)}</time> : null}
      {reason || check.digest || check.journal ? (
        <details className="integrity-proof">
          <summary>{t('Transfer evidence', 'Preuve du transfert')}</summary>
          {reason ? <code>{reason}</code> : null}
          {check.digest ? <code>SHA-256: {check.digest}</code> : null}
          {check.journal ? (
            <code>
              {t('Journal', 'Journal')}: {check.journal}
            </code>
          ) : null}
        </details>
      ) : null}
    </>
  );
}

export function ObjectChecks({ run, preview }: { run: Run; preview?: Deployment }) {
  const t = useWords();
  const { receipt, book } = run;
  if (!receipt) return null;
  const origin = backupPaths(book);
  const restore = (preview ?? book).restore;
  const targets = restore ? recoveryPaths(book.sources, restore.target, exerciseId(restore)) : [];
  return (
    <ul className="transfer-list">
      {receipt.checks.map((c, i) => {
        const source = book.sources[i];
        const name = `${source.lake.name} / ${source.path}`;
        return (
          <li key={c.source}>
            <div className="transfer-heading">
              <SourceIcon kind={source.kind} />
              <strong>{name}</strong>
              <b>
                {c.verified}/{c.files}
              </b>
            </div>
            <FileBar label={name} files={c.files} verified={c.verified} />
            <div className="transfer-location">
              {c.version != null && <span>Delta v{c.version} · </span>}
              ADLS: <code>{origin[i]}</code>
              {targets[i] ? (
                <div>
                  <ArrowRightRegular aria-hidden /> OneLake: <code>{targets[i]}</code>
                </div>
              ) : null}
            </div>
            {preview ? (
              <small>
                {bytes(c.bytes)} ·{' '}
                {restore?.resume?.checkpoints[i]
                  ? t('Recheck in place', 'Revérifier sur place')
                  : t('Create', 'Créer')}
              </small>
            ) : (
              <CheckResult check={c} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function RunJournal({ run, cleaned }: { run: Run; cleaned?: string }) {
  const t = useWords();
  const {
    receipt,
    book: { restore },
  } = run;
  const checkedAt = receipt?.checks.at(-1)?.checkedAt;
  const elapsed =
    checkedAt && restore?.confirmedAt ? Date.parse(checkedAt) - Date.parse(restore.confirmedAt) : undefined;
  const entries = [
    [receipt?.asOf, t('Data as of', 'Date des données')],
    [restore?.confirmedAt, t('Test confirmed', 'Test confirmé')],
    [run.started, t('Job started', 'Tâche lancée') + (run.invokeType ? ` · ${run.invokeType}` : '')],
    [checkedAt, t('Last object checked', 'Dernier objet contrôlé')],
    [run.ended, t('Job ended', 'Tâche terminée') + (run.fabricStatus ? ` · ${run.fabricStatus}` : '')],
    [cleaned, t('Test files removed', 'Fichiers de test supprimés')],
  ];
  return (
    <section className="run-journal">
      <h3>{t('Run journal', 'Journal d’exécution')}</h3>
      <ol>
        {entries.map(([date, label]) =>
          date ? (
            <li key={label}>
              <time dateTime={date}>{timestamp(date)}</time>
              <span>{label}</span>
            </li>
          ) : null
        )}
      </ol>
      {elapsed !== undefined && elapsed >= 0 ? (
        <small>
          {t('From confirmation to final check', 'De la confirmation au dernier contrôle')} :{' '}
          {Math.floor(elapsed / 60000)} min {Math.floor(elapsed / 1000) % 60} s
        </small>
      ) : null}
    </section>
  );
}
