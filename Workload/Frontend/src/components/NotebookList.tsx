import React, { useState, useEffect, useCallback } from 'react';
import {
  Button,
  Badge,
  Spinner,
  Text,
  MessageBar,
  MessageBarBody,
  Card,
  CardHeader,
  Switch,
  Field,
  Input,
  Dropdown,
  Option,
  Checkbox,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ChevronRightRegular,
  ChevronDownRegular,
  PlayRegular,
  CalendarAddRegular,
  EditRegular,
  DeleteRegular,
  CalendarRegular,
  ArrowClockwiseRegular,
} from '@fluentui/react-icons';
import { NotebookWithSchedules, FabricSchedule, RecurrenceConfig, RecurrenceType } from '../types';
import { apiService } from '../services/api';
import { WorkspaceClient } from '../clients/WorkspaceClient';

// ── Styles ────────────────────────────────────────────────────────────────────

const useStyles = makeStyles({
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    padding: tokens.spacingVerticalM,
    overflowY: 'auto',
    height: '100%',
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'flex-end',
    marginBottom: tokens.spacingVerticalXS,
  },
  notebookRow: {
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    overflow: 'hidden',
  },
  notebookHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    cursor: 'pointer',
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground2,
    },
  },
  notebookName: {
    flex: 1,
    fontWeight: tokens.fontWeightSemibold,
  },
  notebookActions: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    alignItems: 'center',
  },
  scheduleList: {
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  scheduleItem: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalL}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    ':last-child': {
      borderBottom: 'none',
    },
  },
  scheduleInfo: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  scheduleActions: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    alignItems: 'center',
  },
  empty: {
    textAlign: 'center',
    padding: tokens.spacingVerticalXL,
    color: tokens.colorNeutralForeground3,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: tokens.spacingVerticalS,
  },
  loading: {
    display: 'flex',
    justifyContent: 'center',
    padding: tokens.spacingVerticalXL,
  },
  formCard: {
    margin: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalL}`,
    marginBottom: tokens.spacingVerticalS,
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    padding: tokens.spacingVerticalS,
  },
  formRow: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    alignItems: 'flex-end',
  },
  daysRow: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    flexWrap: 'wrap',
  },
  formActions: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
  },
  toast: {
    position: 'fixed',
    bottom: tokens.spacingVerticalL,
    right: tokens.spacingHorizontalL,
    zIndex: 1000,
    minWidth: '280px',
  },
});

// ── Toast notification ────────────────────────────────────────────────────────

interface ToastState {
  message: string;
  intent: 'success' | 'error' | 'info';
}

// ── Inline schedule form ──────────────────────────────────────────────────────

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

interface ScheduleFormInlineProps {
  workspaceId: string;
  notebookId: string;
  existingSchedule?: FabricSchedule;
  onSaved: () => void;
  onCancel: () => void;
  onToast: (msg: string, intent: 'success' | 'error') => void;
}

const ScheduleFormInline: React.FC<ScheduleFormInlineProps> = ({
  workspaceId,
  notebookId,
  existingSchedule,
  onSaved,
  onCancel,
  onToast,
}) => {
  const styles = useStyles();
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>('daily');
  const [timeHour, setTimeHour] = useState('09');
  const [timeMinute, setTimeMinute] = useState('00');
  const [daysOfWeek, setDaysOfWeek] = useState<string[]>(['Monday']);
  const [customCron, setCustomCron] = useState('0 9 * * 1');
  const [enabled, setEnabled] = useState(existingSchedule?.enabled ?? true);
  const [saving, setSaving] = useState(false);

  const handleDayToggle = (day: string) => {
    setDaysOfWeek(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const recurrence: RecurrenceConfig = {
        type: recurrenceType,
        daysOfWeek: recurrenceType === 'weekly' ? daysOfWeek : undefined,
        cronExpression: recurrenceType === 'cron' ? customCron : undefined,
        startDateTime: new Date().toISOString().slice(0, 19),
        localTimeZoneId: 'UTC',
      };

      if (existingSchedule) {
        await apiService.updateNotebookSchedule(workspaceId, notebookId, existingSchedule.id, {
          recurrence,
          enabled,
        });
        onToast('Schedule updated', 'success');
      } else {
        await apiService.createNotebookSchedule(workspaceId, notebookId, { recurrence, enabled });
        onToast('Schedule created', 'success');
      }
      onSaved();
    } catch (err: any) {
      onToast(err?.response?.data?.error ?? err?.message ?? 'Failed to save schedule', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className={styles.formCard}>
      <CardHeader
        header={
          <Text weight="semibold" size={200}>
            {existingSchedule ? 'Edit Fabric Schedule' : 'New Fabric Schedule'}
          </Text>
        }
      />
      <div className={styles.form}>
        <Field label="Recurrence" size="small" required>
          <Dropdown
            size="small"
            value={
              recurrenceType === 'daily' ? 'Daily' :
              recurrenceType === 'weekly' ? 'Weekly' : 'Custom (CRON)'
            }
            onOptionSelect={(_, d) => setRecurrenceType(d.optionValue as RecurrenceType)}
          >
            <Option value="daily">Daily</Option>
            <Option value="weekly">Weekly</Option>
            <Option value="cron">Custom (CRON)</Option>
          </Dropdown>
        </Field>

        {recurrenceType !== 'cron' && (
          <div className={styles.formRow}>
            <Field label="Hour (0–23)" size="small" required>
              <Input
                size="small"
                type="number"
                value={timeHour}
                onChange={(_, d) => setTimeHour(d.value)}
                style={{ width: '80px' }}
              />
            </Field>
            <Field label="Minute (0–59)" size="small" required>
              <Input
                size="small"
                type="number"
                value={timeMinute}
                onChange={(_, d) => setTimeMinute(d.value)}
                style={{ width: '80px' }}
              />
            </Field>
          </div>
        )}

        {recurrenceType === 'weekly' && (
          <Field label="Days of week" size="small" required>
            <div className={styles.daysRow}>
              {DAYS_OF_WEEK.map(day => (
                <Checkbox
                  key={day}
                  label={day.substring(0, 3)}
                  checked={daysOfWeek.includes(day)}
                  onChange={() => handleDayToggle(day)}
                />
              ))}
            </div>
          </Field>
        )}

        {recurrenceType === 'cron' && (
          <Field label="CRON expression" size="small" required hint="5-field cron, e.g. 0 9 * * 1">
            <Input
              size="small"
              value={customCron}
              onChange={(_, d) => setCustomCron(d.value)}
              placeholder="0 9 * * 1"
              style={{ fontFamily: 'monospace' }}
            />
          </Field>
        )}

        <Field label="Active" size="small">
          <Switch
            checked={enabled}
            onChange={(_, d) => setEnabled(d.checked)}
            label={enabled ? 'Enabled' : 'Paused'}
          />
        </Field>

        <div className={styles.formActions}>
          <Button
            appearance="primary"
            size="small"
            icon={saving ? <Spinner size="tiny" /> : <CalendarRegular />}
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? 'Saving…' : existingSchedule ? 'Update' : 'Create'}
          </Button>
          <Button appearance="subtle" size="small" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Card>
  );
};

// ── Schedule row ──────────────────────────────────────────────────────────────

interface ScheduleRowProps {
  schedule: FabricSchedule;
  workspaceId: string;
  notebookId: string;
  onEdit: (schedule: FabricSchedule) => void;
  onDelete: (scheduleId: string) => void;
  onToggle: (schedule: FabricSchedule) => void;
  deletingId: string | null;
  togglingId: string | null;
}

const ScheduleRow: React.FC<ScheduleRowProps> = ({
  schedule,
  onEdit,
  onDelete,
  onToggle,
  deletingId,
  togglingId,
}) => {
  const styles = useStyles();

  const nextRun = schedule.nextRunTime
    ? new Date(schedule.nextRunTime).toLocaleString()
    : '—';

  return (
    <div className={styles.scheduleItem}>
      <CalendarRegular style={{ color: schedule.enabled ? tokens.colorPaletteGreenForeground2 : tokens.colorNeutralForeground3 }} />
      <div className={styles.scheduleInfo}>
        <Text size={200} weight="semibold">
          {schedule.enabled ? '✅ Active' : '⏸ Paused'}
        </Text>
        <Text size={100} style={{ color: tokens.colorNeutralForeground3, fontFamily: 'monospace' }}>
          ID: {schedule.id.substring(0, 12)}…
        </Text>
        <Text size={100} style={{ color: tokens.colorNeutralForeground2 }}>
          Next: {nextRun}
        </Text>
      </div>
      <div className={styles.scheduleActions}>
        <Switch
          checked={schedule.enabled}
          onChange={() => onToggle(schedule)}
          disabled={togglingId === schedule.id}
          title={schedule.enabled ? 'Disable schedule' : 'Enable schedule'}
        />
        <Button
          appearance="subtle"
          size="small"
          icon={<EditRegular />}
          onClick={() => onEdit(schedule)}
          title="Edit schedule"
        />
        <Button
          appearance="subtle"
          size="small"
          icon={deletingId === schedule.id ? <Spinner size="tiny" /> : <DeleteRegular />}
          onClick={() => onDelete(schedule.id)}
          disabled={deletingId === schedule.id}
          title="Delete schedule"
        />
      </div>
    </div>
  );
};

// ── Notebook row ──────────────────────────────────────────────────────────────

interface NotebookRowProps {
  notebook: NotebookWithSchedules;
  workspaceId: string;
  workspaceClient?: WorkspaceClient;
  onRefresh: () => void;
  onToast: (msg: string, intent: 'success' | 'error') => void;
}

const NotebookRow: React.FC<NotebookRowProps> = ({ notebook, workspaceId, workspaceClient, onRefresh, onToast }) => {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<FabricSchedule | undefined>(undefined);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const scheduleCount = notebook.fabricSchedules.length;

  const handleRunNow = async () => {
    if (!workspaceClient) {
      onToast('Workload client not available', 'error');
      return;
    }
    setRunning(true);
    try {
      await workspaceClient.runNotebook(workspaceId, notebook.notebookId);
      onToast(`Run triggered for "${notebook.displayName}"`, 'success');
    } catch (err: any) {
      onToast(err?.message ?? 'Failed to trigger run', 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (scheduleId: string) => {
    setDeletingId(scheduleId);
    try {
      await apiService.deleteNotebookSchedule(workspaceId, notebook.notebookId, scheduleId);
      onToast('Schedule deleted', 'success');
      onRefresh();
    } catch (err: any) {
      onToast(err?.response?.data?.error ?? err?.message ?? 'Failed to delete schedule', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggle = async (schedule: FabricSchedule) => {
    setTogglingId(schedule.id);
    try {
      await apiService.updateNotebookSchedule(workspaceId, notebook.notebookId, schedule.id, {
        enabled: !schedule.enabled,
      });
      onToast(
        `Schedule ${!schedule.enabled ? 'enabled' : 'disabled'}`,
        'success',
      );
      onRefresh();
    } catch (err: any) {
      onToast(err?.response?.data?.error ?? err?.message ?? 'Failed to toggle schedule', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSaved = () => {
    setShowAddForm(false);
    setEditingSchedule(undefined);
    onRefresh();
  };

  const handleCancel = () => {
    setShowAddForm(false);
    setEditingSchedule(undefined);
  };

  return (
    <div className={styles.notebookRow}>
      <div className={styles.notebookHeader} onClick={() => setExpanded(prev => !prev)}>
        {expanded ? <ChevronDownRegular /> : <ChevronRightRegular />}
        <Text className={styles.notebookName}>
          📓 {notebook.displayName}
        </Text>
        <Badge
          appearance="tint"
          color={scheduleCount > 0 ? 'brand' : 'subtle'}
          size="small"
        >
          {scheduleCount} schedule{scheduleCount !== 1 ? 's' : ''}
        </Badge>
        {notebook.linkedJob && (
          <Badge
            appearance="tint"
            color={notebook.linkedJob.status === 'completed' ? 'success' : notebook.linkedJob.status === 'failed' ? 'danger' : 'informative'}
            size="small"
          >
            {notebook.linkedJob.status}
          </Badge>
        )}
        <div
          className={styles.notebookActions}
          onClick={e => e.stopPropagation()}
        >
          <Button
            appearance="subtle"
            size="small"
            icon={running ? <Spinner size="tiny" /> : <PlayRegular />}
            onClick={handleRunNow}
            disabled={running}
            title="Run notebook now"
          >
            Run
          </Button>
          <Button
            appearance="subtle"
            size="small"
            icon={<CalendarAddRegular />}
            onClick={() => { setExpanded(true); setShowAddForm(true); setEditingSchedule(undefined); }}
            title="Add schedule"
          >
            + Schedule
          </Button>
        </div>
      </div>

      {expanded && (
        <div className={styles.scheduleList}>
          {(showAddForm || editingSchedule) && (
            <ScheduleFormInline
              workspaceId={workspaceId}
              notebookId={notebook.notebookId}
              existingSchedule={editingSchedule}
              onSaved={handleSaved}
              onCancel={handleCancel}
              onToast={onToast}
            />
          )}
          {notebook.fabricSchedules.length === 0 && !showAddForm && !editingSchedule ? (
            <div style={{ padding: tokens.spacingVerticalM, textAlign: 'center' }}>
              <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
                No Fabric schedules — click "+ Schedule" to add one
              </Text>
            </div>
          ) : (
            notebook.fabricSchedules.map(schedule => (
              <ScheduleRow
                key={schedule.id}
                schedule={schedule}
                workspaceId={workspaceId}
                notebookId={notebook.notebookId}
                onEdit={s => { setEditingSchedule(s); setShowAddForm(false); }}
                onDelete={handleDelete}
                onToggle={handleToggle}
                deletingId={deletingId}
                togglingId={togglingId}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};

// ── NotebookList (main export) ────────────────────────────────────────────────

interface NotebookListProps {
  workspaceId?: string;
  workspaceClient?: WorkspaceClient;
}

export const NotebookList: React.FC<NotebookListProps> = ({ workspaceId, workspaceClient }) => {
  const styles = useStyles();
  const [notebooks, setNotebooks] = useState<NotebookWithSchedules[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, intent: 'success' | 'error' | 'info') => {
    setToast({ message, intent });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    try {
      // Fetch notebooks directly from Fabric API (user is authenticated)
      let fabricNotebooks: NotebookWithSchedules[] = [];
      if (workspaceClient) {
        const items = await workspaceClient.getWorkspaceItems(workspaceId, 'Notebook');
        fabricNotebooks = items.map(item => ({
          notebookId: item.id,
          displayName: item.displayName,
          fabricSchedules: [],
        }));
      }

      // Enrich with backend data (linked jobs, stored schedules) if available
      try {
        const { notebooks: backendNotebooks } = await apiService.getNotebooks(workspaceId);
        const backendMap = new Map(backendNotebooks.map(n => [n.notebookId, n]));

        for (const notebook of fabricNotebooks) {
          const backendData = backendMap.get(notebook.notebookId);
          if (backendData) {
            notebook.linkedJob = backendData.linkedJob;
            notebook.fabricSchedules = backendData.fabricSchedules;
          }
        }
      } catch {
        // Backend enrichment failed — still show notebooks from Fabric
        console.warn('Could not enrich notebooks from backend');
      }

      setNotebooks(fabricNotebooks);
    } catch (err: any) {
      // If Fabric API fails, fall back to backend-only
      try {
        const { notebooks: backendNotebooks } = await apiService.getNotebooks(workspaceId);
        setNotebooks(backendNotebooks);
      } catch (backendErr: any) {
        setError(err?.message ?? 'Failed to load notebooks');
      }
    } finally {
      setLoading(false);
    }
  }, [workspaceId, workspaceClient]);

  useEffect(() => {
    load();
  }, [load]);

  if (!workspaceId) {
    return (
      <div className={styles.empty}>
        <CalendarRegular style={{ fontSize: '32px', opacity: 0.3 }} />
        <Text size={300}>No workspace selected</Text>
        <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
          Select or configure a workspace to view its notebooks
        </Text>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <Button
          appearance="subtle"
          size="small"
          icon={loading ? <Spinner size="tiny" /> : <ArrowClockwiseRegular />}
          onClick={load}
          disabled={loading}
        >
          Refresh
        </Button>
      </div>

      {error && (
        <MessageBar intent="error">
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      )}

      {loading && notebooks.length === 0 ? (
        <div className={styles.loading}>
          <Spinner label="Loading notebooks…" />
        </div>
      ) : notebooks.length === 0 ? (
        <div className={styles.empty}>
          <span style={{ fontSize: '32px', opacity: 0.3 }}>📓</span>
          <Text size={300}>No notebooks in this workspace</Text>
          <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
            Deploy a notebook from the Configuration tab to get started
          </Text>
        </div>
      ) : (
        notebooks.map(notebook => (
          <NotebookRow
            key={notebook.notebookId}
            notebook={notebook}
            workspaceId={workspaceId}
            workspaceClient={workspaceClient}
            onRefresh={load}
            onToast={showToast}
          />
        ))
      )}

      {toast && (
        <div className={styles.toast}>
          <MessageBar intent={toast.intent}>
            <MessageBarBody>{toast.message}</MessageBarBody>
          </MessageBar>
        </div>
      )}
    </div>
  );
};
