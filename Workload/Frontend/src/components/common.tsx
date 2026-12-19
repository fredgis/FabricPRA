import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { getString } from '@fabric-msft/localization';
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
  ArrowLeftRegular,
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
  onDismiss,
  returnFocus,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  drawer?: boolean;
  onDismiss?: () => void;
  returnFocus?: RefObject<HTMLButtonElement>;
}) {
  const { show, busy, working, notice, panelIndex, layers } = useEditor();
  const t = useWords();
  const depth = Math.max(0, panelIndex);
  const behind = panelIndex < 0 ? 0 : layers.length - 1 - panelIndex;
  const dismiss = onDismiss ?? (() => show());
  const standalone = !!onDismiss;
  const [trigger] = useState(() => document.activeElement);
  const surface = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!standalone) return;
    const previous = returnFocus?.current ?? trigger;
    surface.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    return () => {
      requestAnimationFrame(() => {
        if (
          previous instanceof HTMLElement &&
          previous.isConnected &&
          document.activeElement === document.body
        )
          previous.focus({ preventScroll: true });
      });
    };
  }, [standalone, trigger, returnFocus]);
  const back =
    depth > 0 ? t('Back to previous window', 'Retour à la fenêtre précédente') : getString('Dialog_Close');
  return (
    <Dialog
      open
      onOpenChange={(_, d) => {
        if (!d.open && !busy && !behind) dismiss();
      }}
    >
      <DialogSurface
        className={drawer ? 'sheet side-sheet' : 'sheet'}
        aria-label={title}
        aria-modal={!behind}
        ref={(element) => {
          surface.current = element;
          if (element) element.inert = !!behind;
        }}
        style={{ '--depth': depth, '--behind': behind } as CSSProperties}
        backdrop={{ className: behind ? 'panel-scrim covered' : 'panel-scrim' }}
      >
        <DialogBody>
          <DialogTitle
            action={
              <Button
                disabled={busy}
                appearance="subtle"
                title={back}
                aria-label={back}
                icon={depth ? <ArrowLeftRegular /> : <DismissRegular />}
                onClick={dismiss}
              />
            }
          >
            {title}
          </DialogTitle>
          <DialogContent aria-busy={!behind && busy}>
            {children}
            {behind ? null : busy ? (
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
      <Icon aria-hidden />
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
  const fr = document.documentElement.lang === 'fr';
  const value = (n / 1024 ** i).toLocaleString(fr ? 'fr-FR' : 'en-US', { maximumFractionDigits: 1 });
  return `${value} ${(fr ? ['o', 'Kio', 'Mio', 'Gio', 'Tio'] : ['B', 'KiB', 'MiB', 'GiB', 'TiB'])[i]}`;
}
export function BookName({ book }: { book: Deployment }) {
  const { inventory } = useEditor();
  const name = inventory.available.find((b) => b.id === book.id)?.name ?? book.name;
  return (
    <span className="book-name" title={name}>
      <NotebookColor aria-hidden />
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
