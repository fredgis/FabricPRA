import { useEffect, useState } from 'react';
import { Badge, Button as FabricButton } from '@fabric-msft/fabric-react';
import { Button, Field, Input } from '@fluentui/react-components';
import {
  ArrowDownloadRegular,
  ArrowUploadRegular,
  ClipboardRegular,
  CloudColor,
  CodeBlockColor,
  CodeRegular,
  DocumentColor,
  TableColor,
  DismissRegular,
  NotebookColor,
  PlayRegular,
  ShieldCheckmarkColor,
} from '@fluentui/react-icons';
import { Highlight, themes } from 'prism-react-renderer';
import { useEditor, useWords } from '../context/WorkloadContext';
import {
  definitionKey,
  deployment,
  errorText,
  keyOf,
  normalize,
  pendingFor,
  toggleSource,
  validateSelection,
} from '../model';
import { ipynb, notebook } from '../notebook';
import type { Cell, Deployment, Destination } from '../types';
import { Modal, saveFile } from './common';
import { PortablePlan } from './PortablePlan';
import { NotebookMode } from './NotebookMode';
import OneLakeTreeBrowser, { nameOf, SourceIcon } from './OneLakeTreeBrowser';

function DestinationForm() {
  const { plan, update, writable, busy } = useEditor(),
    t = useWords();
  const d = plan.destination;
  const [choosing, choose] = useState(false);
  const dest = normalize(d);
  const fields: [keyof Destination, string, string][] = [
    ['account', t('Storage account'), 'myaccount'],
    ['container', t('Container'), 'backups'],
    ['prefix', t('Folder path'), 'pra'],
  ];
  return (
    <section className="destination">
      <div className="row provider-heading">
        <h2>Destination</h2>
        {writable ? (
          <Button size="small" appearance="subtle" disabled={busy} onClick={() => choose(true)}>
            {t('Change cloud')}
          </Button>
        ) : null}
      </div>
      {choosing ? (
        <Modal
          title={t('Storage provider')}
          onDismiss={() => choose(false)}
          footer={<Button onClick={() => choose(false)}>{t('Cancel')}</Button>}
        >
          <div className="providers">
            <Button icon={<CloudColor />} appearance="primary" onClick={() => choose(false)}>
              Azure Data Lake Storage Gen2
            </Button>
            {['AWS', 'GCP'].map((label) => (
              <Button key={label} disabled>
                {label}{' '}
                <Badge color="informative" appearance="tint">
                  {t('Soon')}
                </Badge>
              </Button>
            ))}
          </div>
          <p>{t('Only Azure storage is available. Your current settings will be kept.')}</p>
        </Modal>
      ) : null}
      <div className="azure-tile">
        <CloudColor />
        <div>
          <strong>Azure Data Lake Storage Gen2</strong>
          <small>{t('Microsoft Entra ID · Spark run identity')}</small>
        </div>
        <ShieldCheckmarkColor />
      </div>
      <div className="fields">
        {fields.map(([key, label, placeholder]) => {
          const error =
            key === 'account' && d[key] && !/^[a-z0-9]{3,24}$/.test(dest.account)
              ? t('3 to 24 lowercase letters or digits.')
              : key === 'container' &&
                  d[key] &&
                  (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(dest.container) || dest.container.includes('--'))
                ? t('Use 3 to 63 lowercase letters, digits or single hyphens.')
                : key === 'prefix' && /(^|\/)\.{1,2}(\/|$)|\/\/|[?#%\\]/.test(dest.prefix)
                  ? t('Enter a relative folder path.')
                  : undefined;
          return (
            <Field
              key={key}
              label={label}
              required={key !== 'prefix'}
              validationMessage={error}
              validationState={error ? 'error' : 'none'}
            >
              <Input
                placeholder={placeholder}
                spellCheck={false}
                autoComplete="off"
                value={d[key]}
                disabled={busy || !writable}
                onChange={(_, v) => update({ destination: { ...d, [key]: v.value } })}
              />
            </Field>
          );
        })}
      </div>
      {dest.account && dest.container ? (
        <div className="uri">
          abfss://{dest.container}@{dest.account}.dfs.core.windows.net/{dest.prefix}
        </div>
      ) : null}
      <small>{t('New backups keep the original names under Files/ and Tables/.')}</small>
    </section>
  );
}

function CodeCell({ cell, index }: { cell: Cell; index: number }) {
  const [open, setOpen] = useState(index === 0);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="cell-no">[{index + 1}]</span> {cell.title}
      </summary>
      {open ? (
        <Highlight theme={themes.vsDark} code={cell.code} language="python">
          {({ tokens, getLineProps, getTokenProps }) => (
            <pre tabIndex={0} aria-label={cell.title}>
              {tokens.map((line, n) => (
                <div key={n} {...getLineProps({ line })}>
                  <span className="line-no" aria-hidden>
                    {n + 1}
                  </span>
                  {line.map((token, i) => (
                    <span key={i} {...getTokenProps({ token })} />
                  ))}
                </div>
              ))}
            </pre>
          )}
        </Highlight>
      ) : null}
    </details>
  );
}

