import { useEffect, useRef, useState } from 'react';
import { Button, Field, Select } from '@fluentui/react-components';
import {
  ArrowDownloadRegular,
  ArrowUploadRegular,
  BuildingRegular,
  ChevronDownRegular,
} from '@fluentui/react-icons';
import { bindTemplate, exportTemplate, parseTemplate } from '../portable';
import { useEditor, useWords } from '../context/WorkloadContext';
import { saveFile, Modal } from './common';
import type { Item } from '../types';
import { errorText } from '../model';

function WorkspaceChoice({ dismiss }: { dismiss: () => void }) {
  const { gateway } = useEditor();
  const t = useWords();
  const current = gateway.context.workspace;
  const [choices, setChoices] = useState<Item[]>();
  const [failure, fail] = useState('');
  const [selected, select] = useState(current.id);
  useEffect(() => {
    let active = true;
    gateway
      .workspaces()
      .then((items) => {
        if (active) setChoices(items);
      })
      .catch((e) => {
        if (active) fail(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [gateway]);
  const other = choices?.find((item) => item.id === selected);
  return (
    <Modal
      title={t('Execution workspace', 'Espace d’exécution')}
      onDismiss={dismiss}
      footer={
        <>
          <Button onClick={dismiss}>{t('Keep current workspace', 'Conserver cet espace')}</Button>
          {other && !gateway.demo ? (
            <Button
              as="a"
              appearance="primary"
              target="_blank"
              rel="noopener noreferrer"
              href={`https://app.fabric.microsoft.com/groups/${other.id}/list`}
            >
              {t('Open workspace', 'Ouvrir l’espace')}
            </Button>
          ) : null}
        </>
      }
    >
      <Field label={t('Workspace', 'Espace de travail')}>
        <Select disabled={!choices} value={selected} onChange={(_, data) => select(data.value)}>
          {[current, ...(choices ?? [])].map((ws) => (
            <option key={ws.id} value={ws.id}>
              {ws.name}
            </option>
          ))}
        </Select>
      </Field>
      {failure ? <p role="alert">{failure}</p> : null}
      <p role="status">
        {other
          ? t(
              `Create a separate plan in ${other.name}, then import your selection and rebind the lakehouses. Nothing will move from ${current.name}.`,
              `Créez un plan distinct dans ${other.name}, puis importez la sélection et réassociez les lakehouses. Rien ne sera déplacé depuis ${current.name}.`
            )
          : t(
              'The plan and all its backup sources must belong to this workspace. Restore tests use a different one.',
              'Le plan et ses sources doivent appartenir à cet espace. Les tests de reprise utilisent un autre espace.'
            )}
      </p>
    </Modal>
  );
}

export function PortablePlan() {
  const { plan, gateway, update, writable, busy, notify, dirty, activity } = useEditor();
  const t = useWords();
  const file = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const [choosing, choose] = useState(false);
  const [template, setTemplate] = useState<ReturnType<typeof parseTemplate>>();
  const [lakes, setLakes] = useState<Item[]>([]);
  const [binding, setBinding] = useState<Record<string, Item>>({});
  const [failure, setFailure] = useState('');
  const [loading, setLoading] = useState(false);
  async function read(input: File) {
    setLoading(true);
    setFailure('');
    setBinding({});
    try {
      if (input.size > 512000) throw new Error(t('The template is too large.', 'Fichier trop volumineux.'));
      const selected = parseTemplate(await input.text());
      const choices = await gateway.lakes(plan.workspaceId);
      if (!choices.length)
        throw new Error(t('This workspace needs a lakehouse.', 'Aucun lakehouse dans cet espace.'));
      setLakes(choices);
      setTemplate(selected);
    } catch (e) {
      notify({ message: errorText(e), error: true });
    } finally {
      setLoading(false);
    }
  }
  function download() {
    try {
      saveFile('FabricPRA-plan.json', exportTemplate(plan));
    } catch (e) {
      notify({ message: errorText(e), error: true });
    }
  }
  return (
    <div className="portable-plan">
      <Button
        size="small"
        appearance="subtle"
        aria-label={t('Execution workspace', 'Espace d’exécution')}
        aria-haspopup="dialog"
        disabled={busy || loading}
        icon={<BuildingRegular />}
        onClick={() => choose(true)}
      >
        {t('Run in', 'Exécuter dans')} <strong>{gateway.context.workspace.name}</strong>
        <ChevronDownRegular aria-hidden />
      </Button>
      {choosing ? <WorkspaceChoice dismiss={() => choose(false)} /> : null}
      <div className="actions">
        <Button
          size="small"
          appearance="subtle"
          icon={<ArrowDownloadRegular />}
          disabled={busy || !plan.sources.length}
          onClick={download}
        >
          {t('Export plan', 'Exporter le plan')}
        </Button>
        {writable ? (
          <>
            <Button
              ref={importButton}
              size="small"
              appearance="subtle"
              disabled={busy || dirty || loading}
              title={
                dirty
                  ? t('Save or discard your changes first.', 'Enregistrez ou ignorez vos modifications.')
                  : undefined
              }
              icon={<ArrowUploadRegular />}
              onClick={() => file.current?.click()}
            >
              {loading ? t('Reading…', 'Lecture…') : t('Import plan', 'Importer un plan')}
            </Button>
            <input
              type="file"
              ref={file}
              accept=".json,application/json"
              hidden
              aria-label={t('Choose a template', 'Choisir un modèle')}
              onChange={(e) => {
                const selected = e.target.files?.[0];
                e.target.value = '';
                if (selected) void read(selected);
              }}
            />
          </>
        ) : null}
      </div>
      {template ? (
        <Modal
          returnFocus={importButton}
          onDismiss={() => setTemplate(undefined)}
          title={t('Rebind sources', 'Réassocier les sources')}
          footer={
            <>
              <Button onClick={() => setTemplate(undefined)}>{t('Cancel', 'Annuler')}</Button>
              <Button
                appearance="primary"
                disabled={
                  !writable || busy || dirty || template.lakes.some((_, i) => !binding[String(i + 1)])
                }
                onClick={() => {
                  try {
                    update(bindTemplate(plan, template, binding));
                    setTemplate(undefined);
                    notify({
                      message: t(
                        'Review the destination and check access before saving.',
                        'Vérifiez la cible et les accès avant d’enregistrer.'
                      ),
                    });
                  } catch (e) {
                    setFailure(errorText(e));
                  }
                }}
              >
                {t('Apply to draft', 'Appliquer au brouillon')}
              </Button>
            </>
          }
        >
          <p>
            {t('Choose the matching lakehouses in', 'Choisissez les lakehouses correspondants dans')}{' '}
            <b>{gateway.context.workspace.name}</b>.{' '}
            {t(
              'No notebook, schedule or execution will be imported. Existing links are preserved.',
              'Aucun notebook, horaire ou historique ne sera importé. Les liens existants sont conservés.'
            )}
          </p>
          {template.lakes.map((name, i) => (
            <Field key={i} label={`${i + 1}. ${name}`} required>
              <Select
                value={binding[String(i + 1)]?.id ?? ''}
                onChange={(_, d) => {
                  const lake = lakes.find((l) => l.id === d.value);
                  if (lake) setBinding((prev) => ({ ...prev, [String(i + 1)]: lake }));
                }}
              >
                <option value="" disabled>
                  {t('Select a lakehouse', 'Choisir un lakehouse')}
                </option>
                {lakes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.id.slice(0, 8)})
                  </option>
                ))}
              </Select>
            </Field>
          ))}
          <p>
            {t('Destination', 'Destination')} : {template.destination.account}/
            {template.destination.container}/{template.destination.prefix}
          </p>
          {failure ? (
            <p role="alert" className="problem">
              {failure}
            </p>
          ) : null}
        </Modal>
      ) : null}
      {activity.length ? (
        <details className="operation-log">
          <summary>
            {t('Session activity', 'Journal de la session')} ({activity.length})
          </summary>
          {activity.map((e) => (
            <div key={e.reference}>
              <time dateTime={e.at}>{e.at.slice(11, 19)} UTC</time> · {e.action} ({e.result})
              <small>
                {e.actor} / {e.reference}
              </small>
            </div>
          ))}
        </details>
      ) : null}
    </div>
  );
}
