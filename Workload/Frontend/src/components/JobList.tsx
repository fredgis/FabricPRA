import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Table,
  TableHeader,
  TableRow,
  TableHeaderCell,
  TableBody,
  TableCell,
  Badge,
  Button,
  Spinner,
  Text,
  Toaster,
  Toast,
  ToastTitle,
  ToastBody,
  useToastController,
  useId,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ArrowClockwiseRegular } from '@fluentui/react-icons';
import { Execution, DashboardStats, Schedule } from '../types';
import { apiService } from '../services/api';
import { KpiCards } from './KpiCards';
import { ExecutionDetail } from './ExecutionDetail';
import { ExecutionFilters, ExecutionFiltersValue } from './ExecutionFilters';

const POLL_INTERVAL_MS = 30_000;

const useStyles = makeStyles({
  container: {
    padding: tokens.spacingVerticalM,
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: tokens.spacingVerticalS,
  },
  table: {
    width: '100%',
  },
  statusBadge: {
    textTransform: 'capitalize',
  },
  loading: {
    display: 'flex',
    justifyContent: 'center',
    padding: tokens.spacingVerticalXXL,
  },
  clickableRow: {
    cursor: 'pointer',
    ':hover': {
      background: tokens.colorNeutralBackground1Hover,
    },
  },
  pager: {
    display: 'flex',
    justifyContent: 'center',
    gap: tokens.spacingHorizontalS,
    marginTop: tokens.spacingVerticalM,
  },
});

const getStatusColor = (status: Execution['status']): 'success' | 'warning' | 'danger' => {
  switch (status) {
    case 'completed': return 'success';
    case 'running': return 'warning';
    case 'failed': return 'danger';
  }
};

const formatDuration = (ms?: number): string => {
  if (!ms) return '—';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
};

const PAGE_SIZE = 20;