function Preview({ preview }: { preview?: { book: Deployment; cells: Cell[] } }) {
  const { notify } = useEditor(),
    t = useWords();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(preview!.cells.map((c) => c.code).join('\n\n'));
      notify({ message: t('PySpark copied.') });
    } catch {
      notify({
        error: true,
        message: t('Clipboard unavailable. Download the notebook instead.'),
      });
    }
  };
  return (
    <section className="preview pane">
      <div className="pane-heading">
        <h2>
          <CodeBlockColor />
          {t('Notebook preview')}
        </h2>
        {preview ? (
          <div className="actions">
            <Button size="small" appearance="subtle" icon={<ClipboardRegular />} onClick={() => void copy()}>
              {t('Copy')}
            </Button>
            <Button
              size="small"
              appearance="subtle"
              aria-label={t('Download notebook')}
              title={t('Download notebook')}
              icon={<ArrowDownloadRegular />}
              onClick={() =>
                saveFile(
                  `${preview.book.name}.ipynb`,
                  new TextDecoder().decode(
                    Uint8Array.from(atob(ipynb(preview.cells)), (c) => c.charCodeAt(0))
                  )
                )
              }
            />
          </div>
        ) : null}
      </div>
      {preview ? (
        <div className="code-view">
          <div className="code-title">
            <NotebookColor />
            <b>{preview.book.name}.ipynb</b>
            <span>PySpark</span>
          </div>
          <div className="cells">
            {preview.cells.map((cell, i) => (
              <CodeCell key={cell.title} cell={cell} index={i} />
            ))}
          </div>
          <div className="code-foot">
            <span>
              {preview.cells.length} {t('cells')}
            </span>
            <span>Delta Lake / SHA-256</span>
          </div>
        </div>
      ) : (
        <div className="empty">
          <CodeBlockColor />
          <h3>{t('Review before you deploy')}</h3>
          <p>
            {t(
              'Choose your sources and destination, then generate the notebook. Nothing runs in the preview.'
            )}
          </p>
        </div>
      )}
    </section>
  );
}

