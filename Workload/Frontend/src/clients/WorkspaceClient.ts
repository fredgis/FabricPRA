import { WorkloadClientAPI } from '@ms-fabric/workload-client';
import { FabricClient } from './FabricClient';

export interface Workspace {
  id: string;
  displayName: string;
  description?: string;
  type: string;
  capacityId?: string;
}

export interface Item {
  id: string;
  displayName: string;
  description?: string;
  type: string;
  workspaceId: string;
}

export interface CreateItemResponse {
  id: string;
  displayName: string;
  type: string;
  workspaceId: string;
}

/**
 * Client for Fabric Workspace and Item operations
 */
export class WorkspaceClient extends FabricClient {
  constructor(workloadClient: WorkloadClientAPI) {
    super(workloadClient, 'https://api.fabric.microsoft.com/Workspace.Read.All https://api.fabric.microsoft.com/Item.ReadWrite.All https://api.fabric.microsoft.com/Notebook.ReadWrite.All https://api.fabric.microsoft.com/Item.Execute.All');
  }

  /**
   * Get all workspaces the user has access to
   */
  async getAllWorkspaces(): Promise<Workspace[]> {
    return this.getAllPages<Workspace>('/workspaces');
  }

  /**
   * Get a specific workspace
   */
  async getWorkspace(workspaceId: string): Promise<Workspace> {
    return this.get<Workspace>(`/workspaces/${workspaceId}`);
  }

  /**
   * Get all items in a workspace
   */
  async getWorkspaceItems(workspaceId: string, type?: string): Promise<Item[]> {
    let endpoint = `/workspaces/${workspaceId}/items`;
    if (type) {
      endpoint += `?type=${encodeURIComponent(type)}`;
    }
    return this.getAllPages<Item>(endpoint);
  }

  /**
   * Get lakehouses in a workspace
   */
  async getLakehouses(workspaceId: string): Promise<Item[]> {
    return this.getWorkspaceItems(workspaceId, 'Lakehouse');
  }

