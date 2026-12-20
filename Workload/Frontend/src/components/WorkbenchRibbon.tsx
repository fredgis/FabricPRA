import { useState, type ReactNode } from 'react';
import versions from '../../../../build/versions.json';
import { Button as FabricButton, ProgressBar } from '@fabric-msft/fabric-react';
import { Button, Tab, TabList } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowDownloadRegular,
  CloudArrowUpRegular,
  CheckmarkCircleRegular,
  ClockRegular,
  DismissRegular,
  ErrorCircleRegular,
  HistoryRegular,
  InfoRegular,
  DataTrendingRegular,
  ArrowResetRegular,
  BookOpenRegular,
  GlobeRegular,
  PlugConnectedRegular,
  SaveRegular,
  ShieldCheckmarkRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { normalize, pendingRequests, validateSelection } from '../model';
import { historyCsv } from './executionHistory';
import { saveFile } from './common';

function Command({
  icon,
  children,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  children: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <FabricButton
      role="button"
      appearance="subtle"
      disabled={disabled}
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      <span aria-hidden slot="start">
        {icon}
      </span>
      {children}
    </FabricButton>
  );
}

export type Preferences = { dark: boolean; flip: () => void; fr: boolean; language?: () => void };

function Activity() {
  const {
    working,
    panel,
    deploymentResult,
    dismissDeployment,
    show,
    busy,
    dirty,
    loading,
    canExecute,
    basePlan,
  } = useEditor();
  const t = useWords();
  if (working && !panel)
    return (
      <div className="work-progress" role="status" aria-live="polite" aria-atomic="true">
        <CloudArrowUpRegular aria-hidden />
        <strong>{working}...</strong>
        <ProgressBar aria-label={working} />
      </div>
    );
  if (!deploymentResult) return null;
  const book =
    'book' in deploymentResult
      ? basePlan.notebooks.find((b) => b.id === deploymentResult.book.id)
      : undefined;
  if (!book && !('error' in deploymentResult)) return null;
  return (
    <div className={`work-result ${book ? '' : 'work-error'}`}>
      {'error' in deploymentResult ? (
        <span role="alert">
          <ErrorCircleRegular aria-hidden />
          {t('Deployment not confirmed')}: {deploymentResult.error}
        </span>
      ) : (
        <span role="status">
          <CheckmarkCircleRegular aria-hidden />
          {t('Notebook deployed')} · {book?.name}
        </span>
      )}
      {book && canExecute ? (
        <Button
          size="small"
          disabled={busy || dirty || loading}
          onClick={() => {
            show({ kind: 'deployed', book });
            dismissDeployment();
          }}
        >
          {t('Set schedule')}
        </Button>
      ) : null}
      <Button
        appearance="subtle"
        size="small"
        icon={<DismissRegular />}
        aria-label={t('Dismiss deployment status')}
        onClick={dismissDeployment}
      />
    </div>
  );
}