export default function Configuration() {
  const {
      plan,
      basePlan,
      loadSelection,
      dirty,
      update,
      writable,
      busy,
      deploy,
      show,
      canExecute,
      editing,
      editDirty,
      upgradeAvailable,
      inventory,
    } = useEditor(),
    t = useWords();
  const [current, setCurrent] = useState<{ book: Deployment; cells: Cell[]; key: string }>();
  const [revision, generate] = useState(0);
  const [issue, setIssue] = useState('');
  const key = definitionKey(plan);
  const actualName = editing && (inventory.available.find((b) => b.id === editing.id)?.name ?? editing.name);
  const preview =
    current?.key === key
      ? actualName
        ? { ...current, book: { ...current.book, name: actualName } }
        : current
      : undefined;
  const linked = editing ?? (preview && plan.notebooks.find((b) => b.signature === preview.book.signature));
  const pending = linked && pendingFor(plan, linked.id);
  useEffect(() => {
    let active = true;
    deployment(plan)
      .then((book) => {
        if (active) {
          setCurrent({ key, book, cells: notebook(book, plan.itemId, plan.workspaceId) });
          setIssue('');
        }
      })
      .catch((e) => {
        if (active) {
          setCurrent(undefined);
          setIssue(errorText(e));
        }
      });
    return () => {
      active = false;
    };
  }, [key, plan, revision]);
  const { sources } = plan;
  const blocked = busy || !canExecute || !preview;
  const problem = !sources.length
    ? t('Select at least one source to generate a notebook.')
    : !plan.destination.account || !plan.destination.container
      ? t('Enter an account and a container.')
      : issue;
  return (
    <div className="configuration">
      <OneLakeTreeBrowser />
      <section className="builder pane">
        <div className="pane-heading">
          <h2>
            <ShieldCheckmarkColor />
            {t('Backup plan')}
          </h2>
          <span className="muted">
            {sources.length} {t('selected')}
          </span>
        </div>
        <div className="builder-body">
          {writable ? <NotebookMode /> : null}
          {!editing ? <PortablePlan /> : null}
          <figure
            className="source-route"
            aria-label={t('Backup path: OneLake to ADLS Gen2 through PySpark')}
          >
            <div className="route-inputs">
              <span>
                <TableColor aria-hidden />
                <strong>{sources.filter((s) => s.kind === 'delta').length}</strong> Delta
              </span>
              <span>
                <DocumentColor aria-hidden />
                <strong>{sources.filter((s) => s.kind !== 'delta').length}</strong> Files
              </span>
            </div>
            <svg viewBox="0 0 60 64" aria-hidden="true" preserveAspectRatio="none">
              <path d="M0 13 C34 13 18 32 54 32 M0 51 C34 51 18 32 54 32" />
              <circle cx="54" cy="32" r="3" />
            </svg>
            <div className="route-node">
              <NotebookColor aria-hidden />
              <strong>PySpark</strong>
            </div>
            <svg viewBox="0 0 60 64" aria-hidden="true" preserveAspectRatio="none">
              <path d="M3 32 H56 M49 26 L56 32 L49 38" />
            </svg>
            <div className="route-node">
              <CloudColor aria-hidden />
              <strong>ADLS Gen2</strong>
            </div>
          </figure>
          <div className="sources-title">
            <h3>{t('Selected sources')}</h3>
            {!editing && !dirty && !sources.length && basePlan.sources.length ? (
              <Button size="small" appearance="subtle" disabled={busy} onClick={loadSelection}>
                {t('Load saved selection')}
              </Button>
            ) : null}
            {writable && sources.length ? (
              <Button
                disabled={busy}
                size="small"
                appearance="transparent"
                onClick={() => update({ sources: [] })}
              >
                {t('Clear all')}
              </Button>
            ) : null}
          </div>
          {sources.length ? (
            <ul className="sources">
              {sources.map((s) => (
                <li key={keyOf(s)}>
                  <SourceIcon kind={s.kind} />
                  <span title={`${s.lake.name}/${s.path}`}>{nameOf(s)}</span>
                  <small>{s.kind === 'delta' ? 'Delta' : s.kind === 'file' ? t('File') : t('Folder')}</small>
                  {writable ? (
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<DismissRegular />}
                      disabled={busy}
                      aria-label={`${t('Remove')} ${nameOf(s)}`}
                      onClick={() => update({ sources: toggleSource(sources, s, false) })}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">
              {t('Select items in OneLake Explorer. A selected folder includes its contents.')}
            </p>
          )}
          <DestinationForm />
        </div>
        <footer className="builder-foot">
          <p
            className={
              issue && sources.length && plan.destination.container && plan.destination.account
                ? 'problem'
                : 'muted'
            }
            aria-live="polite"
          >
            {(!canExecute && writable
              ? t('Workspace write access is required to deploy or execute.')
              : problem) ||
              (editing
                ? pending
                  ? t('Wait for this notebook to finish before updating it.')
                  : editDirty
                    ? t('Review the table and file changes before updating this notebook.')
                    : upgradeAvailable
                      ? t('Upgrade the backup code without changing the selected sources or schedules.')
                      : t('Editing the existing notebook. Select or remove sources in OneLake.')
                : pending
                  ? t('You can deploy. Review the previous run before executing again.')
                  : linked
                    ? t('Already linked. Change the selection or destination for a new notebook.')
                    : t('Deploy only creates the notebook.'))}
          </p>
          <div className="actions">
            <Button
              icon={<CodeRegular />}
              disabled={!!problem || busy}
              onClick={() => {
                validateSelection({ ...plan, destination: normalize(plan.destination) });
                generate(revision + 1);
                document.querySelector<HTMLDetailsElement>('.cells details')?.setAttribute('open', '');
                document.querySelector('.preview')?.scrollIntoView({ block: 'nearest' });
              }}
            >
              {t('Generate')}
            </Button>
            {editing ? (
              <Button
                appearance="primary"
                icon={<ArrowUploadRegular />}
                disabled={blocked || (!editDirty && !upgradeAvailable) || !!pending}
                onClick={() => show({ kind: 'updateNotebook' })}
              >
                {upgradeAvailable && !editDirty ? t('Upgrade notebook') : t('Update notebook')}
              </Button>
            ) : (
              <FabricButton
                role="button"
                aria-disabled={blocked}
                appearance="primary"
                disabled={blocked}
                onClick={() => {
                  if (!blocked && preview) void deploy(linked?.name ?? preview.book.name);
                }}
              >
                <span slot="start">
                  <ArrowUploadRegular />
                </span>
                {t('Deploy')}
              </FabricButton>
            )}
            <Button
              icon={<PlayRegular />}
              disabled={blocked || !!pending || editDirty}
              onClick={() => show({ kind: 'execute', book: editing })}
            >
              {t('Execute')}
            </Button>
          </div>
        </footer>
      </section>
      <Preview preview={preview} />
    </div>
  );
}
