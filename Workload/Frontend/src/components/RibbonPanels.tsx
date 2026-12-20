import { useId, type ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import {
  ArrowSquareDownColor,
  CodeBlockColor,
  CommentMultipleColor,
  OpenRegular,
} from '@fluentui/react-icons';
import versions from '../../../../build/versions.json';
import banner from '../../../../docs/images/banner.png';
import { useEditor, useWords } from '../context/WorkloadContext';
import { pendingRequests, utc } from '../model';
import type { Run, RunRequest } from '../types';
import { BookName, Modal, State } from './common';

function ProjectLink({
  path,
  children,
  icon,
  description,
}: {
  path: string;
  children: string;
  icon?: ReactNode;
  description?: string;
}) {
  const details = useId();
  return (
    <a
      className={description ? 'about-resource' : 'inline-link'}
      aria-label={children}
      aria-describedby={description ? details : undefined}
      href={`https://github.com/fredgis/FabricPRA${path}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      {icon}
      {description ? (
        <span>
          <strong>{children}</strong>
          <small id={details}>{description}</small>
        </span>
      ) : (
        children
      )}
      <OpenRegular aria-hidden />
    </a>
  );
}

export function About() {
  const { show, busy } = useEditor();
  const t = useWords();
  return (
    <Modal
      title={t('About FabricPRA')}
      footer={
        <Button disabled={busy} onClick={() => show()}>
          {t('Close')}
        </Button>
      }
    >
      <img
        className="about-banner"
        src={banner}
        width="2073"
        height="455"
        alt={t('FabricPRA: OneLake backup and recovery for Microsoft Fabric')}
      />
      <div className="about-body">
        <div className="about-summary">
          <div className="about-product">
            <img src="/pra.png" width="52" height="52" alt="" />
            <div>
              <h3>{t('Backup for PRA Zone Manager')}</h3>
              <strong>
                {t('Version')} {versions.product}
              </strong>
            </div>
          </div>
          <p>
            {t('Back up OneLake files and Delta tables to ADLS Gen2. Test recovery in a separate workspace.')}
          </p>
          <div className="about-license">
            {t('Open source')}
            <ProjectLink path="/blob/main/LICENSE">{t('MIT license')}</ProjectLink>
          </div>
        </div>
        <nav className="about-links" aria-label={t('GitHub resources')}>
          <ProjectLink path="" icon={<CodeBlockColor aria-hidden />} description="fredgis/FabricPRA">
            {t('GitHub repository')}
          </ProjectLink>
          <ProjectLink
            path="/releases"
            icon={<ArrowSquareDownColor aria-hidden />}
            description={t('Download the installation kit')}
          >
            {t('Releases')}
          </ProjectLink>
          <ProjectLink
            path="/issues"
            icon={<CommentMultipleColor aria-hidden />}
            description={t('Report a problem or suggest a feature')}
          >
            {t('Issues')}
          </ProjectLink>
        </nav>
      </div>
    </Modal>
  );
}

export function requestStatus(request: RunRequest, runs: Run[], polling: boolean) {
  const job = runs.find((run) => run.book.id === request.notebookId && run.id === request.instanceId);
  // Without an ID, an active job on this notebook could be the reserved run.
  const active = runs.some(
    (run) =>
      run.book.id === request.notebookId &&
      (!request.instanceId || run.id === request.instanceId) &&
      (run.status === 'queued' || run.status === 'running')
  );
  return { job, active, canReview: !active && (!request.instanceId || !polling) };
}

export function PendingRequests() {
  const { basePlan, inventory, polling, writable, busy, loading, dirty, refreshFailed, show } = useEditor();
  const t = useWords();
  const requests = pendingRequests(basePlan);
  return (
    <Modal
      title={t('Pending requests')}
      footer={
        <Button disabled={busy} onClick={() => show()}>
          {t('Close')}
        </Button>
      }
    >
      {requests.length ? (
        <ul className="request-list" aria-live="polite">
          {requests.map((request) => {
            const book = basePlan.notebooks.find((b) => b.id === request.notebookId)!;
            const { job, active, canReview } = requestStatus(request, inventory.runs, polling);
            const stale = refreshFailed || inventory.staleBooks?.includes(book.id);
            return (
              <li key={request.notebookId}>
                <div className="row">
                  <strong>
                    <BookName book={book} />
                  </strong>
                  {job ? (
                    <State status={job.status} />
                  ) : active ? (
                    t('This notebook has an active job.')
                  ) : polling && request.instanceId ? (
                    t('Waiting for job status')
                  ) : (
                    t('Status unknown')
                  )}
                  {stale ? <small>{t('Stale')}</small> : null}
                </div>
                <div>
                  {t('Job ID')}: <code>{request.instanceId ?? t('ID not received')}</code>
                </div>
                <small>
                  {t('Run requested')} ·{' '}
                  <time dateTime={request.requested}>{utc(request.requested)} UTC</time>
                </small>
                {!request.instanceId ? (
                  <p className="attention">{t('No job ID returned. Review the history before retrying.')}</p>
                ) : null}
                {writable && canReview ? (
                  <Button
                    size="small"
                    disabled={busy || loading || dirty}
                    aria-haspopup="dialog"
                    aria-label={`${t('Review request')} ${book.name}`}
                    onClick={() => show({ kind: 'release', request })}
                  >
                    {t('Review request')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status">{t('No pending requests.')}</p>
      )}
    </Modal>
  );
}
