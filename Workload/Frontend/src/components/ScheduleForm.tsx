import React, { useState, useEffect } from 'react';
import {
  Button,
  Card,
  CardHeader,
  Dropdown,
  Field,
  Input,
  Option,
  Switch,
  Text,
  Checkbox,
  MessageBar,
  MessageBarBody,
  Spinner,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { PlayRegular, CalendarRegular, DeleteRegular, EditRegular, LinkRegular } from '@fluentui/react-icons';
import { Schedule, RecurrenceConfig, RecurrenceType } from '../types';
import { apiService } from '../services/api';

const useStyles = makeStyles({
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    padding: tokens.spacingVerticalM,
  },
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    alignItems: 'flex-end',
  },
  daysRow: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    flexWrap: 'wrap',
  },
  nextRun: {
    padding: tokens.spacingVerticalS,
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
  actions: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    marginTop: tokens.spacingVerticalS,
  },
});

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

interface ScheduleFormProps {
  jobId?: string;
  workspaceId: string;
  notebookId?: string;
  existingSchedule?: Schedule;
  onSaved?: (schedule: Schedule) => void;
  onCancel?: () => void;
  /** Called after save to sync with Fabric API (create or update) */
  onFabricSync?: (action: 'create' | 'update' | 'delete', schedule: Schedule) => Promise<void>;
}

/** Convert recurrence config to a 5-field cron expression */
function buildCronExpression(
  recurrenceType: RecurrenceType,
  timeHour: string,
  timeMinute: string,
  daysOfWeek: string[],
  customCron: string
): string {
  const h = parseInt(timeHour, 10) || 0;
  const m = parseInt(timeMinute, 10) || 0;
  switch (recurrenceType) {
    case 'once':
      return `${m} ${h} * * *`;
    case 'daily':
      return `${m} ${h} * * *`;
    case 'weekly': {
      const dayNums = daysOfWeek
        .map(d => DAYS_OF_WEEK.indexOf(d))
        .filter(n => n !== -1)
        .map(n => (n + 1) % 7) // MON=1..SUN=0 -> 1..7 but Sun=0
        .join(',');
      return `${m} ${h} * * ${dayNums || '1'}`;
    }
    case 'cron':
      return customCron || '0 9 * * 1';
    default:
      return '0 9 * * 1';
  }
}

/** Compute a human-readable "next run" label given current form values */
function computeNextRun(
  recurrenceType: RecurrenceType,
  timeHour: string,
  timeMinute: string,
  daysOfWeek: string[]
): string {
  const now = new Date();
  const h = parseInt(timeHour, 10) || 0;
  const m = parseInt(timeMinute, 10) || 0;
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setHours(h, m);

  if (recurrenceType === 'cron') {
    return 'Depends on CRON expression';
  }

  if (recurrenceType === 'once' || recurrenceType === 'daily') {
    if (next <= now) next.setDate(next.getDate() + 1);
    return next.toLocaleString();
  }

  if (recurrenceType === 'weekly') {
    if (daysOfWeek.length === 0) return 'Select at least one day';
    const today = now.getDay(); // 0=Sun, 1=Mon...
    const targets = daysOfWeek
      .map(d => (DAYS_OF_WEEK.indexOf(d) + 1) % 7) // Mon=1..Sun=0
      .sort((a, b) => a - b);
    // Find the closest upcoming day
    let diff = targets.map(t => (t - today + 7) % 7).sort((a, b) => a - b)[0];
    if (diff === 0 && next <= now) diff = 7;
    next.setDate(next.getDate() + diff);
    return next.toLocaleString();
  }
  return '';
}

