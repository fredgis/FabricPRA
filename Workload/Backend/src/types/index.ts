export interface OneLakeDirectory {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  children?: OneLakeDirectory[];
}

export type RecurrenceType = 'once' | 'cron' | 'daily' | 'weekly';

export interface RecurrenceConfig {
  /** Recurrence type: 'once' (single run), 'cron' (raw cron expression), 'daily', or 'weekly'. */
  type: RecurrenceType;
  /** Used when type='cron'. Standard 5-field cron expression, e.g. '0 9 * * 1'. */
  cronExpression?: string;
  /** Used when type='daily' or 'weekly'. Interval between occurrences (default: 1). */
  interval?: number;
  /** Used when type='weekly'. Days of week, e.g. ['Monday', 'Friday']. */
  daysOfWeek?: string[];
  /** ISO 8601 datetime for first run, e.g. '2024-06-01T09:00:00'. */
  startDateTime?: string;
  /** ISO 8601 datetime for last run (optional). */
  endDateTime?: string;
  /** IANA timezone id, e.g. 'UTC' or 'Europe/Paris' (default: 'UTC'). */
  localTimeZoneId?: string;
}

export interface AzureStorageConfig {
  accountName: string;
  containerName: string;
  path: string;
  useManagedIdentity: boolean;
}

export interface CopyJob {
  id: string;
  workspaceId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  sourcePaths: string[];
  destination: AzureStorageConfig;
  progress: {
    totalFiles: number;
    copiedFiles: number;
    totalBytes: number;
    copiedBytes: number;
  };
  createdAt: string;
  updatedAt: string;
  error?: string;
  logs: string[];
  callbackToken?: string;
  /** Fabric notebook item ID linked to this job, stored during deployment. */
  notebookItemId?: string;
  /** Display name of the notebook in Fabric. */
  notebookName?: string;
}

export interface Schedule {
  id: string;
  jobId?: string;
  workspaceId: string;
  notebookId?: string;
  description?: string;
  cronExpression: string;
  enabled: boolean;
  lastRunAt?: string;
  nextRunAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Recurrence configuration for Fabric API mapping. */
  recurrence?: RecurrenceConfig;
  /** Schedule ID returned by the Fabric REST API (bidirectional link). */
  fabricScheduleId?: string;
}

export interface Execution {
  id: string;
  _etag?: string;
  planId?: string;
  notebookName?: string;
  origin?: 'callback' | 'fabric' | 'scheduled' | 'external';
  integrity?: 'unverified' | 'partial' | 'verified' | 'failed';
  jobId: string;
  workspaceId?: string;
  scheduleId?: string;
  notebookId?: string;
  /** Fabric job instance ID (returned by the Fabric trigger API). Used by SyncService for reconciliation. */
  fabricJobInstanceId?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown';
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  summary?: Record<string, unknown>;
  error?: string;
  logs: string[];
  ttl?: number;
}

export type { ExecutionQuery, OperationFailure } from '../../../contracts';

export interface AuditEntry {
  id: string;
  workspaceId: string;
  jobId?: string;
  action: string;
  actor: string;
  timestamp: string;
  details?: Record<string, unknown>;
}

// ── Fabric Notebook / Schedule listing types ─────────────────────────────────

export interface FabricNotebookItem {
  id: string;
  displayName: string;
  description?: string;
  type: string;
  workspaceId: string;
}

export interface FabricSchedule {
  id: string;
  enabled: boolean;
  configuration?: Record<string, unknown>;
  nextRunTime?: string;
}

export interface NotebookWithSchedules {
  notebookId: string;
  displayName: string;
  fabricSchedules: FabricSchedule[];
  linkedJob?: Pick<CopyJob, 'id' | 'status'>;
}
