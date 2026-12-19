import { ClientSecretCredential, DefaultAzureCredential } from '@azure/identity';
import { RecurrenceConfig, FabricNotebookItem, FabricSchedule } from '../types';
import { logger } from './logger';

const FABRIC_API_BASE_URL = process.env.FABRIC_API_BASE_URL || 'https://api.fabric.microsoft.com/v1';
const FABRIC_SCOPE = 'https://api.fabric.microsoft.com/.default';

// ── Error class ──────────────────────────────────────────────────────────────

export class FabricApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'FabricApiError';
  }
}

// ── Fabric schedule payload types ────────────────────────────────────────────
// See https://learn.microsoft.com/en-us/rest/api/fabric/core/job-scheduler/create-item-schedule

interface FabricDailyConfig {
  type: 'Daily';
  startDateTime: string;
  endDateTime?: string;
  localTimeZoneId: string;
  times: string[]; // ["10:00", "14:30"]
}

interface FabricWeeklyConfig {
  type: 'Weekly';
  startDateTime: string;
  endDateTime?: string;
  localTimeZoneId: string;
  times: string[];
  daysOfWeek: string[]; // ["Monday", "Wednesday"]
}

interface FabricCronConfig {
  type: 'Cron';
  startDateTime: string;
  endDateTime?: string;
  localTimeZoneId: string;
  interval: number; // minutes (1–5270400)
}

type FabricScheduleConfiguration = FabricDailyConfig | FabricWeeklyConfig | FabricCronConfig;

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
  exitValue?: string;
  properties?: { exitValue?: string };
  failureReason?: { errorCode?: string; message?: string } | null;
}

interface FabricJobInstancesResponse {
  value: FabricJobInstance[];
  continuationToken?: string | null;
  continuationUri?: string | null;
}

// ── Service ──────────────────────────────────────────────────────────────────

export class FabricApiService {
  private credential: ClientSecretCredential | DefaultAzureCredential;

