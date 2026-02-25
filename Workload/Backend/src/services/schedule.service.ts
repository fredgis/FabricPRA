import { v4 as uuidv4 } from 'uuid';
import { Schedule } from '../types';
import { CosmosDbService } from './cosmos.service';
import { logger } from './logger';

export class ScheduleService {
  private cosmosService: CosmosDbService;

  constructor() {
    this.cosmosService = new CosmosDbService();
  }

  async createSchedule(data: {
    jobId: string;
    workspaceId: string;
    notebookId?: string;
    description?: string;
    cronExpression: string;
    enabled?: boolean;
  }): Promise<Schedule> {
    const now = new Date().toISOString();
    const schedule: Schedule = {
      id: uuidv4(),
      jobId: data.jobId,
      workspaceId: data.workspaceId,
      notebookId: data.notebookId,
      description: data.description,
      cronExpression: data.cronExpression,
      enabled: data.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.cosmosService.createSchedule(schedule);
    logger.info(`Created schedule ${created.id} for job ${created.jobId}`);
    return created;
  }

  async listSchedules(workspaceId?: string): Promise<Schedule[]> {
    return this.cosmosService.listSchedules(workspaceId);
  }

  async getSchedule(id: string): Promise<Schedule | null> {
    return this.cosmosService.getScheduleById(id);
  }

  async updateSchedule(
    id: string,
    updates: Partial<Pick<Schedule, 'cronExpression' | 'enabled' | 'description'>>,
  ): Promise<Schedule> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    if (updates.cronExpression !== undefined) schedule.cronExpression = updates.cronExpression;
    if (updates.enabled !== undefined) schedule.enabled = updates.enabled;
    if (updates.description !== undefined) schedule.description = updates.description;
    schedule.updatedAt = new Date().toISOString();

    const updated = await this.cosmosService.updateSchedule(schedule);
    logger.info(`Updated schedule ${id}`);
    return updated;
  }

  async deleteSchedule(id: string): Promise<void> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }
    await this.cosmosService.deleteSchedule(id, schedule.workspaceId);
    logger.info(`Deleted schedule ${id}`);
  }

  async triggerSchedule(id: string): Promise<Schedule> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    schedule.lastRunAt = new Date().toISOString();
    schedule.updatedAt = new Date().toISOString();

    const updated = await this.cosmosService.updateSchedule(schedule);
    logger.info(`Triggered schedule ${id}`);
    return updated;
  }
}
