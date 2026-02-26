export interface OneLakeDirectory {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  children?: OneLakeDirectory[];
}

export interface AzureStorageConfig {
  accountName: string;
  containerName: string;
  path: string;
  useManagedIdentity: boolean;
}

export interface CopyJob {
  id: string;
  workspaceId?: string;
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
  logs?: string[];
  callbackToken?: string;
  notebookItemId?: string;
  notebookName?: string;
}

export interface PRAZoneConfig {
  id: string;
  name: string;
  oneLakeZones: string[];
  destinationConfig: AzureStorageConfig;
  copyOptions?: {
    incremental?: boolean;
  };
}

export interface Execution {
  id: string;
  jobId: string;
  workspaceId?: string;
  scheduleId?: string;
  notebookId?: string;
  notebookName?: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  summary?: Record<string, unknown>;
  error?: string;
  logs: string[];
}

export interface DashboardStats {
  totalExecutions: number;
  successCount: number;
  failureCount: number;
  runningCount: number;
  successRate: number;
  avgDurationMs: number;
}

export type RecurrenceType = 'once' | 'daily' | 'weekly' | 'cron';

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
  linkedJob?: { id: string; status: string };
}

export interface RecurrenceConfig {
  type: RecurrenceType;
  cronExpression?: string;
  interval?: number;
  daysOfWeek?: string[];
  timeHour?: number;
  timeMinute?: number;
  startDateTime?: string;
  endDateTime?: string;
  localTimeZoneId?: string;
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
  recurrence?: RecurrenceConfig;
  fabricScheduleId?: string;
}
