import { WorkloadClientAPI, AccessToken } from '@ms-fabric/workload-client';

/**
 * Base client for Fabric Platform API calls
 * Uses workloadClient for authentication
 */
export class FabricClient {
  protected workloadClient: WorkloadClientAPI;
  protected baseUrl: string = 'https://api.fabric.microsoft.com/v1';
  protected scopes: string;

  constructor(workloadClient: WorkloadClientAPI, scopes: string = 'https://api.fabric.microsoft.com/.default') {
    this.workloadClient = workloadClient;
    this.scopes = scopes;
  }

  /**
   * Get access token for API calls
   */
  protected async getAccessToken(): Promise<AccessToken> {
    return this.workloadClient.auth.acquireFrontendAccessToken({
      scopes: this.scopes.split(' ')
    });
  }

  /**
   * Make a GET request to Fabric API
   */
  protected async get<T>(endpoint: string): Promise<T> {
    const token = await this.getAccessToken();
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token.token}`,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    return response.json();
  }

  /**
   * Make a POST request to Fabric API
   */
  protected async post<T>(endpoint: string, body: unknown): Promise<T> {
    const token = await this.getAccessToken();
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    // Handle 202 Accepted (long-running operation)
    if (response.status === 202) {
      return { status: 'accepted', location: response.headers.get('Location') } as T;
    }

    return response.json();
  }

  /**
   * Get all pages of a paginated response
   */
  protected async getAllPages<T>(endpoint: string): Promise<T[]> {
    const results: T[] = [];
    let continuationToken: string | undefined;

    do {
      const url = continuationToken 
        ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}continuationToken=${encodeURIComponent(continuationToken)}`
        : endpoint;
      
      const response = await this.get<{ value: T[]; continuationToken?: string }>(url);
      results.push(...response.value);
      continuationToken = response.continuationToken;
    } while (continuationToken);

    return results;
  }
}
