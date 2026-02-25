import axios from 'axios';
import { CopyJob, OneLakeDirectory, AzureStorageConfig } from '../types';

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
};