  constructor() {
    if (process.env.FABRIC_IDENTITY === 'entra') {
      this.credential = new DefaultAzureCredential();
      return;
    }
    const tenantId = process.env.FABRIC_TENANT_ID;
    const clientId = process.env.FABRIC_CLIENT_ID;
    const clientSecret = process.env.FABRIC_CLIENT_SECRET;

    if (!tenantId || !clientId || !clientSecret) {
      throw new Error(
        'FABRIC_TENANT_ID, FABRIC_CLIENT_ID, and FABRIC_CLIENT_SECRET environment variables are required'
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
    const url = new URL(`${FABRIC_API_BASE_URL}${path}`);
    if (url.origin !== 'https://api.fabric.microsoft.com' || !url.pathname.startsWith('/v1/'))
      throw new Error('Unexpected Fabric API origin');

    const response = await fetch(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'x-ms-fabric-skill': 'search-consumption-cli',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After') ?? '60';
        throw new FabricApiError(
          `Fabric API rate limit exceeded. Retry after ${retryAfter}s`,
          429,
          Math.max(1, Number(retryAfter) || 60) * 1000
        );
      }
      if (response.status === 404) {
        throw new FabricApiError('Fabric resource not found (item may have been deleted)', 404);
      }
      throw new FabricApiError(`Fabric API error ${response.status}`, response.status);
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
  mapRecurrenceToFabric(recurrence: RecurrenceConfig, enabled = true): FabricSchedulePayload {
    const localTimeZoneId = recurrence.localTimeZoneId ?? 'UTC';
    const startDateTime = recurrence.startDateTime ?? new Date().toISOString().slice(0, 19);
    const endDateTime = recurrence.endDateTime;

    // Extract time from startDateTime or cron, default to "09:00"
    const timeStr = this.extractTimeStr(recurrence);

    let configuration: FabricScheduleConfiguration;

    if (recurrence.type === 'daily' || recurrence.type === 'once') {
      configuration = {
        type: 'Daily',
        startDateTime,
        localTimeZoneId,
        times: [timeStr],
      };
      if (endDateTime) configuration.endDateTime = endDateTime;
    } else if (recurrence.type === 'weekly') {
      configuration = {
        type: 'Weekly',
        startDateTime,
        localTimeZoneId,
        times: [timeStr],
        daysOfWeek: recurrence.daysOfWeek ?? ['Monday'],
      };
      if (endDateTime) configuration.endDateTime = endDateTime;
    } else {
      // 'cron' — use Cron type with interval in minutes
      const interval = recurrence.interval ?? 1440; // default daily
      configuration = {
        type: 'Cron',
        startDateTime,
        localTimeZoneId,
        interval,
      };
      if (endDateTime) configuration.endDateTime = endDateTime;
    }

    return { configuration, enabled };
  }

  /**
   * Extracts a time string ("HH:mm") from recurrence config or cron expression.
   */
  private extractTimeStr(recurrence: RecurrenceConfig): string {
    // If startDateTime contains a time part, use it
    if (recurrence.startDateTime && recurrence.startDateTime.includes('T')) {
      const timePart = recurrence.startDateTime.split('T')[1];
      if (timePart) return timePart.slice(0, 5);
    }
    // Try to parse from cron expression
    if (recurrence.cronExpression) {
      const parts = recurrence.cronExpression.trim().split(/\s+/);
      if (parts.length >= 2) {
        const min = parseInt(parts[0], 10);
        const hour = parseInt(parts[1], 10);
        if (!isNaN(min) && !isNaN(hour)) {
          return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
        }
      }
    }
    return '09:00';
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
    enabled = true
  ): Promise<string> {
    const payload = this.mapRecurrenceToFabric(recurrence, enabled);
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/RunNotebook/schedules`;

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
    enabled?: boolean
  ): Promise<void> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/RunNotebook/schedules/${fabricScheduleId}`;
    const payload: Partial<FabricSchedulePayload> = {};

    if (recurrence && Object.keys(recurrence).length > 0) {
      const full = this.mapRecurrenceToFabric(recurrence as RecurrenceConfig, enabled ?? true);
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
  async deleteSchedule(workspaceId: string, itemId: string, fabricScheduleId: string): Promise<void> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/RunNotebook/schedules/${fabricScheduleId}`;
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
  async listJobInstances(
    workspaceId: string,
    itemId: string,
    onPage?: (items: FabricJobInstance[], next?: string) => Promise<void>,
    cursor?: string
  ): Promise<FabricJobInstance[]> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/instances`;
    const all: FabricJobInstance[] = [];
    const seen = new Set<string>();
    do {
      if (cursor && seen.has(cursor)) throw new FabricApiError('Repeated job continuation', 502);
      if (cursor) seen.add(cursor);
      const result = await this.request<FabricJobInstancesResponse>(
        'GET',
        path + (cursor ? '?continuationToken=' + encodeURIComponent(cursor) : '')
      );
      if (!Array.isArray(result.value)) throw new FabricApiError('Missing job list', 502);
      cursor = result.continuationToken ?? undefined;
      if (onPage) await onPage(result.value, cursor);
      else all.push(...result.value);
    } while (cursor);
    return all;
  }

  async jobDetail(workspaceId: string, itemId: string, instance: string) {
    return this.request<FabricJobInstance>(
      'GET',
      `/workspaces/${workspaceId}/notebooks/${itemId}/jobs/execute/instances/${encodeURIComponent(instance)}?beta=true`
    );
  }

  /**
   * Lists items of a given type in a Fabric workspace.
   * Defaults to type='Notebook'.
   */
  async listWorkspaceItems(workspaceId: string, type = 'Notebook'): Promise<FabricNotebookItem[]> {
    const path = `/workspaces/${workspaceId}/items?type=${encodeURIComponent(type)}&recursive=true`;
    const all: FabricNotebookItem[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      if (cursor && seen.has(cursor)) throw new FabricApiError('Repeated item continuation', 502);
      if (cursor) seen.add(cursor);
      const page: { value: FabricNotebookItem[]; continuationToken?: string } = await this.request(
        'GET',
        path + (cursor ? '&continuationToken=' + encodeURIComponent(cursor) : '')
      );
      all.push(...page.value);
      cursor = page.continuationToken;
    } while (cursor);
    return all;
  }

  /**
   * Lists the Fabric schedules associated with a specific item.
   */
  async listItemSchedules(workspaceId: string, itemId: string): Promise<FabricSchedule[]> {
    const path = `/workspaces/${workspaceId}/items/${itemId}/jobs/RunNotebook/schedules`;
    const result = await this.request<{ value: FabricSchedule[] }>('GET', path);
    return result.value ?? [];
  }
}
