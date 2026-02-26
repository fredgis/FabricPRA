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
    super(workloadClient, 'https://api.fabric.microsoft.com/Workspace.Read.All https://api.fabric.microsoft.com/Item.ReadWrite.All https://api.fabric.microsoft.com/Notebook.ReadWrite.All');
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
    console.log('Payload:', JSON.stringify(payload, null, 2));
    
    const result = await this.post<CreateItemResponse>(`/workspaces/${workspaceId}/items`, payload);
    console.log('Create result:', result);
    
    // If we got a location URL, poll for completion
    if ((result as any).location) {
      console.log('Operation location:', (result as any).location);
      // Could poll this URL to check status
    }
    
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
}
