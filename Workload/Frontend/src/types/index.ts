/** UTC history interval: from is inclusive and until is exclusive. */
export interface ExecutionQuery {
  status?: string;
  workspaceId?: string;
  notebookId?: string;
  search?: string;
  from?: string;
  until?: string;
}

export interface OperationFailure {
  status: number;
  code: string;
  error: string;
  reference: string;
}

export interface Item {
  id: string;
  name: string;
}

export interface Context {
  itemId: string;
  workspace: Item;
  canWrite: boolean;
  canRead?: boolean;
  canExecute?: boolean;
  actor?: string;
}

export interface Source {
  lake: Item;
  path: string;
  kind: 'file' | 'folder' | 'delta';
}

export interface Node {
  lake: Item;
  path: string;
  kind: Source['kind'] | 'lake' | 'schema';
  schemas?: boolean;
}

export interface Destination {
  account: string;
  container: string;
  prefix: string;
}

export interface Selection {
  sources: Source[];
  destination: Destination;
}

export interface Target {
  workspace: Item;
  lake: Item;
  schema: string;
}

export type BackupLayout = 'indexed' | 'named';

export interface Deployment extends Item, Selection {
  workspaceId: string;
  signature: string;
  layout?: BackupLayout;
  generator?: '0.4.0' | '0.5.0' | '0.7.0';
  retry?: { point: string; digest: string; signature: string };
  restore?: {
    target: Target;
    point: string;
    digest: string;
    attempt: string;
    confirmedAt?: string;
    resume?: { exercise: string; checkpoints: (string | null)[] };
  };
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  cadence: 'Daily' | 'Weekly' | 'Cron';
  time: string;
  days: string[];
  minutes: number;
  notebookId?: string;
  remoteId?: string;
  start?: string;
  end?: string;
}

export interface RunRequest {
  notebookId: string;
  requested: string;
  instanceId?: string;
}

export interface Plan extends Selection {
  schema: 2;
  revision: string;
  itemId: string;
  workspaceId: string;
  notebooks: Deployment[];
  previousNotebooks?: Deployment[];
  rules: Rule[];
  rpo: number;
  rto: number;
  maxExerciseDays?: number;
  objectiveOwner?: string;
  objectiveNotebookId?: string;
  sharedAlerts?: boolean;
  evidenceRetentionDays?: number;
  detached?: { bookId: string; at: string }[];
  pending?: RunRequest;
  additionalPending?: RunRequest[];
}

export interface TransferCounts {
  files: number;
  verified: number;
  bytes: number;
  errors?: number;
  omitted?: number;
}

export interface Check extends TransferCounts {
  source: string;
  backupPath?: string;
  ok: boolean;
  digest?: string;
  version?: number;
  reason?: string;
  checkedAt?: string;
  fingerprint?: string;
  journal?: string;
  reused?: boolean;
  retryable?: boolean;
}

export interface Receipt {
  format: 'fabricpra/2';
  plan: string;
  signature: string;
  point: string;
  asOf: string;
  expiresAt?: string;
  confirmedAt?: string;
  operation: 'backup' | 'test';
  checks: Check[];
  totals?: Required<TransferCounts>;
  hash: string;
}

export type Status = 'verified' | 'partial' | 'failed' | 'running' | 'queued' | 'cancelled' | 'unverified';
export interface Run {
  id: string;
  book: Deployment;
  started: string;
  ended?: string;
  status: Status;
  fabricStatus?: string;
  invokeType?: string;
  receipt?: Receipt;
  message?: string;
}

export interface NativeSchedule {
  id: string;
  enabled: boolean;
  configuration: {
    type: string;
    localTimeZoneId: string;
    startDateTime: string;
    endDateTime: string;
    times?: string[];
    weekdays?: string[];
    interval?: number;
  };
}

export interface Inventory {
  runs: Run[];
  available: Item[];
  schedules: Record<string, NativeSchedule[] | undefined>;
  problems: string[];
  notebookStates?: Record<string, 'available' | 'missing' | 'denied' | 'unavailable'>;
  lastSeen?: Record<string, string>;
  staleBooks?: string[];
}

export interface InventoryOptions {
  refreshEvidence?: boolean;
  signal?: AbortSignal;
  includeSchedules?: boolean;
}

export interface Cell {
  title: string;
  code: string;
}

export interface Gateway {
  readonly demo: boolean;
  readonly sampleTime?: number;
  readonly context: Context;
  load(): Promise<Plan>;
  listNotebooks?(): Promise<(Item & { managed: boolean })[]>;
  confirmMissing?(book: Deployment): Promise<boolean>;
  refreshPermissions?(): Promise<Context>;
  notifyIncident?(
    key: string,
    title: string,
    message: string,
    resolved: boolean,
    label: string
  ): Promise<void>;
  archiveReport?(plan: Plan, report: string): Promise<string>;
  alertInbox?(plan: Plan): Promise<import('../alertInbox').Store>;
  save(plan: Plan): Promise<Plan>;
  children(parent?: Node): Promise<Node[]>;
  check(selection: Selection): Promise<void>;
  inventory(plan: Plan, options?: InventoryOptions): Promise<Inventory>;
  deploy(deployment: Deployment, cells: Cell[]): Promise<Item>;
  replaceNotebook(before: Deployment, after: Deployment): Promise<void>;
  verifyCode?(book: Deployment): Promise<void>;
  run(book: Deployment): Promise<{ instanceId?: string; retryAfter: number }>;
  putSchedule(book: string, body: Omit<NativeSchedule, 'id'>, id?: string): Promise<string>;
  deleteSchedule(book: string, id: string): Promise<void>;
  listSchedules(book: string): Promise<NativeSchedule[]>;
  workspaces(): Promise<Item[]>;
  lakes(workspaceId: string): Promise<(Item & { schema: string })[]>;
  verifyRestore(run: Run, target: Target, attempt: string, previous?: Run): Promise<void | (string | null)[]>;
  verifyRetry?(run: Run): Promise<void>;
  cleanupTest?(run: Run, confirmedExercise?: string): Promise<void>;
}
