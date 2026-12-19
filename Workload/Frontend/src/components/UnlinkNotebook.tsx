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
          ? t(
              'A schedule still references this notebook. The link is protected.',
              'Un horaire référence encore ce notebook. Le lien est protégé.'
            )
          : t(
              'An execution is pending. The link is protected.',
              'Une exécution est en attente. Le lien est protégé.'
            )}
      </p>
    );
  const unlink = () =>
    perform(t('Confirming absence', 'Vérification de l’absence'), async () => {
      const saved = await unlinkMissing(gateway, plan, inventory, book);
      if (!saved)
        throw new Error(
          t(
            'Absence not confirmed or plan changed. Reload the plan.',
            'Absence non confirmée ou plan modifié. Rechargez le plan.'
          )
        );
      setOpen(false);
      commit(saved);
      notify({
        message: t(
          'Notebook unlinked. No Fabric objects were deleted.',
          'Notebook dissocié. Aucun objet Fabric n’a été supprimé.'
        ),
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
          {t('Unlink notebook', 'Dissocier le notebook')}
        </Button>
      </DialogTrigger>
      <DialogSurface className="sheet">
        <DialogBody>
          <DialogTitle>{t('Unlink missing notebook?', 'Dissocier le notebook absent ?')}</DialogTitle>
          <DialogContent aria-busy={busy}>
            <strong>{name}</strong>
            <code>{book.id}</code>
            <p>
              {t(
                'FabricPRA will check again, then record the ID and date in this plan. Only the link will be removed. No notebook, schedule or backup will be deleted.',
                'FabricPRA vérifiera à nouveau l’absence et inscrira l’ID et la date dans ce plan. Seul le lien sera retiré. Aucun notebook, horaire ou point de reprise ne sera supprimé.'
              )}
            </p>
            {notice?.error ? <Feedback error>{notice.message}</Feedback> : null}
          </DialogContent>
          <DialogActions>
            <DialogTrigger disableButtonEnhancement>
              <Button disabled={busy}>{t('Cancel', 'Annuler')}</Button>
            </DialogTrigger>
            <Button appearance="primary" disabled={busy || dirty || loading} onClick={() => void unlink()}>
              {t('Confirm unlink', 'Confirmer la dissociation')}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
