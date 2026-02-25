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

export type RecurrenceType = 'once' | 'daily' | 'weekly' | 'cron';

export interface RecurrenceConfig {
  type: RecurrenceType;
  cronExpression?: string;
  interval?: number;
  daysOfWeek?: string[];
  startDateTime?: string;
  endDateTime?: string;
  localTimeZoneId?: string;
}

export interface Schedule {
  id: string;
  jobId: string;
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
