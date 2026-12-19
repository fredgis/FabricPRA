import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, FluentProvider, Tab, TabList } from '@fluentui/react-components';
import { ProgressBar } from '@fabric-msft/fabric-react';
import {
  CalendarLtrRegular,
  PlayRegular,
  DismissRegular,
  NotebookRegular,
  SettingsRegular,
} from '@fluentui/react-icons';
import { fabricDarkTheme, fabricLightTheme, setTheme } from '@fabric-msft/theme';
import { setStrings } from '@fabric-msft/localization';
import { strings as enStrings } from '@fabric-msft/localization/locales/en';
import { strings as frStrings } from '@fabric-msft/localization/locales/fr';
import { errorText, pendingFields, pendingFor, pendingRequests, utc } from './model';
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
import { UpdateReview } from './components/NotebookMode';
import { WorkbenchRibbon, type Preferences } from './components/WorkbenchRibbon';
import { PlanMonitor } from './components/PlanMonitor';
import './style.css';

const Executions = lazy(() => import('./components/Executions'));
const Schedules = lazy(() => import('./components/Schedules'));
const Notebooks = lazy(() => import('./components/Notebooks'));
const ScheduleEditor = lazy(() => import('./components/ScheduleEditor'));
const Recovery = lazy(() => import('./components/Recovery'));
const Documentation = lazy(() => import('./components/Documentation'));
type LanguagePack = { messages: Record<string, string>; controls?: Record<string, string> };
const localPack = import.meta.glob<LanguagePack>('./locales/fr.local.json', {
  import: 'default',
  eager: true,
})['./locales/fr.local.json'];
const inEnglish = (key: string) => key;
const inFrench = (key: string) => localPack?.messages[key] ?? key;
const frenchControls = { ...frStrings, ...localPack?.controls };
const pages = { Configuration, Executions, Schedules, Notebooks };
const icons = {
  Configuration: SettingsRegular,
  Executions: PlayRegular,
  Schedules: CalendarLtrRegular,
  Notebooks: NotebookRegular,
};

