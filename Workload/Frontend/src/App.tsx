import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, FluentProvider, Tab, TabList, ProgressBar } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowResetRegular,
  BookOpenRegular,
  CalendarLtrRegular,
  ChartMultipleRegular,
  DismissRegular,
  GlobeRegular,
  NotebookRegular,
  PlugConnectedRegular,
  SaveRegular,
  SettingsRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { fabricDarkTheme, fabricLightTheme, setTheme } from '@fabric-msft/theme';
import { loadStrings } from '@fabric-msft/localization';
import { errorText, normalize, validateSelection } from './model';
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

function EditorPanel() {
  const { panel, show, plan, commands, commit, perform, submitted, busy, persist, reload } = useEditor();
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
            disabled={busy}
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

function Workbench({
  dark,
  flip,
  fr,
  language,
}: {
  dark: boolean;
  flip: () => void;
  fr: boolean;
  language: () => void;
}) {
  const t = useWords();
  const {
    gateway,
    page,
    navigate,
    plan,
    busy,
    dirty,
    writable,
    refresh,
    loading,
    show,
    notice,
    notify,
    working,
    inventory,
    panel,
    persist,
    perform,
    reload,
    polling,
  } = useEditor();
  const Content = pages[page];
  const access = () =>
    perform(t('Checking access', 'Vérification des accès'), async () => {
      const selection = { sources: plan.sources, destination: normalize(plan.destination) };
      validateSelection(selection);
      await gateway.check(selection);
      notify({
        message: gateway.demo
          ? t(
              'Demo: valid sample selection. No connection was made.',
              'Démo : sélection valide, aucune connexion effectuée.'
            )
          : t(
              'Source paths and directory permissions checked. No test write was made.',
              'Chemins et droits du répertoire vérifiés, sans écriture.'
            ),
      });
    });
  const refreshLabel = t('Refresh', 'Actualiser');
  return (
    <main className="workbench">
      <header className="ribbon">
        <div className="identity">
          <img alt="" width="26" height="26" src="/pra.png" />
          <h1>FabricPRA</h1>
          {gateway.demo ? (
            <span className="sample">{t('Demo · sample data', 'Démo · données fictives')}</span>
          ) : (
            <span className="muted">{gateway.context.workspace.name}</span>
          )}
        </div>
        <div className="actions">
          {writable ? (
            <Button
              appearance="subtle"
              icon={<SaveRegular />}
              disabled={busy || !dirty}
              onClick={() => void persist()}
            >
              {t('Save', 'Enregistrer')}
            </Button>
          ) : null}
          {dirty ? (
            <Button
              appearance="subtle"
              disabled={busy}
              icon={<ArrowResetRegular />}
              onClick={() => show({ kind: 'reset' })}
            >
              {t('Discard', 'Ignorer')}
            </Button>
          ) : null}
          <Button
            appearance="subtle"
            disabled={busy || loading || polling}
            icon={<ArrowClockwiseRegular />}
            onClick={() => (dirty ? void refresh() : void reload())}
          >
            {refreshLabel}
          </Button>
          {page === 'Configuration' ? (
            <Button
              appearance="subtle"
              disabled={busy || !plan.sources.length}
              icon={<PlugConnectedRegular />}
              onClick={() => void access()}
            >
              {t('Check access', 'Vérifier les accès')}
            </Button>
          ) : null}
        </div>
        <div className="preferences">
          <Button
            appearance="subtle"
            title={t('Switch to French', 'Passer en anglais')}
            aria-label={t('Switch to French', 'Passer en anglais')}
            icon={<GlobeRegular />}
            onClick={language}
          >
            {fr ? 'FR' : 'EN'}
          </Button>
          <Button
            appearance="subtle"
            title={t('Switch theme', 'Changer de thème')}
            aria-label={t('Switch theme', 'Changer de thème')}
            icon={dark ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
            onClick={flip}
          />
          <Button
            as="a"
            appearance="subtle"
            aria-label={t('Open documentation', 'Documentation')}
            title={t('Open documentation', 'Documentation')}
            href="https://github.com/fredgis/FabricPRA/tree/v0.3#readme"
            target="_blank"
            rel="noopener noreferrer"
            icon={<BookOpenRegular />}
          />
        </div>
      </header>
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
      <Suspense fallback={<Loading />}>
        <EditorPanel />
      </Suspense>
    </main>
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
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="loading">
        Unable to display this plan. <button onClick={() => location.reload()}>Reload FabricPRA</button>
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
  hostDark,
}: {
  connect: Connect;
  modified: (v: boolean) => void;
  hostDark: boolean;
}) {
  const [data, setData] = useState<Opened>();
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  const [override, setOverride] = useState<boolean>();
  const [fr, setFr] = useState(navigator.language.toLowerCase().startsWith('fr'));
  const dark = override ?? hostDark;
  const theme = dark ? fabricDarkTheme : fabricLightTheme;
  const t = fr ? inFrench : inEnglish;
  useEffect(() => {
    void setTheme(theme);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [theme, dark]);
  useEffect(() => {
    document.documentElement.lang = fr ? 'fr' : 'en';
    void loadStrings(fr ? 'fr' : 'en');
  }, [fr]);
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
    <FluentProvider theme={theme} className="surface" lang={fr ? 'fr' : 'en'}>
      <Words.Provider value={t}>
        <Boundary>
          {failure ? (
            <div className="loading">
              <Feedback error>{failure}</Feedback>
              <Button onClick={() => retry((v) => v + 1)}>{t('Retry', 'Réessayer')}</Button>
            </div>
          ) : data ? (
            <Loaded
              data={data}
              modified={modified}
              fr={fr}
              language={() => setFr(!fr)}
              dark={dark}
              flip={() => setOverride(!dark)}
            />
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
  modified: (v: boolean) => void = () => {}
) {
  const root = createRoot(mount);
  let key = 0,
    closed = false,
    dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const render = () => {
    if (!closed) root.render(<App key={key} connect={connect} modified={modified} hostDark={dark} />);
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
