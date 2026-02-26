import { v4 as uuidv4 } from 'uuid';
import { Schedule, RecurrenceConfig } from '../types';
import { CosmosDbService } from './cosmos.service';
import { FabricApiService, FabricApiError } from './fabric-api.service';
import { logger } from './logger';

export class ScheduleService {
  private cosmosService: CosmosDbService;
  private fabricApiService: FabricApiService | null;

  constructor() {
    this.cosmosService = new CosmosDbService();
    try {
      this.fabricApiService = new FabricApiService();
    } catch {
      logger.warn('FabricApiService not configured — Fabric API scheduling integration disabled');
      this.fabricApiService = null;
    }
  }

  async createSchedule(data: {
    jobId?: string;
    workspaceId: string;
    notebookId?: string;
    description?: string;
    cronExpression: string;
    enabled?: boolean;
    recurrence?: RecurrenceConfig;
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
      recurrence: data.recurrence,
      createdAt: now,
      updatedAt: now,
    };

    // Sync with Fabric API when a notebook item ID is available
    if (this.fabricApiService && data.notebookId) {
      const recurrence: RecurrenceConfig = data.recurrence ?? {
        type: 'cron',
        cronExpression: data.cronExpression,
      };
      try {
        const fabricScheduleId = await this.fabricApiService.createSchedule(
          data.workspaceId,
          data.notebookId,
          recurrence,
          schedule.enabled,
        );
        schedule.fabricScheduleId = fabricScheduleId;
      } catch (err) {
        this.handleFabricError('createSchedule', err);
      }
    }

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
    updates: Partial<Pick<Schedule, 'cronExpression' | 'enabled' | 'description' | 'recurrence'>>,
  ): Promise<Schedule> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    if (updates.cronExpression !== undefined) schedule.cronExpression = updates.cronExpression;
    if (updates.enabled !== undefined) schedule.enabled = updates.enabled;
    if (updates.description !== undefined) schedule.description = updates.description;
    if (updates.recurrence !== undefined) schedule.recurrence = updates.recurrence;
    schedule.updatedAt = new Date().toISOString();

    // Sync with Fabric API when the schedule is linked to a Fabric item
    if (this.fabricApiService && schedule.notebookId && schedule.fabricScheduleId) {
      const recurrence: Partial<RecurrenceConfig> | undefined =
        updates.recurrence ??
        (updates.cronExpression
          ? { type: 'cron', cronExpression: updates.cronExpression }
          : undefined);
      try {
        await this.fabricApiService.updateSchedule(
          schedule.workspaceId,
          schedule.notebookId,
          schedule.fabricScheduleId,
          recurrence,
          updates.enabled,
        );
      } catch (err) {
        this.handleFabricError('updateSchedule', err);
      }
    }

    const updated = await this.cosmosService.updateSchedule(schedule);
    logger.info(`Updated schedule ${id}`);
    return updated;
  }

  async deleteSchedule(id: string): Promise<void> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    // Remove from Fabric first (best-effort — 404 means already gone)
    if (this.fabricApiService && schedule.notebookId && schedule.fabricScheduleId) {
      try {
        await this.fabricApiService.deleteSchedule(
          schedule.workspaceId,
          schedule.notebookId,
          schedule.fabricScheduleId,
        );
      } catch (err) {
        if (err instanceof FabricApiError && err.statusCode === 404) {
          logger.warn(`Fabric schedule ${schedule.fabricScheduleId} already deleted`);
        } else {
          this.handleFabricError('deleteSchedule', err);
        }
      }
    }

    await this.cosmosService.deleteSchedule(id, schedule.workspaceId);
    logger.info(`Deleted schedule ${id}`);
  }

  async assignSchedule(
    id: string,
    data: { notebookId: string; jobId?: string },
  ): Promise<Schedule> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    // Delete old Fabric schedule (best-effort — 404 means already gone)
    if (this.fabricApiService && schedule.notebookId && schedule.fabricScheduleId) {
      try {
        await this.fabricApiService.deleteSchedule(
          schedule.workspaceId,
          schedule.notebookId,
          schedule.fabricScheduleId,
        );
      } catch (err) {
        if (err instanceof FabricApiError && err.statusCode === 404) {
          logger.warn(`Fabric schedule ${schedule.fabricScheduleId} already deleted`);
        } else {
          this.handleFabricError('deleteSchedule', err);
        }
      }
    }

    // Update notebookId and optionally jobId
    schedule.notebookId = data.notebookId;
    if (data.jobId) schedule.jobId = data.jobId;
    schedule.fabricScheduleId = undefined;

    // Create new Fabric schedule on the new notebookId
    if (this.fabricApiService) {
      const recurrence: RecurrenceConfig = schedule.recurrence ?? {
        type: 'cron',
        cronExpression: schedule.cronExpression,
      };
      try {
        const fabricScheduleId = await this.fabricApiService.createSchedule(
          schedule.workspaceId,
          data.notebookId,
          recurrence,
          schedule.enabled,
        );
        schedule.fabricScheduleId = fabricScheduleId;
      } catch (err) {
        this.handleFabricError('createSchedule', err);
      }
    }

    schedule.updatedAt = new Date().toISOString();
    const updated = await this.cosmosService.updateSchedule(schedule);
    logger.info(`Assigned schedule ${id} to notebook ${data.notebookId}`);
    return updated;
  }

  async triggerSchedule(id: string): Promise<Schedule> {
    const schedule = await this.cosmosService.getScheduleById(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    // Trigger immediate run via Fabric API when available
    if (this.fabricApiService && schedule.notebookId) {
      try {
        await this.fabricApiService.triggerRunNow(schedule.workspaceId, schedule.notebookId);
      } catch (err) {
        this.handleFabricError('triggerRunNow', err);
      }
    }

    schedule.lastRunAt = new Date().toISOString();
    schedule.updatedAt = new Date().toISOString();

    const updated = await this.cosmosService.updateSchedule(schedule);
    logger.info(`Triggered schedule ${id}`);
    return updated;
  }

  // ── Error handling ────────────────────────────────────────────────────────

  private handleFabricError(operation: string, err: unknown): void {
    if (err instanceof FabricApiError) {
      if (err.statusCode === 429) {
        // Surface rate-limit errors so callers can back off
        throw err;
      }
      if (err.statusCode === 404) {
        logger.warn(`Fabric ${operation}: resource not found (${err.message})`);
        return;
      }
    }
    // Log and re-throw all other Fabric errors
    logger.error(`Fabric ${operation} error:`, err);
    throw err;
  }
}
