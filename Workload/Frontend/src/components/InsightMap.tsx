import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import {
  ArrowLeftRegular,
  ArrowRightRegular,
  ChevronLeftRegular,
  ChevronRightRegular,
  CloudColor,
  CodeRegular,
  DocumentTextRegular,
  NotebookColor,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { count, displayDuration, keyOf, utc } from '../model';
import {
  sourceLabel,
  type Backup,
  type MapSelection,
  type ObjectHistory,
  type Occurrence,
} from '../insights';
import { mapDocument, mapMarkdown } from '../insightExport';
import { bytes, Modal, saveFile, State } from './common';
import { SourceIcon } from './OneLakeTreeBrowser';
import { useInsights } from './useInsights';
import './insightMap.css';

function Origin({ focus }: { focus: Backup | ObjectHistory }) {
  const t = useWords();
  if ('run' in focus) {
    const { run, expired, name, objects, test } = focus;
    const { receipt } = run;
    return (
      <div className="map-origin">
        <NotebookColor aria-hidden />
        <h3>{name}</h3>
        <State status={run.status} />
        <small>{utc(run.started)} UTC</small>
        <b>
          {objects.length} {t('sources')}
        </b>
        {receipt ? (
          <>
            <span>{bytes(count(run, 'bytes'))}</span>
            <span>
              {t('Data as of')} {utc(receipt.asOf)} UTC
            </span>
            {expired ? <b className="attention">{t('Expired')}</b> : null}
            {test ? (
              <b>
                {t('Restore tested')} · {displayDuration(test.elapsed, t('en-US'))}
              </b>
            ) : null}
          </>
        ) : (
          <span>{t('No receipt')}</span>
        )}
      </div>
    );
  }
  return (
    <div className="map-origin">
      <SourceIcon kind={focus.source.kind} />
      <h3>{sourceLabel(focus.source)}</h3>
      <span>{focus.source.lake.name}</span>
      <small>{focus.source.path}</small>
      <b>
        {focus.copies} {t('usable points')}
      </b>
      {focus.latest?.check ? (
        <>
          {focus.latest.check.version != null ? <span>Delta v{focus.latest.check.version}</span> : null}
          <span>
            {t('Point age')}: {displayDuration(focus.age!, t('en-US'))}
          </span>
        </>
      ) : (
        <span>{t('No verified copy')}</span>
      )}
    </div>
  );
}

function Branch({
  entry,
  reverse,
  pivot,
}: {
  entry: Occurrence;
  reverse: boolean;
  pivot: (v: MapSelection) => void;
}) {
  const t = useWords();
  const { source, check, backup, path } = entry;
  const { run, name, expired } = backup;
  const point = run.receipt?.point;
  const next: MapSelection = reverse
    ? { kind: 'backup', key: backup.key }
    : { kind: 'source', key: keyOf(source) };
  const other = reverse ? name : sourceLabel(source);
  const caption = reverse ? `${utc(run.started)} UTC` : source.lake.name;
  const tip = t(reverse ? 'Backup map' : source.kind === 'delta' ? 'Table map' : 'Object map');
  return (
    <li className="map-branch">
      <button className="map-peer" title={`${tip}: ${other}`} onClick={() => pivot(next)}>
        {reverse ? <NotebookColor aria-hidden /> : <SourceIcon kind={source.kind} />}
        <span>
          <b>{other}</b>
          <small>{caption}</small>
        </span>
      </button>
      <div className="map-check">
        <b className={!check ? '' : check.ok ? 'ok' : 'attention'}>
          {check ? `${check.verified}/${check.files} ${t('files')}` : t('No receipt')}
        </b>
        <span aria-hidden>
          <ArrowRightRegular />
        </span>
        <small>
          {check?.version != null ? `Delta v${check.version} · ` : ''}
          {check ? bytes(check.bytes) : t('Not measured')}
        </small>
      </div>
      <div className="map-storage">
        <CloudColor aria-hidden />
        <div>
          {reverse ? (
            <State status={run.status} />
          ) : check ? (
            <b className={check.ok ? 'ok' : 'attention'}>{check.ok ? t('Verified') : t('Check failed')}</b>
          ) : null}
          {expired ? <small>{t('Expired')}</small> : null}
          {point && path ? (
            <>
              <code>
                {reverse ? `${point.slice(0, 8)}/` : ''}
                {path}
              </code>
              {reverse ? (
                <small>
                  {run.book.destination.account} / {run.book.destination.container}
                </small>
              ) : null}
            </>
          ) : (
            <small>{t('No recorded point')}</small>
          )}
        </div>
      </div>
    </li>
  );
}

const pageSize = 8;
function Flow({ focus, pivot }: { focus: Backup | ObjectHistory; pivot: (v: MapSelection) => void }) {
  const t = useWords();
  const [page, setPage] = useState(0);
  const reverse = 'entries' in focus;
  const list = reverse ? focus.entries : focus.objects.map((obj) => ({ ...obj, backup: focus }));
  const pages = Math.ceil(list.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const visible = list.slice(current * pageSize, (current + 1) * pageSize);
  const details = reverse ? visible.map((e) => e.backup) : [focus];
  return (
    <>
      <div className="map-lead">
        <span>
          {reverse ? t('OneLake source') : t('Backup notebook')} <ArrowRightRegular aria-hidden />{' '}
          {reverse ? t('Backups') : t('OneLake objects')} <ArrowRightRegular aria-hidden /> ADLS Gen2
        </span>
        {pages > 1 ? (
          <div className="row">
            <Button
              icon={<ChevronLeftRegular />}
              disabled={!current}
              aria-label={t('Previous page')}
              onClick={() => setPage(current - 1)}
            />
            {current + 1} / {pages}
            <Button
              icon={<ChevronRightRegular />}
              disabled={current + 1 >= pages}
              aria-label={t('Next page')}
              onClick={() => setPage(current + 1)}
            />
          </div>
        ) : null}
      </div>
      <div className="map-tree">
        <Origin focus={focus} />
        {visible.length ? (
          <ul className="map-branches">
            {visible.map((entry) => (
              <Branch
                key={reverse ? entry.backup.key : keyOf(entry.source)}
                entry={entry}
                reverse={reverse}
                pivot={pivot}
              />
            ))}
          </ul>
        ) : (
          <p>{t('No recorded backups for this source.')}</p>
        )}
      </div>
      <p className="map-guidance">
        {reverse
          ? t('Select a notebook to see every object in that backup.')
          : t('Select a source to trace its other backups.')}{' '}
        {!reverse && !focus.run.receipt
          ? t('Source selection only. No receipt confirms a copy.')
          : t('Only a complete, unexpired verified point counts as usable.')}
      </p>
      <details className="map-proof">
        <summary>{t('Identifiers and storage paths')}</summary>
        {reverse ? (
          <>
            <p>
              {t('Lakehouse ID')}: <code>{focus.source.lake.id}</code>
            </p>
            {focus.notebooks.map((b) => (
              <p key={b.id}>
                {b.name}: <code>{b.id}</code>
              </p>
            ))}
          </>
        ) : null}
        {details.map(({ key, name, run, manifest, test }) => (
          <div key={key}>
            <b>
              {name} · {utc(run.started)} UTC
            </b>
            <p>
              {t('Execution ID')}: <code>{run.id}</code>
            </p>
            {manifest ? (
              <>
                <p>
                  {t('Manifest')}:{' '}
                  <code>
                    {run.book.destination.account}/{run.book.destination.container}/{manifest}
                  </code>
                </p>
                <p>
                  SHA-256: <code>{run.receipt?.hash}</code>
                </p>
              </>
            ) : (
              <p>{t('Source selection only. No receipt confirms a copy.')}</p>
            )}
            {test ? (
              <p>
                {t('Restore tested')}: {utc(test.checkedAt)} UTC · {displayDuration(test.elapsed, t('en-US'))}
              </p>
            ) : null}
          </div>
        ))}
      </details>
    </>
  );
}

export default function InsightMap({ initial }: { initial: MapSelection }) {
  const { show, basePlan, observedAt, gateway, loading, busy } = useEditor();
  const { view, incomplete } = useInsights();
  const t = useWords();
  const [trail, setTrail] = useState([initial]);
  const target = trail.at(-1)!;
  const focus =
    target.kind === 'backup' ? view.backups.find((b) => b.key === target.key) : view.objects.get(target.key);
  const title = t(
    target.kind === 'backup'
      ? 'Backup map'
      : focus && 'source' in focus && focus.source.kind === 'delta'
        ? 'Table map'
        : 'Object map'
  );
  const anchor = useRef<HTMLDivElement>(null);
  const pivot = (next: MapSelection) =>
    setTrail((path) => {
      const found = path.findIndex((item) => item.kind === next.kind && item.key === next.key);
      return found < 0 ? [...path, next] : path.slice(0, found + 1);
    });
  useLayoutEffect(() => {
    anchor.current?.focus({ preventScroll: true });
    anchor.current?.scrollIntoView({ block: 'nearest' });
  }, [target]);
  const blocked = !focus || observedAt === undefined || incomplete || busy || loading;
  const download = (json: boolean) => {
    if (blocked) return;
    const doc = mapDocument(
      { plan: basePlan, workspace: gateway.context.workspace, now: observedAt, demo: gateway.demo },
      focus
    );
    const id =
      'run' in focus
        ? focus.run.id
        : `${focus.source.lake.id.slice(0, 8)}-${sourceLabel(focus.source)
            .replace(/[^a-z0-9_.-]/gi, '_')
            .slice(-64)}`;
    const name = `FabricPRA-${doc.type}-${id}`;
    if (json) saveFile(`${name}.json`, JSON.stringify(doc, null, 2));
    else saveFile(`${name}.md`, mapMarkdown(doc), 'text/markdown;charset=utf-8');
  };
  return (
    <Modal
      title={title}
      footer={
        <>
          <Button disabled={blocked} icon={<DocumentTextRegular />} onClick={() => download(false)}>
            {t('Export Markdown')}
          </Button>
          <Button disabled={blocked} icon={<CodeRegular />} onClick={() => download(true)}>
            {t('Export JSON')}
          </Button>
          <Button disabled={busy} onClick={() => show()}>
            {t('Close')}
          </Button>
        </>
      }
    >
      <div ref={anchor} className="map-focus" tabIndex={-1} aria-label={title} role="group">
        {trail.length > 1 ? (
          <Button
            appearance="subtle"
            icon={<ArrowLeftRegular />}
            onClick={() => setTrail((path) => path.slice(0, -1))}
          >
            {t('Back')}
          </Button>
        ) : null}
        <b>{gateway.context.workspace.name}</b>
        {focus && 'run' in focus ? (
          <span>
            {focus.run.book.destination.account} / {focus.run.book.destination.container}
          </span>
        ) : null}
      </div>
      {incomplete ? (
        <p role="alert">{t('History is incomplete. Check access and refresh before exporting maps.')}</p>
      ) : null}
      {focus ? (
        <Flow key={target.key} focus={focus} pivot={pivot} />
      ) : (
        <p role="status">{t('This map is no longer available. Refresh the history.')}</p>
      )}
    </Modal>
  );
}
