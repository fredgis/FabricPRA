import axios from 'axios';
import { CopyJob, OneLakeDirectory, AzureStorageConfig, Execution, DashboardStats, Schedule } from '../types';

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
};
