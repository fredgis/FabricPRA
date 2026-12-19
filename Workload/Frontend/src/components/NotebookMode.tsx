import { Button, Field, Select } from '@fluentui/react-components';
import { AddRegular, EditRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { definitionKey, keyOf, normalize, pendingFor } from '../model';
import { canSchedule, canReadBook } from '../schedules';
import type { Destination, Source } from '../types';
import { BookName, Modal } from './common';

export function NotebookMode() {
  const t = useWords();
  const { plan, inventory, editing, editNotebook, dirty, busy, canExecute, refreshFailed } = useEditor();
  const books = plan.notebooks.filter(canSchedule);
  const first = books.find((b) => canReadBook(inventory, b.id));
  return (
    <section className="notebook-mode" aria-label={t('Notebook mode')}>
      <div role="group" aria-label={t('Configuration mode')}>
        <Button
          icon={<AddRegular />}
          appearance={editing ? 'subtle' : 'secondary'}
          aria-pressed={!editing}
          disabled={busy || dirty}
          onClick={() => editNotebook()}
        >
          {t('New notebook')}
        </Button>
        <Button
          icon={<EditRegular />}
          appearance={editing ? 'secondary' : 'subtle'}
          aria-pressed={!!editing}
          disabled={busy || dirty || !canExecute || !first || refreshFailed}
          onClick={() => editNotebook(editing ?? first)}
        >
          {t('Edit existing')}
        </Button>
      </div>
      {editing ? (
        <Field
          label={t('Backup notebook')}
          hint={
            dirty
              ? t('Update or discard your edits before switching notebooks.')
              : t('The Fabric ID and existing schedules will stay the same.')
          }
        >
          <Select
            value={editing.id}
            disabled={dirty || busy}
            onChange={(_, data) => editNotebook(books.find((book) => book.id === data.value))}
          >
            {books.map((book) => (
              <option key={book.id} value={book.id} disabled={!canReadBook(inventory, book.id)}>
                {inventory.available.find((b) => b.id === book.id)?.name ?? book.name} · {book.id.slice(0, 8)}
              </option>
            ))}
          </Select>
        </Field>
      ) : !first ? (
        <small>
          {books.length
            ? t('Refresh the notebook list and check access before editing.')
            : t('Deploy a backup notebook to make it available for editing.')}
        </small>
      ) : null}
    </section>
  );
}

const path = (d: Destination) => [d.account, d.container, d.prefix].filter(Boolean).join('/');
const changed = (a: Source[], b: Source[]) =>
  a.filter((item) => !b.some((other) => keyOf(other) === keyOf(item) && other.kind === item.kind));

export function UpdateReview() {
  const t = useWords();
  const {
    editing: book,
    previewPlan,
    basePlan,
    inventory,
    show,
    confirmUpdate,
    editDirty,
    upgradeAvailable,
    busy,
    canExecute,
    refreshFailed,
  } = useEditor();
  if (!book) return null;
  const added = changed(previewPlan.sources, book.sources),
    removed = changed(book.sources, previewPlan.sources);
  const rules = basePlan.rules.filter((r) => r.notebookId === book.id);
  const blocked =
    busy ||
    !canExecute ||
    (!editDirty && !upgradeAvailable) ||
    !!pendingFor(basePlan, book.id) ||
    !canReadBook(inventory, book.id) ||
    refreshFailed;
  const destination = normalize(previewPlan.destination);
  const follows =
    definitionKey(basePlan) ===
    definitionKey({ ...basePlan, sources: book.sources, destination: book.destination });
  return (
    <Modal
      title={t('Update existing notebook?')}
      footer={
        <>
          <Button disabled={busy} onClick={() => show()}>
            {t('Cancel')}
          </Button>
          <Button disabled={blocked} appearance="primary" onClick={() => void confirmUpdate()}>
            {t('Confirm update')}
          </Button>
        </>
      }
    >
      <BookName book={book} />
      <code>{book.id}</code>
      <p>
        {t(
          'This updates the generated code in place. It does not run a job, delete source data or change earlier backups.'
        )}
      </p>
      {(
        [
          ['Add', added],
          ['Remove from future backups', removed],
        ] as const
      ).map(([name, items]) =>
        items.length ? (
          <section key={name}>
            <h3>
              {t(name)} ({items.length})
            </h3>
            <ul className="edit-sources">
              {items.map((s) => (
                <li key={keyOf(s)}>
                  {s.lake.name}/{s.path}
                </li>
              ))}
            </ul>
          </section>
        ) : null
      )}
      <div>
        <h3>{t('Destination')}</h3>
        {path(book.destination) !== path(destination) ? (
          <>
            <s>{path(book.destination)}</s> →{' '}
          </>
        ) : null}
        {path(destination)}
      </div>
      <div>
        <h3>{t('Schedules kept')}</h3>
        {rules.map((r) => r.name).join(', ') || t('No linked schedule in this plan.')}
        <p>{t('Future runs on this notebook use the updated selection.')}</p>
      </div>
      {upgradeAvailable ? (
        <p>
          {t(
            'Future runs will verify the full journal and write RECOVERY.txt, recovery.json and a clean copy of the transfer code. Existing points will not move.'
          )}
        </p>
      ) : null}
      <p>
        {follows
          ? t('The saved selection will follow this update.')
          : t('The saved selection will not change.')}
      </p>
    </Modal>
  );
}