export function WorkbenchRibbon({ dark, flip, fr, language }: Preferences) {
  const t = useWords();
  const {
    gateway,
    plan,
    basePlan,
    previewPlan,
    busy,
    writable,
    dirty,
    editDirty,
    canExecute,
    persist,
    refresh,
    reload,
    show,
    notify,
    perform,
    refreshPermissions,
    page,
    history,
    inventory,
    observedAt,
    refreshFailed,
    trends,
    setTrends,
    loading,
  } = useEditor();
  const [section, setRibbon] = useState('home');
  const execution = page === 'Executions';
  const count = pendingRequests(basePlan).length;
  const requestLabel = `${t('Pending requests')}: ${count}`;
  const access = () =>
    perform(t('Checking access'), async () => {
      const selection = { sources: plan.sources, destination: normalize(plan.destination) };
      validateSelection(selection);
      await gateway.check(selection);
      notify({
        message: gateway.demo
          ? t('Demo: valid sample selection. No connection was made.')
          : t('Browser access checked without writing. Spark write access remains unverified.'),
      });
    });
  const permissions = () =>
    perform(t('Checking permissions'), async () => {
      const access = await refreshPermissions();
      if (access.canRead === false) return;
      notify({
        message: !access.canWrite
          ? t('Read-only access.')
          : access.canExecute === false
            ? t('You can edit, but not execute.')
            : t('You can edit and execute.'),
      });
    });
  return (
    <header className="ribbon">
      <div className="ribbon-tabs">
        <TabList
          size="small"
          aria-label={t('Ribbon')}
          selectedValue={section}
          onTabSelect={(_, d) => setRibbon(String(d.value))}
        >
          <Tab id="ribbon-home" aria-controls={section === 'home' ? 'commands' : undefined} value="home">
            {t('Home')}
          </Tab>
          <Tab id="ribbon-view" aria-controls={section === 'view' ? 'commands' : undefined} value="view">
            {t('View')}
          </Tab>
          <Tab id="ribbon-help" aria-controls={section === 'help' ? 'commands' : undefined} value="help">
            {t('Help')}
          </Tab>
        </TabList>
        <Button
          appearance="subtle"
          className="ribbon-tool"
          icon={<InfoRegular aria-hidden />}
          aria-label={t('About')}
          title={t('About')}
          aria-haspopup="dialog"
          disabled={busy}
          onClick={() => show({ kind: 'about' })}
        >
          <span className="about-label">{t('About')}</span>
        </Button>
        <span className="ribbon-requests" aria-live="polite" aria-atomic="true">
          {count ? (
            <Button
              appearance="subtle"
              className="ribbon-tool"
              icon={<ClockRegular aria-hidden />}
              aria-label={requestLabel}
              title={requestLabel}
              aria-haspopup="dialog"
              disabled={busy}
              onClick={() => show({ kind: 'requests' })}
            >
              <span className="requests-label">{t('Pending requests')}: </span>
              <strong>{count}</strong>
            </Button>
          ) : null}
        </span>
        <Activity />
        {gateway.demo ? <span className="sample">{t('Demo · sample data')}</span> : null}
      </div>
      <div className="command-band">
        <div className="identity">
          <CloudArrowUpRegular aria-hidden />
          <h1 title={`FabricPRA ${versions.product} · Fabric ${versions.fabric}`}>
            Backup for PRA Zone Manager
          </h1>
        </div>
        <div className="actions" id="commands" role="tabpanel" aria-labelledby={`ribbon-${section}`}>
          {section === 'view' ? (
            <>
              {execution ? (
                <Command disabled={false} icon={<DataTrendingRegular />} onClick={() => setTrends((v) => !v)}>
                  {trends ? t('Hide trends') : t('Show trends')}
                </Command>
              ) : null}
              <Command icon={<HistoryRegular />} disabled={busy} onClick={() => show({ kind: 'activity' })}>
                {t('Session activity')}
              </Command>
            </>
          ) : section === 'help' ? (
            <>
              <Button
                appearance="subtle"
                icon={<BookOpenRegular />}
                aria-haspopup="dialog"
                disabled={busy}
                onClick={() => show({ kind: 'help' })}
              >
                {t('Open documentation')}
              </Button>
              <small>{t('Use arrow keys to browse tabs and Esc to go back.')}</small>
            </>
          ) : (
            <>
              {writable && (page === 'Configuration' || dirty) ? (
                <Command
                  icon={<SaveRegular />}
                  disabled={
                    busy ||
                    !dirty ||
                    (!previewPlan.sources.length && !!basePlan.sources.length) ||
                    (editDirty && !canExecute)
                  }
                  onClick={() => (editDirty ? show({ kind: 'updateNotebook' }) : void persist())}
                >
                  {editDirty ? t('Review changes') : t('Save')}
                </Command>
              ) : null}
              {dirty ? (
                <Command icon={<ArrowResetRegular />} disabled={busy} onClick={() => show({ kind: 'reset' })}>
                  {t('Discard')}
                </Command>
              ) : null}
              <Command
                icon={<ArrowClockwiseRegular />}
                disabled={busy || loading}
                onClick={() =>
                  execution || page === 'Insights'
                    ? void refresh(true)
                    : dirty
                      ? void refresh()
                      : void reload()
                }
              >
                {t('Refresh')}
              </Command>
              {execution ? (
                <Command
                  icon={<ArrowDownloadRegular />}
                  disabled={!observedAt || busy || loading || refreshFailed || !!inventory.problems.length}
                  onClick={() =>
                    saveFile(
                      'FabricPRA-history.csv',
                      historyCsv(inventory, history, observedAt!, gateway.context.workspace),
                      'text/csv;charset=utf-8'
                    )
                  }
                >
                  {t('Export history')}
                </Command>
              ) : null}
              {page === 'Configuration' ? (
                <Command
                  icon={<PlugConnectedRegular />}
                  disabled={busy || !plan.sources.length}
                  onClick={access}
                >
                  {t('Check access')}
                </Command>
              ) : null}
              {gateway.refreshPermissions ? (
                <Command icon={<ShieldCheckmarkRegular />} disabled={busy} onClick={permissions}>
                  {t('Recheck permissions')}
                </Command>
              ) : null}
            </>
          )}
        </div>
        <div className="preferences">
          <strong className="ribbon-workspace" title={gateway.context.workspace.name}>
            {gateway.context.workspace.name}
          </strong>
          {language ? (
            <Button
              appearance="subtle"
              title={fr ? t('Switch to English') : t('Switch to French')}
              aria-label={fr ? t('Switch to English') : t('Switch to French')}
              icon={<GlobeRegular />}
              onClick={language}
            >
              {fr ? 'FR' : 'EN'}
            </Button>
          ) : null}
          <Button
            appearance="subtle"
            title={t('Switch theme')}
            aria-label={t('Switch theme')}
            icon={dark ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
            onClick={flip}
          />
        </div>
      </div>
    </header>
  );
}
