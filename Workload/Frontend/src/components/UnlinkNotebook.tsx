import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
} from '@fluentui/react-components';
import { LinkDismissRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { detachBlocker, unlinkMissing } from '../notebookCatalog';
import type { Deployment } from '../types';
import { Feedback } from './common';

export default function UnlinkNotebook({
  book,
  name,
  done,
}: {
  book: Deployment;
  name: string;
  done: () => void;
}) {
  const {
    gateway,
    plan,
    inventory,
    canExecute,
    dirty,
    busy,
    loading,
    refreshFailed,
    perform,
    commit,
    refresh,
    notify,
    notice,
  } = useEditor();
  const t = useWords();
  const [open, setOpen] = useState(false);
  if (
    !canExecute ||
    !gateway.confirmMissing ||
    book.restore ||
    refreshFailed ||
    inventory.notebookStates?.[book.id] !== 'missing'
  )
    return null;
  const blocker = detachBlocker(plan, inventory, book);
  if (blocker)
    return (
      <p className="muted">
        {blocker === 'schedule'
          ? t('A schedule still references this notebook. The link is protected.')
          : t('An execution is pending. The link is protected.')}
      </p>
    );
  const unlink = () =>
    perform(t('Confirming absence'), async () => {
      const saved = await unlinkMissing(gateway, plan, inventory, book);
      if (!saved) throw new Error(t('Absence not confirmed or plan changed. Reload the plan.'));
      setOpen(false);
      commit(saved);
      notify({
        message: t('Notebook unlinked. No Fabric objects were deleted.'),
      });
      done();
      await refresh();
    });
  return (
    <Dialog
      modalType="alert"
      open={open}
      onOpenChange={(_, data) => {
        if (!busy) {
          notify(undefined);
          setOpen(data.open);
        }
      }}
    >
      <DialogTrigger disableButtonEnhancement>
        <Button size="small" disabled={busy || dirty || loading} icon={<LinkDismissRegular />}>
          {t('Unlink notebook')}
        </Button>
      </DialogTrigger>
      <DialogSurface className="sheet">
        <DialogBody>
          <DialogTitle>{t('Unlink missing notebook?')}</DialogTitle>
          <DialogContent aria-busy={busy}>
            <strong>{name}</strong>
            <code>{book.id}</code>
            <p>
              {t(
                'FabricPRA will check again, then record the ID and date in this plan. Only the link will be removed. No notebook, schedule or backup will be deleted.'
              )}
            </p>
            {notice?.error ? <Feedback error>{notice.message}</Feedback> : null}
          </DialogContent>
          <DialogActions>
            <DialogTrigger disableButtonEnhancement>
              <Button disabled={busy}>{t('Cancel')}</Button>
            </DialogTrigger>
            <Button appearance="primary" disabled={busy || dirty || loading} onClick={() => void unlink()}>
              {t('Confirm unlink')}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
