/** UTC history interval: from is inclusive and until is exclusive. */
export interface ExecutionQuery {
  status?: string;
  jobId?: string;
  planId?: string;
  workspaceId?: string;
  notebookId?: string;
  search?: string;
  from?: string;
  until?: string;
  limit?: number;
  offset?: number;
}

export interface OperationFailure {
  status: number;
  code: string;
  error: string;
  reference: string;
}
