import { useState } from 'react';
import { Button, Field, Input } from '@fluentui/react-components';
import { ArrowRepeatAllRegular, DeleteRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { recoveryPaths } from '../model';
import type { CleanupReview } from '../operations';
import {
  cleanupEligible,
  exerciseId,
  expiredEvidence,
  journalFailure,
  retryEligible,
} from '../recoveryEvidence';
import type { Deployment, Run } from '../types';
import { Feedback } from './common';

export function RecoveryActions({
  run,
  disabled,
  onCleaned,
}: {
  run: Run;
  disabled: boolean;
  onCleaned: (at: string) => void;
}) {
  const { plan, gateway, commands, canExecute, show, perform, commit, submitted, busy } = useEditor();
  const t = useWords();
  const [retry, setRetry] = useState<Deployment>();
  const [cleanup, setCleanup] = useState<CleanupReview>();
  const [typed, type] = useState('');
  const {
    book: { restore },
    receipt,
  } = run;
  const cancel = () => {
    setRetry(undefined);
    setCleanup(undefined);
    type('');
  };
  if (!canExecute) return null;
  if (cleanup && restore && receipt) {
    const paths = recoveryPaths(run.book.sources, restore.target, exerciseId(restore));
    const matches = typed === cleanup.exercise;
    return (
      <section className="transfer-review">
        <h3 aria-live="polite">{t('Confirm test cleanup')}</h3>
        <strong>
          {restore.target.workspace.name} / {restore.target.lake.name}
        </strong>
        <p>
          {t(
            'Only verified files with matching versions will be deleted. Empty directories, incomplete objects, backups and journals stay in place.'
          )}
        </p>
        <ul className="mapping">
          {receipt.checks.map((c, i) =>
            c.ok ? (
              <li key={c.source}>
                <code>{paths[i]}</code>
                {c.verified} {t('files')}
              </li>
            ) : null
          )}
        </ul>
        <Field
          required
          label={t('Exercise ID')}
          hint={
            <>
              {t('Type this ID to confirm:')} <code>{cleanup.exercise}</code>
            </>
          }
          validationMessage={typed && !matches ? t('The exercise ID does not match.') : undefined}
          validationState={typed && !matches ? 'error' : 'none'}
        >
          <Input disabled={busy} value={typed} autoComplete="off" onChange={(_, data) => type(data.value)} />
        </Field>
        <div className="actions">
          <Button disabled={busy} onClick={cancel}>
            {t('Cancel cleanup')}
          </Button>
          <Button
            disabled={disabled || !matches}
            icon={<DeleteRegular />}
            onClick={() =>
              void perform(t('Removing test files'), async () => {
                try {
                  await commands.cleanup(plan, run, cleanup, typed);
                  onCleaned(new Date(gateway.sampleTime ?? Date.now()).toISOString());
                } finally {
                  cancel();
                }
              })
            }
          >
            {t('Delete test files')}
          </Button>
        </div>
      </section>
    );
  }
  if (restore)
    return cleanupEligible(run) && gateway.cleanupTest ? (
      <div className="actions">
        <Button
          disabled={disabled}
          icon={<DeleteRegular />}
          onClick={() =>
            void perform(t('Checking test ownership'), async () =>
              setCleanup(await commands.reviewCleanup(plan, run))
            )
          }
        >
          {t('Review test cleanup')}
        </Button>
      </div>
    ) : null;
  if (!['partial', 'failed', 'unverified'].includes(run.status)) return null;
  if (retry && receipt)
    return (
      <section className="transfer-review">
        <h3 aria-live="polite">{t('Confirm selective retry')}</h3>
        <p>
          {t(
            'Recheck the pinned versions and retry only these sources. Verified copies are reused in a new point with the original data time. The previous point is not changed.'
          )}
        </p>
        <ul className="mapping">
          {receipt.checks.map((c, i) =>
            !c.ok ? (
              <li key={c.source}>
                <strong>
                  {retry.sources[i].lake.name} / {retry.sources[i].path}
                </strong>
                <code>{c.version != null ? `Delta v${c.version}` : `SHA-256: ${c.fingerprint}`}</code>
              </li>
            ) : null
          )}
        </ul>
        <div className="actions">
          <Button disabled={busy} onClick={cancel}>
            {t('Cancel retry')}
          </Button>
          <Button
            appearance="primary"
            disabled={disabled}
            onClick={() =>
              void perform(t('Retrying failed sources'), async () => {
                try {
                  submitted(await commands.retry(plan, run, retry, commit));
                } finally {
                  cancel();
                }
              })
            }
          >
            {t('Run selective retry')}
          </Button>
        </div>
      </section>
    );
  const canRetry =
    !!gateway.verifyRetry && retryEligible(run) && !expiredEvidence(run, gateway.sampleTime ?? Date.now());
  return (
    <div className="actions">
      {canRetry ? (
        <Button
          disabled={disabled}
          icon={<ArrowRepeatAllRegular />}
          onClick={() =>
            void perform(t('Checking recorded versions'), async () =>
              setRetry(await commands.reviewRetry(plan, run))
            )
          }
        >
          {t('Retry failed items')}
        </Button>
      ) : (
        <Feedback>
          {receipt?.checks.some(journalFailure)
            ? t(
                'Keep this point for inspection. Run the updated backup notebook to create a new verified point.'
              )
            : t('Missing or unsupported versions require a new full backup.')}
        </Feedback>
      )}
      {!run.book.retry &&
      plan.notebooks.some((b) => b.id === run.book.id && b.signature === run.book.signature) ? (
        <Button disabled={disabled} onClick={() => show({ kind: 'execute', book: run.book })}>
          {t('Full backup')}
        </Button>
      ) : null}
    </div>
  );
}
