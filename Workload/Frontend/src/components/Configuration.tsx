import { useEffect, useState } from 'react';
import { Button as FabricButton } from '@fabric-msft/fabric-react';
import { Button, Field, Input } from '@fluentui/react-components';
import {
  ArrowDownloadRegular,
  ArrowUploadRegular,
  ClipboardRegular,
  CloudColor,
  CodeBlockColor,
  CodeRegular,
  DatabaseColor,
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
  toggleSource,
  validateSelection,
} from '../model';
import { ipynb, notebook } from '../notebook';
import type { Cell, Deployment, Destination } from '../types';
import { saveFile } from './common';
import OneLakeTreeBrowser, { nameOf, SourceIcon } from './OneLakeTreeBrowser';

function DestinationForm() {
  const { plan, update, writable, busy } = useEditor(),
    t = useWords();
  const d = plan.destination;
  const dest = normalize(d);
  const fields: [keyof Destination, string, string][] = [
    ['account', t('Storage account', 'Compte de stockage'), 'myaccount'],
    ['container', t('Container', 'Conteneur'), 'backups'],
    ['prefix', t('Folder path', 'Dossier'), 'pra'],
  ];
  return (
    <section className="destination">
      <h2>{t('Destination', 'Destination')}</h2>
      <div className="azure-tile">
        <CloudColor />
        <div>
          <strong>Azure Data Lake Storage Gen2</strong>
          <small>{t('Microsoft Entra ID · Spark run identity', 'Microsoft Entra ID · identité Spark')}</small>
        </div>
        <ShieldCheckmarkColor />
      </div>
      <div className="fields">
        {fields.map(([key, label, placeholder]) => {
          const error =
            key === 'account' && d[key] && !/^[a-z0-9]{3,24}$/.test(dest.account)
              ? t('3 to 24 lowercase letters or digits.', '3 à 24 lettres minuscules ou chiffres.')
              : key === 'container' &&
                  d[key] &&
                  (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(dest.container) || dest.container.includes('--'))
                ? t(
                    'Use 3 to 63 lowercase letters, digits or single hyphens.',
                    '3 à 63 lettres minuscules, chiffres ou tirets simples.'
                  )
                : key === 'prefix' && /(^|\/)\.{1,2}(\/|$)|\/\/|[?#%\\]/.test(dest.prefix)
                  ? t('Enter a relative folder path.', 'Saisissez un chemin relatif.')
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
      <small>
        {t(
          'New backups keep the original names under Files/ and Tables/.',
          'Les nouvelles sauvegardes conservent les noms d’origine sous Files/ et Tables/.'
        )}
      </small>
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
      notify({ message: t('PySpark copied.', 'Code PySpark copié.') });
    } catch {
      notify({
        error: true,
        message: t(
          'Clipboard unavailable. Download the notebook instead.',
          'Presse-papiers indisponible. Téléchargez le notebook.'
        ),
      });
    }
  };
  return (
    <section className="preview pane">
      <div className="pane-heading">
        <h2>
          <CodeBlockColor />
          {t('Notebook preview', 'Aperçu du notebook')}
        </h2>
        {preview ? (
          <div className="actions">
            <Button size="small" appearance="subtle" icon={<ClipboardRegular />} onClick={() => void copy()}>
              {t('Copy', 'Copier')}
            </Button>
            <Button
              size="small"
              appearance="subtle"
              aria-label={t('Download notebook', 'Télécharger le notebook')}
              title={t('Download notebook', 'Télécharger le notebook')}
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
              {preview.cells.length} {t('cells', 'cellules')}
            </span>
            <span>Delta Lake / SHA-256</span>
          </div>
        </div>
      ) : (
        <div className="empty">
          <CodeBlockColor />
          <h3>{t('Review before you deploy', 'Vérifier avant de déployer')}</h3>
          <p>
            {t(
              'Choose your sources and destination, then generate the notebook. Nothing runs in the preview.',
              'Choisissez les sources et la cible, puis générez le notebook. L’aperçu ne lance rien.'
            )}
          </p>
        </div>
      )}
    </section>
  );
}

export default function Configuration() {
  const { plan, update, writable, busy, deploy, show } = useEditor(),
    t = useWords();
  const [current, setCurrent] = useState<{ book: Deployment; cells: Cell[]; key: string }>();
  const [revision, generate] = useState(0);
  const [issue, setIssue] = useState('');
  const key = definitionKey(plan);
  const preview = current?.key === key ? current : undefined;
  const linked = preview && plan.notebooks.find((b) => b.signature === preview.book.signature);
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
  const blocked = busy || !writable || !preview;
  const problem = !sources.length
    ? t(
        'Select at least one source to generate a notebook.',
        'Sélectionnez au moins une source pour générer un notebook.'
      )
    : !plan.destination.account || !plan.destination.container
      ? t('Enter an account and a container.', 'Saisissez un compte et un conteneur.')
      : issue;
  return (
    <div className="configuration">
      <OneLakeTreeBrowser />
      <section className="builder pane">
        <div className="pane-heading">
          <h2>
            <ShieldCheckmarkColor />
            {t('Backup plan', 'Plan de sauvegarde')}
          </h2>
          <span className="muted">
            {sources.length} {t('selected', 'sélectionnés')}
          </span>
        </div>
        <div className="builder-body">
          <div className="flow" aria-label={t('Backup path', 'Chemin de sauvegarde')}>
            <div>
              <DatabaseColor />
              OneLake
            </div>
            <span />
            <div>
              <NotebookColor />
              PySpark
            </div>
            <span />
            <div>
              <CloudColor />
              ADLS Gen2
            </div>
          </div>
          <div className="sources-title">
            <h3>{t('Selected sources', 'Sources sélectionnées')}</h3>
            {writable && sources.length ? (
              <Button
                disabled={busy}
                size="small"
                appearance="transparent"
                onClick={() => update({ sources: [] })}
              >
                {t('Clear all', 'Tout retirer')}
              </Button>
            ) : null}
          </div>
          {sources.length ? (
            <ul className="sources">
              {sources.map((s) => (
                <li key={keyOf(s)}>
                  <SourceIcon kind={s.kind} />
                  <span title={`${s.lake.name}/${s.path}`}>{nameOf(s)}</span>
                  <small>
                    {s.kind === 'delta'
                      ? 'Delta'
                      : s.kind === 'file'
                        ? t('File', 'Fichier')
                        : t('Folder', 'Dossier')}
                  </small>
                  {writable ? (
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<DismissRegular />}
                      disabled={busy}
                      aria-label={`${t('Remove', 'Retirer')} ${nameOf(s)}`}
                      onClick={() => update({ sources: toggleSource(sources, s, false) })}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">
              {t(
                'Select items in OneLake Explorer. A selected folder includes its contents.',
                'Choisissez des éléments dans OneLake. Un dossier inclut tout son contenu.'
              )}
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
            {problem ||
              (plan.pending
                ? t(
                    'You can deploy. Review the previous run before executing again.',
                    'Déploiement possible. Vérifiez la demande précédente avant de relancer.'
                  )
                : linked
                  ? t(
                      'Already linked. Change the selection or destination for a new notebook.',
                      'Notebook déjà lié. Modifiez la sélection ou la destination pour en créer un autre.'
                    )
                  : t('Deploy only creates the notebook.', 'Déployer crée uniquement le notebook.'))}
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
              {t('Generate', 'Générer')}
            </Button>
            <FabricButton
              role="button"
              aria-disabled={blocked}
              appearance="primary"
              disabled={blocked}
              onClick={() => {
                if (!blocked) void deploy();
              }}
            >
              <span slot="start">
                <ArrowUploadRegular />
              </span>
              {t('Deploy', 'Déployer')}
            </FabricButton>
            <Button
              icon={<PlayRegular />}
              disabled={blocked || !!plan.pending}
              onClick={() => show({ kind: 'execute' })}
            >
              {t('Execute', 'Exécuter')}
            </Button>
          </div>
        </footer>
      </section>
      <Preview preview={preview} />
    </div>
  );
}
