import React from 'react';
import {
  Card,
  Text,
  Spinner,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  CheckmarkCircleRegular,
  CalendarClockRegular,
  DataBarVerticalRegular,
  ArrowSyncRegular,
} from '@fluentui/react-icons';
import { DashboardStats, Schedule } from '../types';

const useStyles = makeStyles({
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: tokens.spacingHorizontalM,
    marginBottom: tokens.spacingVerticalM,
  },
  card: {
    padding: tokens.spacingVerticalM,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    color: tokens.colorNeutralForeground2,
  },
  kpiValue: {
    fontSize: tokens.fontSizeBase600,
    fontWeight: tokens.fontWeightBold,
    color: tokens.colorNeutralForeground1,
  },
  kpiLabel: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
  successRate: {
    color: tokens.colorPaletteGreenForeground1,
  },
  failRate: {
    color: tokens.colorPaletteRedForeground1,
  },
});

interface KpiCardsProps {
  stats: DashboardStats | null;
  schedules: Schedule[];
  lastSuccessfulBackup: string | null;
  loading: boolean;
  workspaceId?: string;
}

export const KpiCards: React.FC<KpiCardsProps> = ({ stats, schedules, lastSuccessfulBackup, loading, workspaceId }) => {
  const styles = useStyles();

  const scopeLabel = workspaceId ?? 'Tous les workspaces';

  const nextSchedule = schedules
    .filter(s => s.enabled && s.nextRunAt && (!workspaceId || s.workspaceId === workspaceId))
    .sort((a, b) => new Date(a.nextRunAt!).getTime() - new Date(b.nextRunAt!).getTime())[0];

  const formatDuration = (ms: number): string => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
  };

  const formatDate = (iso: string | null): string => {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
  };

  if (loading) {
    return (
      <div className={styles.grid}>
        {[0, 1, 2, 3].map(i => (
          <Card key={i} className={styles.card}>
            <Spinner size="small" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className={styles.grid}>
      {/* Last successful backup */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <CheckmarkCircleRegular fontSize={16} />
          <Text className={styles.kpiLabel}>Dernier backup réussi</Text>
        </div>
        <Text className={styles.kpiValue} style={{ fontSize: tokens.fontSizeBase400 }}>
          {formatDate(lastSuccessfulBackup)}
        </Text>
      </Card>

      {/* Success rate (7 days) */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <DataBarVerticalRegular fontSize={16} />
          <Text className={styles.kpiLabel}>Taux de succès — {scopeLabel}</Text>
        </div>
        <Text
          className={`${styles.kpiValue} ${stats && stats.successRate >= 80 ? styles.successRate : stats && stats.successRate < 50 ? styles.failRate : ''}`}
        >
          {stats ? `${stats.successRate}%` : '—'}
        </Text>
        <Text className={styles.kpiLabel}>
          {stats ? `${stats.successCount} / ${stats.totalExecutions} exécutions` : ''}
        </Text>
      </Card>

      {/* Next scheduled run */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <CalendarClockRegular fontSize={16} />
          <Text className={styles.kpiLabel}>Prochain schedule</Text>
        </div>
        <Text className={styles.kpiValue} style={{ fontSize: tokens.fontSizeBase400 }}>
          {nextSchedule ? formatDate(nextSchedule.nextRunAt!) : '—'}
        </Text>
        {nextSchedule?.description && (
          <Text className={styles.kpiLabel}>{nextSchedule.description}</Text>
        )}
      </Card>

      {/* Running / avg duration */}
      <Card className={styles.card}>
        <div className={styles.cardHeader}>
          <ArrowSyncRegular fontSize={16} />
          <Text className={styles.kpiLabel}>Exécutions actives</Text>
        </div>
        <Text className={styles.kpiValue}>
          {stats ? stats.runningCount : '—'}
        </Text>
        {stats && stats.avgDurationMs > 0 && (
          <Text className={styles.kpiLabel}>
            Durée moy. : {formatDuration(stats.avgDurationMs)}
          </Text>
        )}
      </Card>
    </div>
  );
};
