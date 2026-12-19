import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, FluentProvider, Tab, TabList, ProgressBar } from '@fluentui/react-components';
import {
  CalendarLtrRegular,
  ChartMultipleRegular,
  DismissRegular,
  NotebookRegular,
  SettingsRegular,
} from '@fluentui/react-icons';
import { fabricDarkTheme, fabricLightTheme, setTheme } from '@fabric-msft/theme';
import { setStrings } from '@fabric-msft/localization';
import { strings as enStrings } from '@fabric-msft/localization/locales/en';
import { strings as frStrings } from '@fabric-msft/localization/locales/fr';
import { errorText } from './model';
import type { Gateway, Plan } from './types';
import {
  useEditor,
  useEditorState,
  useWords,
  Words,
  WorkloadContext,
  type Page,
} from './context/WorkloadContext';
import { Feedback, Modal, BookName } from './components/common';
import Configuration from './components/Configuration';
import { WorkbenchRibbon, type Preferences } from './components/WorkbenchRibbon';
import { PlanMonitor } from './components/PlanMonitor';
import './style.css';

const Executions = lazy(() => import('./components/Executions'));
const Schedules = lazy(() => import('./components/Schedules'));
const Notebooks = lazy(() => import('./components/Notebooks'));
const ScheduleEditor = lazy(() => import('./components/ScheduleEditor'));
const Recovery = lazy(() => import('./components/Recovery'));
const pages = { Configuration, Executions, Schedules, Notebooks };
const icons = {
  Configuration: SettingsRegular,
  Executions: ChartMultipleRegular,
  Schedules: CalendarLtrRegular,
  Notebooks: NotebookRegular,
};
const french = {
  Configuration: 'Configuration',
  Executions: 'Exécutions',
  Schedules: 'Planifications',
  Notebooks: 'Notebooks',
};

// Fabric 1.7 ships English fallback labels for these French component strings.
const frenchControls = {
  ...frStrings,
  Dialog_Close: 'Fermer',
  Pagination_FirstPage: 'Première page',
  Pagination_LastPage: 'Dernière page',
  Pagination_Previous: 'Précédent',
  Pagination_PreviousPage: 'Page précédente',
  Pagination_Next: 'Suivant',
  Pagination_NextPage: 'Page suivante',
  Pagination_PageNumbers: 'Numéros de page',
  Pagination_PageSummary: 'Choisir une page',
  Pagination_PageOption: 'Page {page} sur {total}',
};

function EditorPanel() {
  const { panel, show, plan, commands, commit, perform, submitted, busy, persist, reload, canExecute } =
    useEditor();
  const t = useWords();
  if (!panel) return null;
  if (panel.kind === 'edit' || panel.kind === 'deployed' || panel.kind === 'delete')
    return <ScheduleEditor key={panel.kind} />;
  if (panel.kind === 'objectives' || panel.kind === 'detail' || panel.kind === 'restore')
    return <Recovery key={panel.kind} />;
  const execute = panel.kind === 'execute';
  const reset = panel.kind === 'reset';
  const title = execute
    ? t('Run backup now?', 'Lancer la sauvegarde ?')
    : reset
      ? t('Discard unsaved changes?', 'Ignorer les modifications ?')
      : t('Clear this request?', 'Effacer cette demande ?');
  const label = execute
    ? t('Run backup', 'Exécuter')
    : reset
      ? t('Discard changes', 'Ignorer')
      : t('Clear request', 'Effacer');
  return (
    <Modal
      title={title}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Cancel', 'Annuler')}
          </Button>
          <Button
            appearance="primary"
            disabled={busy || (execute && !canExecute)}
            onClick={() => {
              if (panel.kind === 'execute')
                void perform(t('Requesting an instance', 'Demande d’exécution'), async () =>
                  submitted(await commands.execute(plan, commit, panel.book))
                );
              else if (reset) void reload();
              else void persist({ pending: undefined });
            }}
          >
            {label}
          </Button>
        </>
      }
    >
      {panel.kind === 'execute' ? (
        <>
          {panel.book ? (
            <BookName book={panel.book} />
          ) : (
            <p>
              {t(
                'FabricPRA will deploy the current plan if needed, then request one run.',
                'FabricPRA déploiera le plan si nécessaire, puis demandera une seule exécution.'
              )}
            </p>
          )}
          <p>
            {(panel.book ?? plan).sources.length} {t('sources to copy to', 'sources à copier dans')}{' '}
            <b>
              {(panel.book ?? plan).destination.account}/{(panel.book ?? plan).destination.container}
            </b>
          </p>
          <p>
            {t(
              'This uses Spark capacity. Check the result in Executions.',
              'Cette opération utilise la capacité Spark. Consultez le résultat dans Exécutions.'
            )}
          </p>
        </>
      ) : reset ? (
        t(
          'Reload the last saved plan. No notebook, schedule or backup will be deleted.',
          'Recharger le dernier plan enregistré. Aucun notebook, horaire ou point de reprise ne sera supprimé.'
        )
      ) : (
        t(
          'Check the job in Fabric first. Clearing the request allows a new run. It does not cancel any running job.',
          'Vérifiez d’abord la tâche dans Fabric. Effacer la demande permet une nouvelle exécution sans annuler la précédente.'
        )
      )}
    </Modal>
  );
}

