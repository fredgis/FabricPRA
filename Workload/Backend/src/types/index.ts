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
}

export interface Execution {
  id: string;
  jobId: string;
  scheduleId?: string;
  notebookId?: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  summary?: Record<string, unknown>;
  error?: string;
  logs: string[];
  ttl?: number;
}

export interface AuditEntry {
  id: string;
  workspaceId: string;
  jobId?: string;
  action: string;
  actor: string;
  timestamp: string;
  details?: Record<string, unknown>;
}
