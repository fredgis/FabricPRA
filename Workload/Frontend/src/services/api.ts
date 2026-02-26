import axios from 'axios';
import { CopyJob, OneLakeDirectory, AzureStorageConfig, Execution, DashboardStats, Schedule, RecurrenceConfig, NotebookWithSchedules } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'https://pra-zone-backend.azurewebsites.net/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const apiService = {
  // OneLake operations
  async getOneLakeDirectories(path: string = '/'): Promise<OneLakeDirectory[]> {
    const response = await api.get(`/onelake/directories`, { params: { path } });
    return response.data;
  },

  // Job operations
  async createJob(sourcePaths: string[], destination: AzureStorageConfig, workspaceId?: string): Promise<CopyJob> {
    const response = await api.post('/jobs', { sourcePaths, destination, workspaceId });
    return response.data;
  },

  async getJobs(): Promise<CopyJob[]> {
    const response = await api.get('/jobs');
    return response.data;
  },

  async getJob(id: string): Promise<CopyJob> {
    const response = await api.get(`/jobs/${id}`);
    return response.data;
  },

  async retryJob(id: string): Promise<CopyJob> {
    const response = await api.post(`/jobs/${id}/retry`);
    return response.data;
  },

  async updateJob(id: string, data: { notebookItemId?: string | null; notebookName?: string | null }): Promise<CopyJob> {
    const response = await api.patch(`/jobs/${id}`, data);
    return response.data;
  },

  // Execution operations
  async getExecutions(params?: {
    status?: string;
    jobId?: string;
    workspaceId?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Execution[]; total: number }> {
    const response = await api.get('/executions', { params });
    return response.data;
  },

  async getExecution(id: string): Promise<Execution> {
    const response = await api.get(`/executions/${id}`);
    return response.data;
  },

  async getExecutionLogs(id: string): Promise<{ executionId: string; logs: string[] }> {
    const response = await api.get(`/executions/${id}/logs`);
    return response.data;
  },

  // Dashboard stats
  async getDashboardStats(workspaceId?: string): Promise<DashboardStats> {
    const response = await api.get('/dashboard/stats', {
      params: workspaceId ? { workspaceId } : undefined,
    });
    return response.data;
  },

  // Schedule operations
  async getSchedules(workspaceId?: string): Promise<Schedule[]> {
    const response = await api.get('/schedules', { params: workspaceId ? { workspaceId } : undefined });
    return response.data;
  },

  async createSchedule(data: {
    jobId?: string;
    workspaceId: string;
    notebookId?: string;
    description?: string;
    cronExpression: string;
    enabled: boolean;
    recurrence?: RecurrenceConfig;
  }): Promise<Schedule> {
    const response = await api.post('/schedules', data);
    return response.data;
  },

  async updateSchedule(id: string, data: {
    cronExpression?: string;
    enabled?: boolean;
    description?: string;
    recurrence?: RecurrenceConfig;
  }): Promise<Schedule> {
    const response = await api.patch(`/schedules/${id}`, data);
    return response.data;
  },

  async deleteSchedule(id: string): Promise<void> {
    await api.delete(`/schedules/${id}`);
  },

  async assignSchedule(id: string, data: { notebookId: string; jobId?: string }): Promise<Schedule> {
    const response = await api.patch(`/schedules/${id}/assign`, data);
    return response.data;
  },

  async triggerSchedule(id: string): Promise<Schedule> {
    const response = await api.post(`/schedules/${id}/trigger`);
    return response.data;
  },

  // Notebook operations
  async getNotebooks(workspaceId: string): Promise<{ notebooks: NotebookWithSchedules[] }> {
    const response = await api.get('/notebooks', { params: { workspaceId } });
    return response.data;
  },

  async createNotebookSchedule(
    workspaceId: string,
    notebookId: string,
    data: { recurrence: RecurrenceConfig; enabled?: boolean },
  ): Promise<{ id: string }> {
    const response = await api.post(`/notebooks/${workspaceId}/${notebookId}/schedules`, data);
    return response.data;
  },

  async updateNotebookSchedule(
    workspaceId: string,
    notebookId: string,
    scheduleId: string,
    data: { recurrence?: Partial<RecurrenceConfig>; enabled?: boolean },
  ): Promise<{ id: string; updated: boolean }> {
    const response = await api.patch(`/notebooks/${workspaceId}/${notebookId}/schedules/${scheduleId}`, data);
    return response.data;
  },

  async deleteNotebookSchedule(
    workspaceId: string,
    notebookId: string,
    scheduleId: string,
  ): Promise<void> {
    await api.delete(`/notebooks/${workspaceId}/${notebookId}/schedules/${scheduleId}`);
  },

  async triggerNotebook(workspaceId: string, notebookId: string): Promise<{ jobInstanceId: string }> {
    const response = await api.post(`/notebooks/${workspaceId}/${notebookId}/run`);
    return response.data;
  },
};
