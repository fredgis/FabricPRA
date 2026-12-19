export interface Item {
  id: string;
  name: string;
}

export interface Context {
  itemId: string;
  workspace: Item;
  canWrite: boolean;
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
  restore?: { target: Target; point: string; digest: string; attempt: string };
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

export interface Plan extends Selection {
  schema: 2;
  revision: string;
  itemId: string;
  workspaceId: string;
  notebooks: Deployment[];
  rules: Rule[];
  rpo: number;
  rto: number;
  pending?: { notebookId: string; requested: string; instanceId?: string };
}

export interface Check {
  source: string;
  backupPath?: string;
  files: number;
  verified: number;
  bytes: number;
  ok: boolean;
  digest?: string;
  version?: number;
  reason?: string;
}

export interface Receipt {
  format: 'fabricpra/2';
  plan: string;
  signature: string;
  point: string;
  asOf: string;
  operation: 'backup' | 'test';
  checks: Check[];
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
  save(plan: Plan): Promise<Plan>;
  children(parent?: Node): Promise<Node[]>;
  check(selection: Selection): Promise<void>;
  inventory(plan: Plan, options?: { refreshEvidence?: boolean }): Promise<Inventory>;
  deploy(deployment: Deployment, cells: Cell[]): Promise<Item>;
  verifyCode?(book: Deployment): Promise<void>;
  run(book: Deployment): Promise<{ instanceId?: string; retryAfter: number }>;
  putSchedule(book: string, body: Omit<NativeSchedule, 'id'>, id?: string): Promise<string>;
  deleteSchedule(book: string, id: string): Promise<void>;
  listSchedules(book: string): Promise<NativeSchedule[]>;
  workspaces(): Promise<Item[]>;
  lakes(workspaceId: string): Promise<(Item & { schema: string })[]>;
  verifyRestore(run: Run, target: Target, attempt: string): Promise<void>;
}
