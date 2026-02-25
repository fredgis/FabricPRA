import React from 'react';
import {
  DrawerBody,
  DrawerHeader,
  DrawerHeaderTitle,
  OverlayDrawer,
  Button,
  Text,
  Badge,
  Divider,
  Spinner,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular, CheckmarkCircleRegular, ErrorCircleRegular, ArrowSyncRegular } from '@fluentui/react-icons';
import { Execution } from '../types';

const useStyles = makeStyles({
  section: {
    marginBottom: tokens.spacingVerticalM,
  },
  sectionTitle: {
    fontWeight: tokens.fontWeightSemibold,
    marginBottom: tokens.spacingVerticalXS,
  },
  metaGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: tokens.spacingVerticalS,
    marginBottom: tokens.spacingVerticalM,
  },
  metaItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  metaLabel: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground2,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  metaValue: {
    fontSize: tokens.fontSizeBase300,
    fontWeight: tokens.fontWeightMedium,
  },
  logsBox: {
    background: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    padding: tokens.spacingVerticalS,
    maxHeight: '300px',
    overflowY: 'auto',
    fontFamily: 'monospace',
    fontSize: tokens.fontSizeBase200,
  },
  logLine: {
    display: 'block',
    marginBottom: '2px',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
  },
  timeline: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
    marginBottom: tokens.spacingVerticalM,
  },
  timelineItem: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
  timelineDot: {
    width: '10px',
    height: '10px',
    borderRadius: '50%',
    flexShrink: 0,
  },
  timelineBar: {
    height: '24px',
    borderRadius: tokens.borderRadiusMedium,
    background: `linear-gradient(90deg, ${tokens.colorBrandBackground} 0%, ${tokens.colorBrandBackgroundHover} 100%)`,
    minWidth: '4px',
    transition: 'width 0.3s ease',
  },
  timelineLabel: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
  },
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: tokens.spacingVerticalS,
  },
});

interface ExecutionDetailProps {
  execution: Execution | null;
  open: boolean;
  onClose: () => void;
}

const statusIcon = (status: Execution['status']) => {
  switch (status) {
    case 'completed': return <CheckmarkCircleRegular style={{ color: tokens.colorPaletteGreenForeground1 }} />;
    case 'failed': return <ErrorCircleRegular style={{ color: tokens.colorPaletteRedForeground1 }} />;
    default: return <ArrowSyncRegular style={{ color: tokens.colorBrandForeground1 }} />;
  }
};

const statusColor = (status: Execution['status']): 'success' | 'danger' | 'informative' => {
  switch (status) {
    case 'completed': return 'success';
    case 'failed': return 'danger';
    default: return 'informative';
  }
};