  /**
   * Check whether a Fabric item still exists (returns false on 404).
   */
  async checkItemExists(workspaceId: string, itemId: string): Promise<boolean> {
    try {
      const token = await this.getAccessToken();
      const resp = await fetch(`${this.baseUrl}/workspaces/${workspaceId}/items/${itemId}`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${token.token}` },
      });
      return resp.ok; // 200 → exists, 404 → not found
    } catch {
      return false;
    }
  }

  /**
   * Create a notebook in a workspace
   * The notebook content should be base64 encoded .ipynb format
   */
  async createNotebook(workspaceId: string, displayName: string, notebookContent: string | { title: string; code: string }[]): Promise<CreateItemResponse> {
    // Build cells array
    let cells: any[];
    if (typeof notebookContent === 'string') {
      // Legacy: single string → single cell
      const sourceLines = notebookContent.split('\n').map(line => line + '\n');
      cells = [{
        cell_type: 'code',
        source: sourceLines,
        metadata: {},
        outputs: [],
        execution_count: null
      }];
    } else {
      // Multi-cell: array of { title, code }
      cells = notebookContent.map((cell) => ({
        cell_type: 'code',
        source: cell.code.split('\n').map(line => line + '\n'),
        metadata: { name: cell.title },
        outputs: [],
        execution_count: null
      }));
    }

    const notebook = {
      cells,
      metadata: {
        kernelspec: {
          display_name: 'Python 3',
          language: 'python',
          name: 'python3'
        },
        language_info: {
          name: 'python',
          version: '3.10'
        }
      },
      nbformat: 4,
      nbformat_minor: 5
    };

    // Base64 encode the notebook
    const notebookJson = JSON.stringify(notebook);
    const base64Content = btoa(unescape(encodeURIComponent(notebookJson)));

    const payload = {
      displayName,
      type: 'Notebook',
      definition: {
        format: 'ipynb',
        parts: [
          {
            path: 'notebook-content.ipynb',
            payload: base64Content,
            payloadType: 'InlineBase64'
          }
        ]
      }
    };

    console.log(`Creating notebook ${displayName} in workspace ${workspaceId}`);
    
    const result = await this.post<CreateItemResponse>(`/workspaces/${workspaceId}/items`, payload);
    console.log('Create result:', result);
    
    // If we got the item directly (201 Created), return it
    if (result.id && result.displayName) {
      return result;
    }
    
    // 202 Accepted — try polling if Location header is available
    if ((result as any).status === 'accepted') {
      const locationUrl = (result as any).location as string | null;
      
      if (locationUrl) {
        for (let i = 0; i < 15; i++) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          try {
            const token = await this.getAccessToken();
            const pollResponse = await fetch(locationUrl, {
              method: 'GET',
              headers: { 'Authorization': `Bearer ${token.token}` }
            });
            if (pollResponse.status === 200) {
              const data = await pollResponse.json();
              // Check if this is the item itself or an operation status
              if (data.displayName && data.id) {
                console.log('Notebook created (from poll):', data);
                return data as CreateItemResponse;
              }
              // Operation completed — try /result endpoint for the actual item
              try {
                const resultResponse = await fetch(locationUrl + '/result', {
                  method: 'GET',
                  headers: { 'Authorization': `Bearer ${token.token}` }
                });
                if (resultResponse.ok) {
                  const item = await resultResponse.json();
                  if (item.id) {
                    console.log('Notebook created (from /result):', item);
                    return item as CreateItemResponse;
                  }
                }
              } catch { /* fall through to name lookup */ }
              break; // Operation done, fall through
            }
            if (pollResponse.status === 202) {
              console.log('Still creating notebook, waiting...');
              continue;
            }
            break; // Unexpected status, fall through
          } catch (pollErr) {
            console.warn('Poll error:', pollErr);
          }
        }
      } else {
        // No Location header (CORS may not expose it) — wait before fallback
        console.log('No Location header, waiting 5s before fallback lookup...');
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
    
    // Fallback: find the notebook by name in workspace items
    console.log('Falling back to name lookup for notebook:', displayName);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const items = await this.getWorkspaceItems(workspaceId, 'Notebook');
        const found = items.find(i => i.displayName === displayName);
        if (found) {
          console.log('Notebook found by name:', found);
          return found as unknown as CreateItemResponse;
        }
      } catch { /* ignore */ }
      // Wait before retrying
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    
    console.warn('Could not resolve notebook ID — returning raw result');
    return result;
  }

  /**
   * Trigger an immediate run of a notebook via Fabric Jobs API
   */
  async runNotebook(workspaceId: string, notebookItemId: string): Promise<void> {
    const endpoint = `/workspaces/${workspaceId}/items/${notebookItemId}/jobs/instances?jobType=RunNotebook`;
    console.log(`Triggering RunNotebook for item ${notebookItemId} in workspace ${workspaceId}`);
    await this.post(endpoint, {});
  }

  /**
   * Create a schedule on a notebook item via Fabric REST API.
   * Uses the user's delegated token (no Service Principal needed).
   */
  async createItemSchedule(
    workspaceId: string,
    notebookItemId: string,
    config: {
      type: 'daily' | 'weekly' | 'cron';
      enabled?: boolean;
      timeHour?: number;
      timeMinute?: number;
      daysOfWeek?: string[];
      cronExpression?: string;
    }
  ): Promise<string> {
    const now = new Date();
    const startDateTime = now.toISOString().slice(0, 19);
    
    // Build time string (HH:mm)
    const hour = config.timeHour ?? now.getHours();
    const minute = config.timeMinute ?? 0;
    const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

    // endDateTime is required by Fabric — default to 1 year from now
    const endDate = new Date(now);
    endDate.setFullYear(endDate.getFullYear() + 1);
    const endDateTime = endDate.toISOString().slice(0, 19);

    let configuration: Record<string, unknown>;

    if (config.type === 'daily') {
      configuration = {
        type: 'Daily',
        startDateTime,
        endDateTime,
        localTimeZoneId: 'UTC',
        times: [timeStr],
      };
    } else if (config.type === 'weekly') {
      const days = config.daysOfWeek ?? ['Monday'];
      configuration = {
        type: 'Weekly',
        startDateTime,
        endDateTime,
        localTimeZoneId: 'UTC',
        times: [timeStr],
        daysOfWeek: days,
      };
    } else {
      // cron → use Cron type with interval in minutes (default 1440 = daily)
      configuration = {
        type: 'Cron',
        startDateTime,
        endDateTime,
        localTimeZoneId: 'UTC',
        interval: 1440,
      };
    }

    const payload = {
      enabled: config.enabled ?? true,
      configuration,
    };

    // Direct fetch with full debug logging
    const url = `${this.baseUrl}/workspaces/${workspaceId}/items/${notebookItemId}/jobs/RunNotebook/schedules`;
    console.log(`🔵 [Schedule API] POST ${url}`);
    console.log(`🔵 [Schedule API] Payload:`, JSON.stringify(payload, null, 2));

    const token = await this.getAccessToken();
    console.log(`🔵 [Schedule API] Token acquired (length=${token.token.length})`);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const responseText = await response.text();
    console.log(`🔵 [Schedule API] Response: ${response.status} ${response.statusText}`);
    console.log(`🔵 [Schedule API] Body:`, responseText);

    if (!response.ok) {
      throw new Error(`Schedule API failed: ${response.status} ${response.statusText} — ${responseText}`);
    }

    let result: any;
    try {
      result = JSON.parse(responseText);
    } catch {
      result = { raw: responseText };
    }

    console.log('✅ [Schedule API] Fabric schedule created:', result);
    return result?.id ?? 'unknown';
  }
}
