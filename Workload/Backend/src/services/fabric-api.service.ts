import { ClientSecretCredential } from '@azure/identity';
import { RecurrenceConfig, FabricNotebookItem, FabricSchedule } from '../types';
import { logger } from './logger';

const FABRIC_API_BASE_URL = process.env.FABRIC_API_BASE_URL || 'https://api.fabric.microsoft.com/v1';
const FABRIC_SCOPE = 'https://api.fabric.microsoft.com/.default';

// ── Days of week mapping ─────────────────────────────────────────────────────

const DOW_MAP: Record<string, string> = {
  '0': 'Sunday',
  '1': 'Monday',
  '2': 'Tuesday',
  '3': 'Wednesday',
  '4': 'Thursday',
  '5': 'Friday',
  '6': 'Saturday',
  '7': 'Sunday',
};

// ── Error class ──────────────────────────────────────────────────────────────

export class FabricApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'FabricApiError';
  }
}

// ── Fabric schedule payload types ────────────────────────────────────────────

interface FabricRecurrencePattern {
  type: 'Daily' | 'Weekly';
  interval: number;
  daysOfWeek?: string[];
}

interface FabricScheduleConfiguration {
  startDateTime: string;
  endDateTime?: string;
  localTimeZoneId: string;
  recurrencePattern: FabricRecurrencePattern;
}

interface FabricSchedulePayload {
  configuration: FabricScheduleConfiguration;
  enabled: boolean;
}

interface FabricCreateScheduleResponse {
  id: string;
  [key: string]: unknown;
}

interface FabricTriggerResponse {
  id: string;
  [key: string]: unknown;
}

export interface FabricJobInstance {
  id: string;
  itemId: string;
  jobType: string;
  invokeType: string;
  /** Status reported by the Fabric API, e.g. 'NotStarted' | 'InProgress' | 'Completed' | 'Failed' | 'Cancelled'. */
  status: string;
  startTimeUtc?: string;
  endTimeUtc?: string;
  failureReason?: { errorCode?: string; message?: string } | null;
}

interface FabricJobInstancesResponse {
  value: FabricJobInstance[];
  continuationToken?: string | null;
  continuationUri?: string | null;
}

// ── Service ──────────────────────────────────────────────────────────────────

export class FabricApiService {
  private credential: ClientSecretCredential;

  constructor() {
    const tenantId = process.env.FABRIC_TENANT_ID;
    const clientId = process.env.FABRIC_CLIENT_ID;
    const clientSecret = process.env.FABRIC_CLIENT_SECRET;

    if (!tenantId || !clientId || !clientSecret) {
      throw new Error(
        'FABRIC_TENANT_ID, FABRIC_CLIENT_ID, and FABRIC_CLIENT_SECRET environment variables are required',
      );
    }

    this.credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
  }

  // ── Authentication ────────────────────────────────────────────────────────

  private async getAccessToken(): Promise<string> {
    const tokenResponse = await this.credential.getToken(FABRIC_SCOPE);
    return tokenResponse.token;
  }

