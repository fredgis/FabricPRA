import { useState, type ReactNode } from 'react';
import versions from '../../../../build/versions.json';
import { Button as FabricButton } from '@fabric-msft/fabric-react';
import { Button, Tab, TabList } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowDownloadRegular,
  CloudArrowUpRegular,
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
import { normalize, validateSelection } from '../model';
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

export function WorkbenchRibbon({ dark, flip, fr, language }: Preferences) {
  const t = useWords();
  const {
    gateway,
    plan,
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
  const [ribbon, setRibbon] = useState('home');
  const execution = page === 'Executions';
  const section = ribbon === 'view' && !execution ? 'home' : ribbon;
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
    <header className={execution ? 'ribbon execution-ribbon' : 'ribbon'}>
      <div className="identity">
        {execution ? (
          <CloudArrowUpRegular aria-hidden />
        ) : (
          <img alt="" width="24" height="24" src="/pra.png" />
        )}
        <h1 title={`FabricPRA ${versions.product} · Fabric ${versions.fabric}`}>
          {execution ? 'Backup for PRA Zone Manager' : 'FabricPRA'}
        </h1>
        {gateway.demo ? (
          <span className="sample">{t('Demo · sample data')}</span>
        ) : execution ? null : (
          <span className="muted">{gateway.context.workspace.name}</span>
        )}
      </div>
      <TabList
        size="small"
        aria-label={t('Ribbon')}
        selectedValue={section}
        onTabSelect={(_, d) => setRibbon(String(d.value))}
      >
        <Tab id="ribbon-home" aria-controls={section === 'home' ? 'commands' : undefined} value="home">
          {t('Home')}
        </Tab>
        {execution ? (
          <Tab id="ribbon-view" aria-controls={section === 'view' ? 'commands' : undefined} value="view">
            View
          </Tab>
        ) : null}
        <Tab id="ribbon-help" aria-controls={section === 'help' ? 'commands' : undefined} value="help">
          {t('Help')}
        </Tab>
      </TabList>
      <div className="actions" id="commands" role="tabpanel" aria-labelledby={`ribbon-${section}`}>
        {section === 'view' ? (
          <Command disabled={false} icon={<DataTrendingRegular />} onClick={() => setTrends((v) => !v)}>
            {trends ? 'Hide trends' : 'Show trends'}
          </Command>
        ) : section === 'help' ? (
          <>
            <Button
              appearance="subtle"
              icon={<BookOpenRegular />}
              aria-haspopup="dialog"
              onClick={() => show({ kind: 'help' })}
            >
              {t('Open documentation')}
            </Button>
            <small>{t('Use arrow keys to browse tabs and Esc to go back.')}</small>
          </>
        ) : (
          <>
            {writable && (!execution || dirty) ? (
              <Command
                icon={<SaveRegular />}
                disabled={busy || !dirty || (editDirty && !canExecute)}
                onClick={() => (editDirty ? show({ kind: 'updateNotebook' }) : void persist())}
              >
                {editDirty ? 'Review changes' : t('Save')}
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
                page === 'Executions' ? void refresh(true) : dirty ? void refresh() : void reload()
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
                Export history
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
        {execution ? <strong className="execution-workspace">{gateway.context.workspace.name}</strong> : null}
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
    </header>
  );
}
