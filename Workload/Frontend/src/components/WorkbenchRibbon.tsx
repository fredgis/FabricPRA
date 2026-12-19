import { useState, type ReactNode } from 'react';
import versions from '../../../../build/versions.json';
import { Button as FabricButton } from '@fabric-msft/fabric-react';
import { Button, Tab, TabList } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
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

export type Preferences = { dark: boolean; flip: () => void; fr: boolean; language: () => void };

export function WorkbenchRibbon({ dark, flip, fr, language }: Preferences) {
  const t = useWords();
  const {
    gateway,
    plan,
    busy,
    writable,
    dirty,
    persist,
    refresh,
    reload,
    show,
    notify,
    perform,
    refreshPermissions,
    page,
    loading,
    polling,
  } = useEditor();
  const [help, setHelp] = useState(false);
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
              'Browser access checked without writing. Spark write access remains unverified.',
              'Accès du navigateur contrôlé sans écriture. Droits d’écriture de Spark non vérifiés.'
            ),
      });
    });
  const permissions = () =>
    perform(t('Checking permissions', 'Vérification des droits'), async () => {
      const access = await refreshPermissions();
      if (access.canRead === false) return;
      notify({
        message: !access.canWrite
          ? t('Read-only access.', 'Accès en lecture seule.')
          : access.canExecute === false
            ? t('You can edit, but not execute.', 'Modification autorisée, exécution interdite.')
            : t('You can edit and execute.', 'Modification et exécution autorisées.'),
      });
    });
  return (
    <header className="ribbon">
      <div className="identity">
        <img alt="" width="24" height="24" src="/pra.png" />
        <h1 title={`FabricPRA ${versions.product} · Fabric ${versions.fabric}`}>FabricPRA</h1>
        {gateway.demo ? (
          <span className="sample">{t('Demo · sample data', 'Démo · données fictives')}</span>
        ) : (
          <span className="muted">{gateway.context.workspace.name}</span>
        )}
      </div>
      <TabList
        size="small"
        aria-label={t('Ribbon', 'Ruban')}
        selectedValue={help ? 'help' : 'home'}
        onTabSelect={(_, d) => setHelp(d.value === 'help')}
      >
        <Tab id="ribbon-home" aria-controls={!help ? 'commands' : undefined} value="home">
          {t('Home', 'Accueil')}
        </Tab>
        <Tab id="ribbon-help" aria-controls={help ? 'commands' : undefined} value="help">
          {t('Help', 'Aide')}
        </Tab>
      </TabList>
      <div
        className="actions"
        id="commands"
        role="tabpanel"
        aria-labelledby={help ? 'ribbon-help' : 'ribbon-home'}
      >
        {help ? (
          <>
            <Button
              as="a"
              appearance="subtle"
              href={`https://github.com/fredgis/FabricPRA/tree/v${versions.product.split('.').slice(0, 2).join('.')}#readme`}
              target="_blank"
              rel="noopener noreferrer"
              icon={<BookOpenRegular />}
            >
              {t('Open documentation', 'Documentation')}
            </Button>
            <small>
              {t(
                'Use arrow keys to browse tabs and Esc to go back.',
                'Flèches : changer d’onglet. Échap : revenir.'
              )}
            </small>
          </>
        ) : (
          <>
            {writable ? (
              <Command icon={<SaveRegular />} disabled={busy || !dirty} onClick={() => void persist()}>
                {t('Save', 'Enregistrer')}
              </Command>
            ) : null}
            {dirty ? (
              <Command icon={<ArrowResetRegular />} disabled={busy} onClick={() => show({ kind: 'reset' })}>
                {t('Discard', 'Ignorer')}
              </Command>
            ) : null}
            <Command
              icon={<ArrowClockwiseRegular />}
              disabled={busy || loading || polling}
              onClick={() => (dirty ? void refresh() : void reload())}
            >
              {t('Refresh', 'Actualiser')}
            </Command>
            {page === 'Configuration' ? (
              <Command
                icon={<PlugConnectedRegular />}
                disabled={busy || !plan.sources.length}
                onClick={access}
              >
                {t('Check access', 'Vérifier les accès')}
              </Command>
            ) : null}
            {gateway.refreshPermissions ? (
              <Command icon={<ShieldCheckmarkRegular />} disabled={busy} onClick={permissions}>
                {t('Recheck permissions', 'Vérifier les droits')}
              </Command>
            ) : null}
          </>
        )}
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
      </div>
    </header>
  );
}