  // ── HTTP helper ───────────────────────────────────────────────────────────

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.getAccessToken();
    const url = `${FABRIC_API_BASE_URL}${path}`;

    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After') ?? '60';
        throw new FabricApiError(
          `Fabric API rate limit exceeded. Retry after ${retryAfter}s`,
          429,
        );
      }
      if (response.status === 404) {
        throw new FabricApiError('Fabric resource not found (item may have been deleted)', 404);
      }
      const errorBody = await response.text().catch(() => '');
      throw new FabricApiError(
        `Fabric API error ${response.status}: ${errorBody}`,
        response.status,
      );
    }

    // 204 No Content — no body to parse
    if (response.status === 204) {
      return undefined as T;
    }

    return response.json() as Promise<T>;
  }

  // ── Recurrence mapping ────────────────────────────────────────────────────

  /**
   * Maps a frontend RecurrenceConfig (cron / daily / weekly) to the Fabric
   * REST API schedule configuration payload.
   */
  mapRecurrenceToFabric(
    recurrence: RecurrenceConfig,
    enabled = true,
  ): FabricSchedulePayload {
    const localTimeZoneId = recurrence.localTimeZoneId ?? 'UTC';
    const startDateTime = recurrence.startDateTime ?? new Date().toISOString().slice(0, 19);
    const endDateTime = recurrence.endDateTime;

    let pattern: FabricRecurrencePattern;

    if (recurrence.type === 'daily') {
      pattern = {
        type: 'Daily',
        interval: recurrence.interval ?? 1,
      };
    } else if (recurrence.type === 'weekly') {
      pattern = {
        type: 'Weekly',
        interval: recurrence.interval ?? 1,
        daysOfWeek: recurrence.daysOfWeek ?? ['Monday'],
      };
    } else {
      // 'cron' — parse the expression and map to the closest Fabric type
      pattern = this.parseCronToFabricPattern(recurrence.cronExpression ?? '0 9 * * *');
    }

    const configuration: FabricScheduleConfiguration = {
      startDateTime,
      localTimeZoneId,
      recurrencePattern: pattern,
    };
    if (endDateTime) {
      configuration.endDateTime = endDateTime;
    }

    return { configuration, enabled };
  }

  /**
   * Parses a standard 5-field cron expression and returns the closest Fabric
   * recurrence pattern.
   *
   * Supported patterns:
   *   `MIN HOUR * * *`          → Daily (at that hour:min)
   *   `MIN HOUR * * DOW`        → Weekly (on that day)
   *   `MIN HOUR * * DOW1,DOW2`  → Weekly (on multiple days)
   *
   * All other patterns default to Daily with interval 1.
   */
  parseCronToFabricPattern(cronExpression: string): FabricRecurrencePattern {
    const parts = cronExpression.trim().split(/\s+/);
    if (parts.length !== 5) {
      logger.warn(`Unsupported cron expression "${cronExpression}", defaulting to Daily`);
      return { type: 'Daily', interval: 1 };
    }

    const [, , dayOfMonth, month, dayOfWeek] = parts;

    const isEveryDay = dayOfMonth === '*' && month === '*';
    const isSpecificDow = dayOfWeek !== '*' && dayOfWeek !== '?';

    if (isEveryDay && isSpecificDow) {
      // Weekly schedule
      const days = dayOfWeek
        .split(',')
        .map((d) => DOW_MAP[d.trim()])
        .filter(Boolean);

      return {
        type: 'Weekly',
        interval: 1,
        daysOfWeek: days.length > 0 ? days : ['Monday'],
      };
    }

    // Default: Daily
    return { type: 'Daily', interval: 1 };
  }

  // ── Fabric API methods ────────────────────────────────────────────────────

  /**
   * Creates a schedule for a Fabric notebook item.
   * Returns the Fabric-assigned schedule ID.
   */
  async createSchedule(
    workspaceId: string,
    itemId: string,
    recurrence: RecurrenceConfig,
    enabled = true,
  ): Promise<string> {
    const payload = this.mapRecurrenceToFabric(recurrence, enabled);
    const path = `/workspaces/${workspaceId}/items/${itemId}/schedules`;
    logger.info(`Creating Fabric schedule for item ${itemId} in workspace ${workspaceId}`);

    const result = await this.request<FabricCreateScheduleResponse>('POST', path, payload);
    logger.info(`Fabric schedule created: ${result.id}`);
    return result.id;
  }

  /**
   * Updates an existing Fabric schedule.
   */
  async updateSchedule(
    workspaceId: string,
    itemId: string,
    fabricScheduleId: string,
    recurrence?: Partial<RecurrenceConfig>,
    enabled?: boolean,
  ): Promise<void> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/schedules/${fabricScheduleId}`;
    const payload: Partial<FabricSchedulePayload> = {};

    if (recurrence && Object.keys(recurrence).length > 0) {
      const full = this.mapRecurrenceToFabric(
        recurrence as RecurrenceConfig,
        enabled ?? true,
      );
      payload.configuration = full.configuration;
    }
    if (enabled !== undefined) {
      payload.enabled = enabled;
    }

    logger.info(`Updating Fabric schedule ${fabricScheduleId} for item ${itemId}`);
    await this.request<void>('PATCH', path, payload);
    logger.info(`Fabric schedule ${fabricScheduleId} updated`);
  }

  /**
   * Deletes a Fabric schedule.
   */
  async deleteSchedule(
    workspaceId: string,
    itemId: string,
    fabricScheduleId: string,
  ): Promise<void> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/schedules/${fabricScheduleId}`;
    logger.info(`Deleting Fabric schedule ${fabricScheduleId} for item ${itemId}`);
    await this.request<void>('DELETE', path);
    logger.info(`Fabric schedule ${fabricScheduleId} deleted`);
  }

  /**
   * Triggers an immediate RunNotebook job instance on a Fabric item.
   * Returns the Fabric job instance ID.
   */
  async triggerRunNow(workspaceId: string, itemId: string): Promise<string> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/instances?jobType=RunNotebook`;
    logger.info(`Triggering RunNotebook for item ${itemId} in workspace ${workspaceId}`);
    const result = await this.request<FabricTriggerResponse>('POST', path, {});
    logger.info(`Fabric RunNotebook triggered: ${result.id}`);
    return result.id;
  }

  /**
   * Lists job instances for a Fabric notebook item.
   * Used by SyncService to reconcile execution statuses.
   */
  async listJobInstances(workspaceId: string, itemId: string): Promise<FabricJobInstance[]> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/instances`;
    logger.info(`Listing job instances for item ${itemId} in workspace ${workspaceId}`);
    const result = await this.request<FabricJobInstancesResponse>('GET', path);
    return result.value ?? [];
  }

  /**
   * Lists items of a given type in a Fabric workspace.
   * Defaults to type='Notebook'.
   */
  async listWorkspaceItems(
    workspaceId: string,
    type = 'Notebook',
  ): Promise<FabricNotebookItem[]> {
    const path = `/workspaces/${workspaceId}/items?type=${encodeURIComponent(type)}`;
    logger.info(`Listing workspace items of type ${type} in workspace ${workspaceId}`);
    const result = await this.request<{ value: FabricNotebookItem[] }>('GET', path);
    return result.value ?? [];
  }

  /**
   * Lists the Fabric schedules associated with a specific item.
   */
  async listItemSchedules(workspaceId: string, itemId: string): Promise<FabricSchedule[]> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/schedules`;
    logger.info(`Listing schedules for item ${itemId} in workspace ${workspaceId}`);
    const result = await this.request<{ value: FabricSchedule[] }>('GET', path);
    return result.value ?? [];
  }
}