export const ScheduleForm: React.FC<ScheduleFormProps> = ({
  jobId,
  workspaceId,
  notebookId,
  existingSchedule,
  onSaved,
  onCancel,
  onFabricSync,
}) => {
  const styles = useStyles();

  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>(
    (existingSchedule?.recurrence?.type as RecurrenceType) ?? 'daily'
  );
  const [timeHour, setTimeHour] = useState<string>('09');
  const [timeMinute, setTimeMinute] = useState<string>('00');
  const [daysOfWeek, setDaysOfWeek] = useState<string[]>(
    existingSchedule?.recurrence?.daysOfWeek ?? ['Monday']
  );
  const [customCron, setCustomCron] = useState<string>(
    recurrenceType === 'cron' ? (existingSchedule?.cronExpression ?? '0 9 * * 1') : '0 9 * * 1'
  );
  const [description, setDescription] = useState<string>(existingSchedule?.description ?? '');
  const [enabled, setEnabled] = useState<boolean>(existingSchedule?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Initialise time fields from existing schedule
  useEffect(() => {
    if (existingSchedule?.cronExpression) {
      const parts = existingSchedule.cronExpression.split(' ');
      if (parts.length >= 2) {
        setTimeMinute(parts[0].padStart(2, '0'));
        setTimeHour(parts[1].padStart(2, '0'));
      }
    }
  }, [existingSchedule]);

  const nextRun = computeNextRun(recurrenceType, timeHour, timeMinute, daysOfWeek);

  const handleDayToggle = (day: string) => {
    setDaysOfWeek(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  const validate = (): string | null => {
    if (recurrenceType === 'weekly' && daysOfWeek.length === 0) {
      return 'Please select at least one day of the week';
    }
    if (recurrenceType === 'cron' && !customCron.trim()) {
      return 'Please enter a valid CRON expression';
    }
    const h = parseInt(timeHour, 10);
    const m = parseInt(timeMinute, 10);
    if (isNaN(h) || h < 0 || h > 23) return 'Hour must be between 0 and 23';
    if (isNaN(m) || m < 0 || m > 59) return 'Minute must be between 0 and 59';
    return null;
  };

  const handleSave = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const cronExpression = buildCronExpression(recurrenceType, timeHour, timeMinute, daysOfWeek, customCron);
      const recurrence: RecurrenceConfig = {
        type: recurrenceType,
        daysOfWeek: recurrenceType === 'weekly' ? daysOfWeek : undefined,
        cronExpression: recurrenceType === 'cron' ? customCron : undefined,
        timeHour: parseInt(timeHour, 10),
        timeMinute: parseInt(timeMinute, 10),
      };
      let saved: Schedule;
      if (existingSchedule) {
        saved = await apiService.updateSchedule(existingSchedule.id, {
          cronExpression,
          enabled,
          description,
          recurrence,
        });
      } else {
        saved = await apiService.createSchedule({
          jobId,
          workspaceId,
          notebookId,
          description,
          cronExpression,
          enabled,
          recurrence,
        });
      }
      setSuccess(existingSchedule ? 'Schedule updated' : 'Schedule created');
      // Sync with Fabric API
      if (onFabricSync) {
        try {
          await onFabricSync(existingSchedule ? 'update' : 'create', saved);
        } catch (fabricErr: any) {
          console.error('Fabric sync failed:', fabricErr);
          setError(`Saved locally but Fabric sync failed: ${fabricErr?.message || 'Unknown'}`);
        }
      }
      onSaved?.(saved);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? err?.message ?? 'Failed to save schedule');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    if (!existingSchedule) {
      setError('Save the schedule first before triggering a run');
      return;
    }
    setRunning(true);
    setError(null);
    setSuccess(null);
    try {
      await apiService.triggerSchedule(existingSchedule.id);
      setSuccess('Run triggered successfully');
    } catch (err: any) {
      setError(err?.response?.data?.error ?? err?.message ?? 'Failed to trigger run');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className={styles.form}>
      {error && (
        <MessageBar intent="error">
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      )}
      {success && (
        <MessageBar intent="success">
          <MessageBarBody>{success}</MessageBarBody>
        </MessageBar>
      )}

      <Field label="Workspace" size="small" hint="Target workspace (read-only)">
        <Input
          size="small"
          value={workspaceId}
          readOnly
          style={{ fontFamily: 'monospace', color: tokens.colorNeutralForeground3 }}
        />
      </Field>

      <Field label="Description" size="small">
        <Input
          size="small"
          value={description}
          onChange={(_, d) => setDescription(d.value)}
          placeholder="Daily PRA backup"
        />
      </Field>

      <Field label="Recurrence" size="small" required>
        <Dropdown
          size="small"
          value={
            recurrenceType === 'once' ? 'Once' :
            recurrenceType === 'daily' ? 'Daily' :
            recurrenceType === 'weekly' ? 'Weekly' : 'Custom (CRON)'
          }
          onOptionSelect={(_, d) => setRecurrenceType(d.optionValue as RecurrenceType)}
        >
          <Option value="once">Once</Option>
          <Option value="daily">Daily</Option>
          <Option value="weekly">Weekly</Option>
          <Option value="cron">Custom (CRON)</Option>
        </Dropdown>
      </Field>

      {recurrenceType !== 'cron' && (
        <div className={styles.row}>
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
        <Field label="Days of the week" size="small" required>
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
        <Field label="CRON expression" size="small" required hint="Standard 5-field cron, e.g. 0 9 * * 1">
          <Input
            size="small"
            value={customCron}
            onChange={(_, d) => setCustomCron(d.value)}
            placeholder="0 9 * * 1"
            style={{ fontFamily: 'monospace' }}
          />
        </Field>
      )}

      {recurrenceType !== 'cron' && (
        <div className={styles.nextRun}>
          <CalendarRegular style={{ verticalAlign: 'middle', marginRight: '4px' }} />
          Next run: <strong>{nextRun}</strong>
        </div>
      )}

      <Field label="Active" size="small">
        <Switch
          checked={enabled}
          onChange={(_, d) => setEnabled(d.checked)}
          label={enabled ? 'Enabled' : 'Paused'}
        />
      </Field>

      <div className={styles.actions}>
        <Button
          appearance="primary"
          size="small"
          icon={saving ? <Spinner size="tiny" /> : <EditRegular />}
          onClick={handleSave}
          disabled={saving || running}
        >
          {saving ? 'Saving…' : existingSchedule ? 'Update' : 'Create Schedule'}
        </Button>
        <Button
          appearance="secondary"
          size="small"
          icon={running ? <Spinner size="tiny" /> : <PlayRegular />}
          onClick={handleRunNow}
          disabled={saving || running || !existingSchedule}
          title={!existingSchedule ? 'Save the schedule first' : 'Trigger an immediate run'}
        >
          {running ? 'Running…' : 'Run Now'}
        </Button>
        {onCancel && (
          <Button appearance="subtle" size="small" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
};

// ── ScheduleList ────────────────────────────────────────────────────────────

interface ScheduleListProps {
  workspaceId?: string;
  jobId?: string;
  onScheduleSelect?: (schedule: Schedule) => void;
  /** When set, show "Use this schedule" button instead of edit/delete */
  assignMode?: boolean;
  /** Notebook item ID to assign the selected schedule to */
  newNotebookId?: string;
  onAssigned?: (schedule: Schedule) => void;
  /** Called to sync delete operations with Fabric API */
  onFabricSync?: (action: 'create' | 'update' | 'delete', schedule: Schedule) => Promise<void>;
}

const useListStyles = makeStyles({
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    padding: tokens.spacingVerticalM,
  },
  item: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  itemLeft: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    flex: 1,
  },
  itemRight: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    alignItems: 'center',
  },
  statusDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    display: 'inline-block',
    marginRight: tokens.spacingHorizontalXS,
  },
  empty: {
    textAlign: 'center',
    color: tokens.colorNeutralForeground3,
    padding: tokens.spacingVerticalL,
  },
  loading: {
    display: 'flex',
    justifyContent: 'center',
    padding: tokens.spacingVerticalL,
  },
});

export const ScheduleList: React.FC<ScheduleListProps> = ({ workspaceId, jobId, onScheduleSelect, assignMode, newNotebookId, onAssigned, onFabricSync }) => {
  const styles = useListStyles();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSchedules = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiService.getSchedules(workspaceId);
      setSchedules(jobId ? data.filter(s => s.jobId === jobId) : data);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? err?.message ?? 'Failed to load schedules');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSchedules();
  }, [workspaceId, jobId]);

  const handleDelete = async (id: string) => {
    const schedule = schedules.find(s => s.id === id);
    if (!schedule) return;

    // Warn user if a notebook is linked to this schedule
    if (schedule.notebookId) {
      const confirmed = window.confirm(
        `This schedule is linked to notebook ${schedule.notebookId.substring(0, 8)}…\n\n` +
        'Deleting it will also remove the Fabric schedule attached to that notebook.\n\n' +
        'Continue?'
      );
      if (!confirmed) return;
    }

    setDeletingId(id);
    setError(null);
    try {
      // 1) Delete from Fabric FIRST (we still have fabricScheduleId)
      if (onFabricSync && schedule.fabricScheduleId) {
        try {
          await onFabricSync('delete', schedule);
          console.log('✅ Fabric schedule deleted');
        } catch (e: any) {
          // If Fabric returns 404, schedule already gone — continue
          if (!e?.message?.includes('404')) {
            setError(`Fabric schedule delete failed: ${e?.message || 'Unknown'}`);
            setDeletingId(null);
            return; // Don't remove from backend if Fabric delete truly failed
          }
          console.warn('Fabric schedule already removed (404)');
        }
      }
      // 2) Delete from backend (CosmosDB)
      await apiService.deleteSchedule(id);
      setSchedules(prev => prev.filter(s => s.id !== id));
    } catch (err: any) {
      setError(err?.response?.data?.error ?? err?.message ?? 'Failed to delete schedule');
    } finally {
      setDeletingId(null);
    }
  };

  const handleAssign = async (schedule: Schedule) => {
    if (!newNotebookId) return;
    setAssigningId(schedule.id);
    setError(null);
    try {
      const updated = await apiService.assignSchedule(schedule.id, { notebookId: newNotebookId });
      onAssigned?.(updated);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? err?.message ?? 'Failed to assign schedule');
    } finally {
      setAssigningId(null);
    }
  };

  const getStatusColor = (schedule: Schedule): string => {
    if (!schedule.enabled) return tokens.colorNeutralForeground3;
    return tokens.colorPaletteGreenForeground2;
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Spinner label="Loading schedules…" />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {error && (
        <MessageBar intent="error">
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      )}
      {schedules.length === 0 ? (
        <div className={styles.empty}>
          <CalendarRegular style={{ fontSize: '32px', marginBottom: '8px', opacity: 0.3 }} />
          <Text block size={300}>No schedules yet</Text>
          <Text size={300}>Create a schedule to automate this notebook</Text>
        </div>
      ) : (
        schedules.map(schedule => (
          <div key={schedule.id} className={styles.item}>
            <div className={styles.itemLeft}>
              <Text size={400} weight="semibold">
                <span
                  className={styles.statusDot}
                  style={{ backgroundColor: getStatusColor(schedule) }}
                />
                {schedule.description || `Schedule ${schedule.id.substring(0, 8)}`}
              </Text>
              <Text size={300} style={{ color: tokens.colorNeutralForeground3, fontFamily: 'monospace' }}>
                workspace: {schedule.workspaceId}
              </Text>
              <Text size={300} style={{ color: tokens.colorNeutralForeground3, fontFamily: 'monospace' }}>
                {schedule.cronExpression}
              </Text>
              {schedule.notebookId && (
                <Text size={300} style={{ color: tokens.colorNeutralForeground2 }}>
                  📓 Notebook: {schedule.notebookId.substring(0, 8)}…
                </Text>
              )}
              {schedule.nextRunAt && (
                <Text size={300} style={{ color: tokens.colorNeutralForeground2 }}>
                  Next: {new Date(schedule.nextRunAt).toLocaleString()}
                </Text>
              )}
              {schedule.lastRunAt && (
                <Text size={300} style={{ color: tokens.colorNeutralForeground3 }}>
                  Last: {new Date(schedule.lastRunAt).toLocaleString()}
                </Text>
              )}
            </div>
            <div className={styles.itemRight}>
              <Text size={300} style={{ color: schedule.enabled ? tokens.colorPaletteGreenForeground2 : tokens.colorNeutralForeground3 }}>
                {schedule.enabled ? '● Active' : '○ Paused'}
              </Text>
              {assignMode ? (
                <Button
                  appearance="primary"
                  size="small"
                  icon={assigningId === schedule.id ? <Spinner size="tiny" /> : <LinkRegular />}
                  onClick={() => handleAssign(schedule)}
                  disabled={assigningId === schedule.id || !newNotebookId}
                  title="Assign this schedule to the deployed notebook"
                >
                  {assigningId === schedule.id ? 'Assigning…' : 'Use this schedule'}
                </Button>
              ) : (
                <>
                  <Button
                    appearance="subtle"
                    size="small"
                    icon={<EditRegular />}
                    onClick={() => onScheduleSelect?.(schedule)}
                    title="Edit schedule"
                  />
                  <Button
                    appearance="subtle"
                    size="small"
                    icon={deletingId === schedule.id ? <Spinner size="tiny" /> : <DeleteRegular />}
                    onClick={() => handleDelete(schedule.id)}
                    disabled={deletingId === schedule.id}
                    title="Delete schedule"
                  />
                </>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
};

// ── SchedulePanel ────────────────────────────────────────────────────────────
// Convenience wrapper combining list + form for use in a Tab panel

interface SchedulePanelProps {
  jobId?: string;
  workspaceId?: string;
  notebookId?: string;
  showAllSchedules?: boolean;
  /** When 'assign', shows schedules with "Use this schedule" button */
  mode?: 'default' | 'assign';
  /** Notebook item ID of the freshly deployed notebook (used in assign mode) */
  newNotebookId?: string;
  onAssigned?: (schedule: Schedule) => void;
  /** Called when a new schedule is created (in default mode) */
  onSaved?: (schedule: Schedule) => void;
  /** Called to sync CRUD operations with Fabric API */
  onFabricSync?: (action: 'create' | 'update' | 'delete', schedule: Schedule) => Promise<void>;
}

export const SchedulePanel: React.FC<SchedulePanelProps> = ({ jobId, workspaceId, notebookId, showAllSchedules, mode = 'default', newNotebookId, onAssigned, onSaved, onFabricSync }) => {
  const [editingSchedule, setEditingSchedule] = useState<Schedule | undefined>(undefined);
  const [showForm, setShowForm] = useState(false);
  const [listKey, setListKey] = useState(0);

  const handleSaved = (schedule: Schedule) => {
    setShowForm(false);
    setEditingSchedule(undefined);
    setListKey(k => k + 1);
    onSaved?.(schedule);
  };

  const handleScheduleSelect = (s: Schedule) => {
    setEditingSchedule(s);
    setShowForm(false);
  };

  return (
    <div>
      {(showForm || editingSchedule) ? (
        <Card>
          <CardHeader
            header={
              <Text weight="semibold">
                {editingSchedule ? 'Edit Schedule' : 'New Schedule'}
              </Text>
            }
          />
          <ScheduleForm
            jobId={jobId}
            workspaceId={workspaceId ?? ''}
            notebookId={notebookId}
            existingSchedule={editingSchedule}
            onSaved={handleSaved}
            onCancel={() => { setShowForm(false); setEditingSchedule(undefined); }}
            onFabricSync={onFabricSync}
          />
        </Card>
      ) : (
        <>
          {mode !== 'assign' && (
            <div style={{ padding: tokens.spacingVerticalS, display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                appearance="primary"
                size="small"
                icon={<CalendarRegular />}
                onClick={() => setShowForm(true)}
              >
                New Schedule
              </Button>
            </div>
          )}
          <ScheduleList
            key={listKey}
            workspaceId={showAllSchedules ? undefined : workspaceId}
            jobId={showAllSchedules ? undefined : jobId}
            onScheduleSelect={mode !== 'assign' ? handleScheduleSelect : undefined}
            assignMode={mode === 'assign'}
            newNotebookId={newNotebookId}
            onFabricSync={onFabricSync}
            onAssigned={schedule => {
              setListKey(k => k + 1);
              onAssigned?.(schedule);
            }}
          />
        </>
      )}
    </div>
  );
};