export const JobList: React.FC = () => {
  const styles = useStyles();
  const toasterId = useId('toaster');
  const { dispatchToast } = useToastController(toasterId);

  const [executions, setExecutions] = useState<Execution[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [lastSuccessful, setLastSuccessful] = useState<string | null>(null);
  const [kpiLoading, setKpiLoading] = useState(true);
  const [filters, setFilters] = useState<ExecutionFiltersValue>({
    status: '',
    workspaceId: '',
    dateFrom: '',
    dateTo: '',
    search: '',
  });
  const [selectedExecution, setSelectedExecution] = useState<Execution | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Track previous running executions for change notifications
  const prevRunningIds = useRef<Set<string>>(new Set());

  const loadExecutions = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setRefreshing(true);
    try {
      const params: Record<string, string | number> = {
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      };
      if (filters.status) params.status = filters.status;
      if (filters.workspaceId) params.workspaceId = filters.workspaceId;
      if (filters.dateFrom) params.dateFrom = new Date(filters.dateFrom).toISOString();
      if (filters.dateTo) {
        // End of day
        const d = new Date(filters.dateTo);
        d.setHours(23, 59, 59, 999);
        params.dateTo = d.toISOString();
      }
      if (filters.search) params.jobId = filters.search;

      const result = await apiService.getExecutions(params as Parameters<typeof apiService.getExecutions>[0]);
      const items = result.items;

      // Detect completed / failed executions that were previously running
      const currentRunningIds = new Set(items.filter(e => e.status === 'running').map(e => e.id));
      for (const exec of items) {
        if (prevRunningIds.current.has(exec.id) && exec.status !== 'running') {
          if (exec.status === 'completed') {
            dispatchToast(
              <Toast>
                <ToastTitle>Execution completed ✅</ToastTitle>
                <ToastBody>{exec.id.substring(0, 8)} — completed successfully</ToastBody>
              </Toast>,
              { intent: 'success' }
            );
          } else if (exec.status === 'failed') {
            dispatchToast(
              <Toast>
                <ToastTitle>Execution failed ❌</ToastTitle>
                <ToastBody>{exec.id.substring(0, 8)} — {exec.error ?? 'unknown error'}</ToastBody>
              </Toast>,
              { intent: 'error' }
            );
          }
        }
      }
      prevRunningIds.current = currentRunningIds;

      setExecutions(items);
      setTotal(result.total);
    } catch (error) {
      console.error('Failed to load executions:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, filters, dispatchToast]);

  const loadKpis = useCallback(async () => {
    setKpiLoading(true);
    try {
      const [statsData, schedulesData, lastSuccessData] = await Promise.allSettled([
        apiService.getDashboardStats(filters.workspaceId || undefined),
        apiService.getSchedules(),
        apiService.getExecutions({
          status: 'completed',
          limit: 1,
          offset: 0,
          workspaceId: filters.workspaceId || undefined,
        }),
      ]);
      if (statsData.status === 'fulfilled') setStats(statsData.value);
      if (schedulesData.status === 'fulfilled') setSchedules(schedulesData.value);
      if (lastSuccessData.status === 'fulfilled') {
        const items = lastSuccessData.value.items;
        setLastSuccessful(items.length > 0 ? items[0].completedAt ?? items[0].startedAt : null);
      }
    } catch (err) {
      console.error('Failed to load KPIs:', err);
    } finally {
      setKpiLoading(false);
    }
  }, [filters.workspaceId]);

  // Initial load
  useEffect(() => {
    loadExecutions();
    loadKpis();
  }, [loadExecutions, loadKpis]);

  // Polling every 30s (silent refresh)
  useEffect(() => {
    const interval = setInterval(() => {
      loadExecutions({ silent: true });
      loadKpis();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [loadExecutions, loadKpis]);

  const handleRowClick = (exec: Execution) => {
    setSelectedExecution(exec);
    setDetailOpen(true);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  // Derive distinct workspace IDs from loaded executions for the filter dropdown
  const availableWorkspaces = Array.from(
    new Set(executions.map(e => e.workspaceId).filter((w): w is string => Boolean(w)))
  );

  if (loading) {
    return (
      <div className={styles.loading}>
        <Spinner label="Loading executions…" />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <Toaster toasterId={toasterId} position="top-end" />

      {/* KPI Cards */}
      <KpiCards
        stats={stats}
        schedules={schedules}
        lastSuccessfulBackup={lastSuccessful}
        loading={kpiLoading}
        workspaceId={filters.workspaceId || undefined}
      />

      {/* Filters + Refresh */}
      <div className={styles.toolbar}>
        <ExecutionFilters
            filters={filters}
            availableWorkspaces={availableWorkspaces}
            onChange={f => { setPage(0); setFilters(f); }}
          />
        <Button
          appearance="subtle"
          icon={refreshing ? <Spinner size="tiny" /> : <ArrowClockwiseRegular />}
          onClick={() => loadExecutions()}
          disabled={refreshing}
        >
          Refresh
        </Button>
      </div>

      {/* Table */}
      <Table className={styles.table}>
        <TableHeader>
          <TableRow>
            <TableHeaderCell>ID</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>Notebook</TableHeaderCell>
            <TableHeaderCell>Workspace</TableHeaderCell>
            <TableHeaderCell>Started</TableHeaderCell>
            <TableHeaderCell>Duration</TableHeaderCell>
            <TableHeaderCell>Job</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {executions.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} style={{ textAlign: 'center' }}>
                <Text>No executions found</Text>
              </TableCell>
            </TableRow>
          ) : (
            executions.map(exec => (
              <TableRow
                key={exec.id}
                className={styles.clickableRow}
                onClick={() => handleRowClick(exec)}
              >
                <TableCell>
                  <Text style={{ fontFamily: 'monospace' }}>{exec.id.substring(0, 8)}</Text>
                </TableCell>
                <TableCell>
                  <Badge
                    appearance="filled"
                    color={getStatusColor(exec.status)}
                    className={styles.statusBadge}
                  >
                    {exec.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Text style={{ fontSize: tokens.fontSizeBase300 }}>
                    {exec.notebookName ?? '—'}
                  </Text>
                </TableCell>
                <TableCell>
                  <Text style={{ fontSize: tokens.fontSizeBase200, fontFamily: 'monospace' }}>
                    {exec.workspaceId ? exec.workspaceId.substring(0, 8) + '…' : '—'}
                  </Text>
                </TableCell>
                <TableCell>{new Date(exec.startedAt).toLocaleString()}</TableCell>
                <TableCell>{formatDuration(exec.durationMs)}</TableCell>
                <TableCell>
                  <Text style={{ fontFamily: 'monospace', fontSize: tokens.fontSizeBase300 }}>
                    {exec.jobId.substring(0, 8)}
                  </Text>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className={styles.pager}>
          <Button
            appearance="subtle"
            disabled={page === 0}
            onClick={() => setPage(p => p - 1)}
          >
            ← Previous
          </Button>
          <Text style={{ alignSelf: 'center' }}>
            Page {page + 1} / {totalPages}
          </Text>
          <Button
            appearance="subtle"
            disabled={page >= totalPages - 1}
            onClick={() => setPage(p => p + 1)}
          >
            Next →
          </Button>
        </div>
      )}

      {/* Execution detail drawer */}
      <ExecutionDetail
        execution={selectedExecution}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
      />
    </div>
  );
};