const formatDuration = (ms?: number): string => {
  if (!ms) return '—';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m ${s % 60}s`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
};

const formatDate = (iso?: string): string => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
};

export const ExecutionDetail: React.FC<ExecutionDetailProps> = ({ execution, open, onClose }) => {
  const styles = useStyles();

  if (!execution) {
    return (
      <OverlayDrawer open={open} onOpenChange={(_e, { open: o }) => !o && onClose()} position="end" size="medium">
        <DrawerHeader>
          <DrawerHeaderTitle action={<Button appearance="subtle" icon={<DismissRegular />} onClick={onClose} />}>
            Détail de l'exécution
          </DrawerHeaderTitle>
        </DrawerHeader>
        <DrawerBody>
          <Spinner label="Chargement..." />
        </DrawerBody>
      </OverlayDrawer>
    );
  }

  const totalDuration = execution.durationMs ?? 0;
  const summary = execution.summary as Record<string, unknown> | undefined;
  const filesCopied = summary?.filesCopied as number | undefined;
  const totalFiles = summary?.totalFiles as number | undefined;
  const totalBytes = summary?.totalBytes as number | undefined;
  const copiedBytes = summary?.copiedBytes as number | undefined;

  const formatBytes = (b?: number): string => {
    if (!b) return '—';
    if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
    if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(2)} MB`;
    return `${(b / 1024).toFixed(1)} KB`;
  };

  return (
    <OverlayDrawer open={open} onOpenChange={(_e, { open: o }) => !o && onClose()} position="end" size="medium">
      <DrawerHeader>
        <DrawerHeaderTitle
          action={<Button appearance="subtle" icon={<DismissRegular />} onClick={onClose} />}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalS }}>
            {statusIcon(execution.status)}
            <Text weight="semibold">Exécution {execution.id.substring(0, 8)}</Text>
            <Badge appearance="filled" color={statusColor(execution.status)}>
              {execution.status}
            </Badge>
          </div>
        </DrawerHeaderTitle>
      </DrawerHeader>
      <DrawerBody>
        {/* Timeline visuelle */}
        <div className={styles.section}>
          <Text className={styles.sectionTitle} block>⏱ Timeline</Text>
          <div className={styles.timeline}>
            <div className={styles.timelineItem}>
              <div
                className={styles.timelineDot}
                style={{ background: tokens.colorBrandBackground }}
              />
              <Text className={styles.timelineLabel}>{formatDate(execution.startedAt)} — Démarrage</Text>
            </div>
            {totalDuration > 0 && (
              <div style={{ paddingLeft: '4px', marginLeft: '4px' }}>
                <div
                  className={styles.timelineBar}
                  style={{ width: `${Math.min(100, Math.max(4, totalDuration / 1000))}%` }}
                  title={`Durée : ${formatDuration(totalDuration)}`}
                />
                <Text className={styles.timelineLabel}>&nbsp;Durée : {formatDuration(totalDuration)}</Text>
              </div>
            )}
            {execution.completedAt && (
              <div className={styles.timelineItem}>
                <div
                  className={styles.timelineDot}
                  style={{
                    background: execution.status === 'completed'
                      ? tokens.colorPaletteGreenBackground3
                      : tokens.colorPaletteRedBackground3,
                  }}
                />
                <Text className={styles.timelineLabel}>{formatDate(execution.completedAt)} — {execution.status === 'completed' ? 'Terminé' : 'Échoué'}</Text>
              </div>
            )}
          </div>
        </div>

        <Divider />

        {/* Metadata */}
        <div className={`${styles.section} ${styles.metaGrid}`} style={{ marginTop: tokens.spacingVerticalM }}>
          <div className={styles.metaItem}>
            <Text className={styles.metaLabel}>Job ID</Text>
            <Text className={styles.metaValue} style={{ fontFamily: 'monospace' }}>{execution.jobId.substring(0, 12)}…</Text>
          </div>
          {execution.workspaceId && (
            <div className={styles.metaItem}>
              <Text className={styles.metaLabel}>Workspace</Text>
              <Text className={styles.metaValue} style={{ fontFamily: 'monospace' }}>{execution.workspaceId}</Text>
            </div>
          )}
          {execution.notebookId && (
            <div className={styles.metaItem}>
              <Text className={styles.metaLabel}>Notebook</Text>
              <Text className={styles.metaValue} style={{ fontFamily: 'monospace' }}>{execution.notebookId.substring(0, 12)}…</Text>
            </div>
          )}
          <div className={styles.metaItem}>
            <Text className={styles.metaLabel}>Démarré le</Text>
            <Text className={styles.metaValue}>{formatDate(execution.startedAt)}</Text>
          </div>
          <div className={styles.metaItem}>
            <Text className={styles.metaLabel}>Durée</Text>
            <Text className={styles.metaValue}>{formatDuration(execution.durationMs)}</Text>
          </div>
          {filesCopied !== undefined && (
            <div className={styles.metaItem}>
              <Text className={styles.metaLabel}>Fichiers copiés</Text>
              <Text className={styles.metaValue}>{filesCopied}{totalFiles ? ` / ${totalFiles}` : ''}</Text>
            </div>
          )}
          {copiedBytes !== undefined && (
            <div className={styles.metaItem}>
              <Text className={styles.metaLabel}>Taille copiée</Text>
              <Text className={styles.metaValue}>{formatBytes(copiedBytes)}{totalBytes ? ` / ${formatBytes(totalBytes)}` : ''}</Text>
            </div>
          )}
        </div>

        {execution.error && (
          <>
            <Divider />
            <div className={styles.section} style={{ marginTop: tokens.spacingVerticalM }}>
              <Text className={styles.sectionTitle} block style={{ color: tokens.colorPaletteRedForeground1 }}>
                ⚠ Erreur
              </Text>
              <Text style={{ fontFamily: 'monospace', fontSize: tokens.fontSizeBase200 }}>
                {execution.error}
              </Text>
            </div>
          </>
        )}

        <Divider />

        {/* Logs */}
        <div className={styles.section} style={{ marginTop: tokens.spacingVerticalM }}>
          <Text className={styles.sectionTitle} block>📋 Logs ({execution.logs.length})</Text>
          <div className={styles.logsBox}>
            {execution.logs.length === 0 ? (
              <Text className={styles.logLine} style={{ color: tokens.colorNeutralForeground3 }}>Aucun log disponible</Text>
            ) : (
              execution.logs.map((line, i) => (
                <Text key={i} className={styles.logLine}>{line}</Text>
              ))
            )}
          </div>
        </div>
      </DrawerBody>
    </OverlayDrawer>
  );
};