function EditorPanel() {
  const {
    panel,
    activity,
    show,
    plan,
    basePlan,
    commands,
    commit,
    perform,
    submitted,
    busy,
    persist,
    reload,
    canExecute,
  } = useEditor();
  const t = useWords();
  if (!panel) return null;
  if (panel.kind === 'activity')
    return (
      <Modal
        drawer
        title={t('Session activity')}
        footer={<Button onClick={() => show()}>{t('Close')}</Button>}
      >
        {activity.length ? (
          <ol className="session-log">
            {activity.map((e) => (
              <li key={e.reference}>
                <strong>{e.action}</strong>
                <div>
                  <time dateTime={e.at}>{utc(e.at)} UTC</time> ·{' '}
                  {e.result === 'ok' ? t('Completed') : t('Failed')}
                </div>
                <small>
                  {e.actor} / {e.reference}
                </small>
              </li>
            ))}
          </ol>
        ) : (
          <p>
            {t(
              'No actions yet. Saves, deployments and job requests will appear here until you close the editor.'
            )}
          </p>
        )}
      </Modal>
    );
  if (panel.kind === 'help') return <Documentation />;
  if (panel.kind === 'updateNotebook') return <UpdateReview />;
  if (panel.kind === 'edit' || panel.kind === 'deployed' || panel.kind === 'delete')
    return <ScheduleEditor key={panel.kind} />;
  if (
    panel.kind === 'objectives' ||
    panel.kind === 'alerts' ||
    panel.kind === 'detail' ||
    panel.kind === 'restore'
  )
    return <Recovery key={panel.kind} />;
  const execute = panel.kind === 'execute';
  const reset = panel.kind === 'reset';
  const request = panel.kind === 'release' ? panel.request : undefined;
  const current = request && pendingFor(plan, request.notebookId);
  const canClear =
    current &&
    request &&
    current.instanceId === request.instanceId &&
    current.requested === request.requested;
  const title = execute
    ? t('Run backup now?')
    : reset
      ? t('Discard unsaved changes?')
      : t('Clear this request?');
  const label = execute ? t('Run backup') : reset ? t('Discard changes') : t('Clear request');
  return (
    <Modal
      title={title}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Cancel')}
          </Button>
          <Button
            appearance="primary"
            disabled={busy || (execute && !canExecute) || (!!request && !canClear)}
            onClick={() => {
              if (panel.kind === 'execute')
                void perform(t('Requesting an instance'), async () =>
                  submitted(await commands.execute(panel.book ? basePlan : plan, commit, panel.book))
                );
              else if (reset) void reload();
              else if (canClear)
                void persist(pendingFields(pendingRequests(basePlan).filter((r) => r !== current)));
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
            <p>{t('FabricPRA will deploy the current plan if needed, then request one run.')}</p>
          )}
          <p>
            {(panel.book ?? plan).sources.length} {t('sources to copy to')}{' '}
            <b>
              {(panel.book ?? plan).destination.account}/{(panel.book ?? plan).destination.container}
            </b>
          </p>
          <p>{t('This uses Spark capacity. Check the result in Executions.')}</p>
        </>
      ) : reset ? (
        t('Reload the last saved plan. No notebook, schedule or backup will be deleted.')
      ) : (
        <>
          <p>
            <strong>{plan.notebooks.find((b) => b.id === request?.notebookId)?.name}</strong> ·{' '}
            {request?.instanceId ?? request?.requested}
          </p>
          {t(
            'Check the job in Fabric first. Clearing the request allows a new run. It does not cancel any running job.'
          )}
        </>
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
    inventory,
    panel,
    polling,
    refreshPermissions,
    perform,
  } = editor;
  const Content = pages[page];
  const requests = pendingRequests(plan);
  if (!readable) {
    return (
      <div className="loading">
        <Feedback error>{t('Read access is required. Your draft has not been discarded.')}</Feedback>
        <Button
          disabled={busy}
          onClick={() =>
            void perform(t('Checking permissions'), async () => {
              await refreshPermissions();
            })
          }
        >
          {t('Retry')}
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
                {t(key)}
              </Tab>
            );
          })}
        </TabList>
        {dirty ? <span className="context-hint">{t('Unsaved changes')}</span> : null}
      </div>
      {!gateway.context.canWrite ? (
        <Feedback>{t('Read-only. You can inspect this plan, its history and its schedules.')}</Feedback>
      ) : null}
      {dirty && page !== 'Configuration' ? (
        <Feedback>{t('Save or discard your configuration changes before editing other settings.')}</Feedback>
      ) : null}
      {requests.length ? (
        <div className="pending" role="status">
          {requests.map((request) => {
            const book = plan.notebooks.find((b) => b.id === request.notebookId)!;
            const tracking = polling && !!request.instanceId;
            return (
              <div className="request-row" key={request.notebookId}>
                <span>
                  {t('Run requested')} · <BookName book={book} />
                </span>
                <span>
                  <code>{request.instanceId ?? t('ID not received')}</code> · {utc(request.requested)} UTC{' '}
                  {tracking ? t('(monitoring)') : ''}
                </span>
                {writable && !tracking ? (
                  <Button
                    size="small"
                    disabled={busy || loading || dirty}
                    aria-label={`${t('Review request')} ${book.name}`}
                    onClick={() => show({ kind: 'release', request })}
                  >
                    {t('Review request')}
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {inventory.problems.length ? (
        <details className="issues">
          <summary>
            {t('Incomplete inventory')} ({inventory.problems.length})
          </summary>
          {inventory.problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </details>
      ) : null}
      {notice && !panel ? (
        <div className="notification">
          <Feedback error={notice.error}>{notice.message}</Feedback>
          <Button
            size="small"
            appearance="subtle"
            icon={<DismissRegular />}
            aria-label={t('Dismiss')}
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
                <Modal drawer title={t('Loading')} footer={null}>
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
      {t('Opening FabricPRA...')}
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
        {this.context('Unable to display this plan.')}{' '}
        <Button onClick={() => location.reload()}>{this.context('Reload FabricPRA')}</Button>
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
              <Button onClick={() => retry((v) => v + 1)}>{t('Retry')}</Button>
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
    fr = false;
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
        language={localPack ? language : undefined}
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
