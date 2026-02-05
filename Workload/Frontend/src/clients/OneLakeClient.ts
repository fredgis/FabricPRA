import { WorkloadClientAPI } from '@ms-fabric/workload-client';

const ONELAKE_DFS_URL = 'https://onelake.dfs.fabric.microsoft.com';

export interface OneLakePathInfo {
  name: string;
  isDirectory: boolean;
  contentLength?: number;
  lastModified?: string;
  etag?: string;
}

export interface OneLakePathListResponse {
  paths: OneLakePathInfo[];
}

/**
 * Client for OneLake Storage operations using DFS API
 */
export class OneLakeClient {
  private workloadClient: WorkloadClientAPI;
  private scopes: string = 'https://storage.azure.com/.default';

  constructor(workloadClient: WorkloadClientAPI) {
    this.workloadClient = workloadClient;
  }

  /**
   * Get access token for OneLake
   */
  private async getAccessToken(): Promise<string> {
    const token = await this.workloadClient.auth.acquireFrontendAccessToken({
      scopes: [this.scopes]
    });
    return token.token;
  }

  /**
   * List files and folders in a OneLake path
   * @param workspaceId The workspace ID
   * @param itemId The item ID (lakehouse, etc.)
   * @param path The path within the item (e.g., "Files" or "Tables")
   */
  async listPath(workspaceId: string, itemId: string, path: string = ''): Promise<OneLakePathInfo[]> {
    const token = await this.getAccessToken();
    const directory = path ? `${itemId}/${path}` : itemId;
    
    const url = `${ONELAKE_DFS_URL}/${workspaceId}?recursive=false&resource=filesystem&directory=${encodeURIComponent(directory)}`;
    
    console.log(`OneLakeClient.listPath: ${url}`);
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`OneLake listPath failed: ${response.status} - ${errorText}`);
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const data: OneLakePathListResponse = await response.json();
    const paths = data.paths || [];
    
    // The API returns full paths like "itemId/Files/subfolder"
    // We need to extract just the name (last part of the path)
    // and filter out the directory itself
    const directoryPrefix = directory + '/';
    
    return paths
      .filter(p => p.name !== directory) // Filter out the directory itself
      .map(p => {
        // Extract just the file/folder name from the full path
        const fullName = p.name;
        const relativeName = fullName.startsWith(directoryPrefix) 
          ? fullName.substring(directoryPrefix.length)
          : fullName.split('/').pop() || fullName;
        
        // Only include direct children (no nested paths)
        if (relativeName.includes('/')) {
          return null;
        }
        
        return {
          ...p,
          name: relativeName
        };
      })
      .filter((p): p is OneLakePathInfo => p !== null);
  }

  /**
   * Check if a file exists
   */
  async fileExists(workspaceId: string, itemId: string, filePath: string): Promise<boolean> {
    const token = await this.getAccessToken();
    const fullPath = `${workspaceId}/${itemId}/${filePath}`;
    
    const url = `${ONELAKE_DFS_URL}/${fullPath}?resource=file`;
    
    try {
      const response = await fetch(url, {
        method: 'HEAD',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  /**
   * Read file content as text
   */
  async readFile(workspaceId: string, itemId: string, filePath: string): Promise<string> {
    const token = await this.getAccessToken();
    const fullPath = `${workspaceId}/${itemId}/${filePath}`;
    
    const url = `${ONELAKE_DFS_URL}/${fullPath}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    return response.text();
  }

  /**
   * Read file content as ArrayBuffer (for binary files)
   */
  async readFileAsBuffer(workspaceId: string, itemId: string, filePath: string): Promise<ArrayBuffer> {
    const token = await this.getAccessToken();
    const fullPath = `${workspaceId}/${itemId}/${filePath}`;
    
    const url = `${ONELAKE_DFS_URL}/${fullPath}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    return response.arrayBuffer();
  }
}
