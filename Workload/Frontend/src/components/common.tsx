import type { ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  MessageBar,
  MessageBarBody,
} from '@fluentui/react-components';
import {
  CheckmarkCircleRegular,
  ClockRegular,
  DismissCircleRegular,
  DismissRegular,
  ErrorCircleRegular,
  InfoRegular,
  NotebookColor,
  PlayCircleRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import type { Deployment, Run, Status } from '../types';
import { duration } from '../model';

export function Feedback({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <MessageBar intent={error ? 'error' : 'info'} layout="multiline" role={error ? 'alert' : 'status'}>
      <MessageBarBody>{children}</MessageBarBody>
    </MessageBar>
  );
}

export function Modal({
  title,
  children,
  footer,
  drawer = false,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  drawer?: boolean;
}) {
  const { show, busy, working, notice } = useEditor();
  const t = useWords();
  return (
    <Dialog
      open
      onOpenChange={(_, d) => {
        if (!d.open && !busy) show();
      }}
    >
      <DialogSurface className={drawer ? 'sheet side-sheet' : 'sheet'}>
        <DialogBody>
          <DialogTitle
            action={
              <Button
                disabled={busy}
                appearance="subtle"
                aria-label={t('Close', 'Fermer')}
                icon={<DismissRegular />}
                onClick={() => show()}
              />
            }
          >
            {title}
          </DialogTitle>
          <DialogContent aria-busy={busy}>
            {children}
            {busy ? (
              <p role="status">{working}...</p>
            ) : notice?.error ? (
              <Feedback error>{notice.message}</Feedback>
            ) : null}
          </DialogContent>
          <DialogActions>{footer}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

export const states: Record<Status, [string, string]> = {
  verified: ['Verified', 'Vérifiée'],
  partial: ['Partial', 'Partielle'],
  failed: ['Failed', 'Échec'],
  running: ['Running', 'En cours'],
  queued: ['Queued', 'En attente'],
  cancelled: ['Cancelled', 'Annulée'],
  unverified: ['Unverified', 'Non vérifiée'],
};
const icons = {
  verified: CheckmarkCircleRegular,
  partial: WarningRegular,
  failed: ErrorCircleRegular,
  running: PlayCircleRegular,
  queued: ClockRegular,
  cancelled: DismissCircleRegular,
  unverified: InfoRegular,
};
export function State({ status }: { status: Status }) {
  const Icon = icons[status],
    t = useWords();
  return (
    <span className={`state ${status}`}>
      <Icon />
      {t(...states[status])}
    </span>
  );
}
export function Clock({ run }: { run: Run }) {
  const ms = duration(run);
  if (ms == null) return <span>...</span>;
  const seconds = Math.floor(ms / 1000);
  return (
    <span className="digits">
      {Math.floor(seconds / 60)}m {String(seconds % 60).padStart(2, '0')}s
    </span>
  );
}
export function bytes(n?: number) {
  if (n === undefined) return 'N/A';
  const i = Math.min(4, Math.floor(Math.log2(Math.max(1, n)) / 10));
  return `${Number((n / 1024 ** i).toFixed(1))} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]}`;
}
export function BookName({ book }: { book: Deployment }) {
  const { inventory } = useEditor();
  const name = inventory.available.find((b) => b.id === book.id)?.name ?? book.name;
  return (
    <span className="book-name" title={name}>
      <NotebookColor />
      <span>{name}</span>
    </span>
  );
}
export function BookLink({ book, children }: { book: Deployment; children: ReactNode }) {
  return (
    <a
      className="inline-link"
      href={`https://app.fabric.microsoft.com/groups/${book.workspaceId}/synapsenotebooks/${book.id}`}
      rel="noopener noreferrer"
      target="_blank"
    >
      {children}
    </a>
  );
}
export function saveFile(filename: string, content: string, type = 'application/json') {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