function Workbench(options: Preferences) {
  const { readable, panel } = useEditor();
  return (
    <main
      className="workbench"
      ref={(element) => {
        if (element) element.inert = readable && !!panel;
      }}
    >
      {readable ? <WorkbenchRibbon {...options} /> : null}
      <PlanMonitor />
      <EditorContent />
    </main>
  );
}

function EditorContent() {
  const t = useWords();
  const editor = useEditor();
  const {
    gateway,
    page,
    navigate,
    plan,
    busy,
    dirty,
    writable,
    readable,
    loading,
    show,
    notice,
    notify,
    working,
    inventory,
    panel,
    polling,
    refreshPermissions,
    perform,
  } = editor;
  const Content = pages[page];
  if (!readable) {
    return (
      <div className="loading">
        <Feedback error>
          {t(
            'Read access is required. Your draft has not been discarded.',
            'Accès en lecture requis. Votre brouillon est conservé.'
          )}
        </Feedback>
        <Button
          disabled={busy}
          onClick={() =>
            void perform(t('Checking permissions', 'Vérification des droits'), async () => {
              await refreshPermissions();
            })
          }
        >
          {t('Retry', 'Réessayer')}
        </Button>
      </div>
    );
  }
  return (
    <>
      <div className="nav">
        <TabList
          selectedValue={page}
          aria-label="FabricPRA"
          onTabSelect={(_, d) => navigate(d.value as Page)}
        >
          {(Object.keys(pages) as Page[]).map((key) => {
            const Icon = icons[key];
            return (
              <Tab
                id={`tab-${key}`}
                aria-controls={page === key ? 'content' : undefined}
                icon={<Icon />}
                value={key}
                key={key}
              >
                {t(key, french[key])}
              </Tab>
            );
          })}
        </TabList>
        <span className="context-hint">
          {dirty ? t('Unsaved changes', 'Modifications en cours') : gateway.context.workspace.name}
        </span>
      </div>
      {!gateway.context.canWrite ? (
        <Feedback>
          {t(
            'Read-only. You can inspect this plan, its history and its schedules.',
            'Lecture seule. Le plan, l’historique et les horaires restent consultables.'
          )}
        </Feedback>
      ) : null}
      {dirty && page !== 'Configuration' ? (
        <Feedback>
          {t(
            'Save or discard your configuration changes before editing other settings.',
            'Enregistrez ou ignorez les modifications avant de changer les paramètres.'
          )}
        </Feedback>
      ) : null}
      {plan.pending ? (
        <div className="pending" role="status">
          <span>
            {t('Run requested', 'Exécution demandée')} :{' '}
            {plan.pending.instanceId ?? t('ID not received', 'ID non reçu')}{' '}
            {polling ? t('(monitoring)', '(suivi)') : ''}
          </span>
          {writable && !polling ? (
            <Button
              size="small"
              disabled={busy || loading || dirty}
              onClick={() => show({ kind: 'release' })}
            >
              {t('Review request', 'Vérifier la demande')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {inventory.problems.length ? (
        <details className="issues">
          <summary>
            {t('Incomplete inventory', 'Inventaire incomplet')} ({inventory.problems.length})
          </summary>
          {inventory.problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </details>
      ) : null}
      {busy && !panel ? (
        <div className="action-feedback" role="status">
          {working}...
          <ProgressBar />
        </div>
      ) : null}
      {notice && !panel ? (
        <div className="notification">
          <Feedback error={notice.error}>{notice.message}</Feedback>
          <Button
            size="small"
            appearance="subtle"
            icon={<DismissRegular />}
            aria-label={t('Dismiss', 'Fermer')}
            onClick={() => notify(undefined)}
          />
        </div>
      ) : null}
      <Suspense fallback={<Loading />}>
        <div className="content" role="tabpanel" id="content" aria-labelledby={`tab-${page}`}>
          <Content />
        </div>
      </Suspense>
      {editor.layers.map(({ panel }, index) => {
        const selected =
          panel.kind === 'detail'
            ? inventory.runs.find((run) => run.id === panel.run.id && run.book.id === panel.run.book.id)
            : undefined;
        return (
          <WorkloadContext.Provider
            key={index}
            value={{
              ...editor,
              panelIndex: index,
              panel: selected ? { kind: 'detail', run: selected } : panel,
            }}
          >
            <Suspense
              fallback={
                <Modal drawer title={t('Loading', 'Chargement')} footer={null}>
                  <Loading />
                </Modal>
              }
            >
              <EditorPanel />
            </Suspense>
          </WorkloadContext.Provider>
        );
      })}
    </>
  );
}

function Loading() {
  const t = useWords();
  return (
    <div role="status" className="loading">
      {t('Opening FabricPRA...', 'Ouverture de FabricPRA...')}
      <ProgressBar />
    </div>
  );
}

type Opened = { gateway: Gateway; initial: Plan };
function Loaded({
  data,
  modified,
  ...options
}: { data: Opened; modified: (v: boolean) => void } & Parameters<typeof Workbench>[0]) {
  const editor = useEditorState(data.gateway, data.initial, modified);
  return (
    <WorkloadContext.Provider value={editor}>
      <Workbench {...options} />
    </WorkloadContext.Provider>
  );
}

class Boundary extends Component<{ children: ReactNode }> {
  static contextType = Words;
  declare context: React.ContextType<typeof Words>;
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="loading">
        {this.context('Unable to display this plan.', 'Impossible d’afficher ce plan.')}{' '}
        <Button onClick={() => location.reload()}>
          {this.context('Reload FabricPRA', 'Recharger FabricPRA')}
        </Button>
      </div>
    ) : (
      this.props.children
    );
  }
}

type Connect = () => Promise<Gateway>;
function App({
  connect,
  modified,
  ...options
}: {
  connect: Connect;
  modified: (v: boolean) => void;
} & Preferences) {
  const [data, setData] = useState<Opened>();
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  const theme = options.dark ? fabricDarkTheme : fabricLightTheme;
  const t = options.fr ? inFrench : inEnglish;
  useEffect(() => {
    let active = true;
    setFailure('');
    connect()
      .then(async (gateway) => ({ gateway, initial: await gateway.load() }))
      .then((next) => {
        if (active) setData(next);
      })
      .catch((e) => {
        if (active) setFailure(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [connect, attempt]);
  return (
    <FluentProvider theme={theme} className="surface" lang={options.fr ? 'fr' : 'en'}>
      <Words.Provider value={t}>
        <Boundary>
          {failure ? (
            <div className="loading">
              <Feedback error>{failure}</Feedback>
              <Button onClick={() => retry((v) => v + 1)}>{t('Retry', 'Réessayer')}</Button>
            </div>
          ) : data ? (
            <Loaded data={data} modified={modified} {...options} />
          ) : (
            <Loading />
          )}
        </Boundary>
      </Words.Provider>
    </FluentProvider>
  );
}
const inEnglish = (en: string) => en;
const inFrench = (_en: string, fr: string) => fr;

export function renderEditor(
  mount: HTMLElement,
  connect: Connect,
  modified: (v: boolean) => void = () => {},
  initialDark = matchMedia('(prefers-color-scheme: dark)').matches
) {
  const root = createRoot(mount);
  let key = 0,
    closed = false,
    dark = initialDark,
    fr = navigator.language.toLowerCase().startsWith('fr');
  const flip = () => {
    dark = !dark;
    render();
  };
  const language = () => {
    fr = !fr;
    render();
  };
  const render = () => {
    if (closed) return;
    document.documentElement.lang = fr ? 'fr' : 'en';
    setStrings(fr ? 'fr' : 'en', fr ? frenchControls : enStrings);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    void setTheme(dark ? fabricDarkTheme : fabricLightTheme);
    root.render(
      <App
        key={key}
        connect={connect}
        modified={modified}
        dark={dark}
        fr={fr}
        flip={flip}
        language={language}
      />
    );
  };
  render();
  return {
    navigate() {
      key++;
      render();
    },
    theme(value: boolean) {
      dark = value;
      render();
    },
    close() {
      if (!closed) root.unmount();
      closed = true;
    },
  };
}
