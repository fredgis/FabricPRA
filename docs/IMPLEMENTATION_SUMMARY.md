# How FabricPRA v0.4 works

```mermaid
flowchart LR
    U[Fabric item editor] -->|SDK| P[Plan definition]
    U -->|Delegated REST| N[Fabric notebook]
    U -->|UTC rules| S[Fabric scheduler]
    S --> N
    O[OneLake source] -->|Read| N
    N -->|Snapshot and manifest| A[ADLS Gen2]
    N -->|Job ID and receipt| U
    A -->|Read and verify| R[Restore notebook]
    R -->|New objects only| T[Isolated lakehouse]
```

The `FERemote` workload hosts a static React application. Fabric owns authentication, item storage and scheduling. Only notebooks copy backup data. The browser reads manifests and journals and can separately archive evidence or remove explicitly confirmed test results. The [v0.1 API and its diagrams](https://github.com/fredgis/FabricPRA/tree/v0.1) describe a different deployment. The local development API in `Workload/Backend` is not part of the hosted editor.

## Plan and job identity

`fabricpra.json` is one UTF-8 inline part of the Fabric item definition. A save checks the plan revision, preserves unrelated parts and reads the result back. This detects ordinary editing conflicts, not every simultaneous write. Use a single editor for operational changes.

The item, workspace, normalized selection and generator version determine the notebook name. The client never picks a notebook by prefix. It checks existing code before manual submission or enabling a trigger. Changing a plan does not retarget previous deployments or their schedules. Review old rules when you change a selection.

Creating a notebook may return an operation ID. Running it returns a separate job instance. FabricPRA saves a pending request before submitting a job and never automatically repeats an ambiguous write. The request locks execution, not deployment. Reopening or refreshing the editor matches the exact notebook and job IDs. A confirmed terminal job releases the lock even when its backup is unverified. A read does not rewrite the plan; the next save persists the reconciled state. A lost response can require operator reconciliation.

The portable `fabricpra/selection-1` file carries names, source slots, destination and thresholds, not operational IDs or credentials. Import requires explicit lakehouse choices and preserves existing links. The saved item, not Cosmos, is authoritative for those links. A schedule binds the workspace, plan, notebook, native `RunNotebook` job and remote schedule ID. Its local ID is separate. The writer prepares a paused trigger, confirms its identity, switches and reads back. A retry in the same editor can recover a uniquely identifiable creation after a timeout. Ambiguous additions or a lost editor session require inspection, not a blind second POST.

## Evidence

Each run writes to `<folder>/fabricpra/<plan-id>/<point-id>/` in the selected container. For new deployments the notebook preserves the original `Files/` and `Tables/` paths. If a selection spans lakehouses, the next directory is the lakehouse name, or its stable ID if names are ambiguous or unsuitable. `manifest.json` records each `backupPath` alongside the ordered source keys, counts, verified bytes, digests, Delta versions and outcome. The notebook reads the manifest back and returns its SHA-256 hash with the receipt. A hash is a consistency check, not a signature from an independent authority.

Deployments without `layout` retain the v0.2 generator and `data/<index>` paths. A named layout without `generator` identifies v0.3. Neither old notebooks nor old points are rewritten. New v0.4 notebooks write `journal/<index>.json` per object. The receipt contains each journal hash and separate totals for files, verified files, bytes, errors and omissions. The verifier derives expected paths from the deployment, not from an arbitrary manifest path. Each journal or manifest is limited to 1 MiB.

For files the notebook compares relative names, lengths and SHA-256 digests, then rechecks the source. When available, it records strong file versions. A selective retry verifies the old journal and source versions before writing a new point with the original data time. For Delta it pins a version, materializes a new snapshot, compares schema and rows in both directions, and inventories the output. The v0.4 generator accepts reader protocol 1 and writer 1 or 2. It refuses unsupported features, column mapping, constraints, change data feed, deletion vectors, map/void types and missing commit logs. A failed check cannot yield a verified point. This is not a transaction across tables. Delta history, table properties, shortcuts and access controls are not replicated.

When inventorying a newly restored Delta table, the notebook excludes the top-level `metadata/` directory that [OneLake virtualizes for Iceberg readers](https://learn.microsoft.com/fabric/onelake/onelake-iceberg-tables). These files can change between listing and opening them. The notebook still verifies the Delta log, Parquet data and row contents. This exception never applies to ADLS backup data or ordinary `Files/metadata/` folders.

Simulation inspects backup objects, the manifest digest, target rights, shortcuts and conflicts. It does not need the original OneLake data. Spark rechecks inventories before the first transfer. Each test uses a new ID. Files go under `Files/PRA_tests/<test-id>/`; tables use a new `pra_<test-id>_<index>` name in the default schema, if any. A resume keeps the exercise ID, original confirmation time and verified outputs. It uses a new attempt ID and refuses changed checkpoints or unjournaled destinations. Only explicitly reviewed, verified test files with matching strong ETags can be removed. A partial cleanup leaves the receipt, directories and unrelated objects intact.

## Measurements and alerts

The editor follows all available Fabric job pages and deduplicates by workspace, notebook and instance. It applies date, search and state filters before counts and paging. The seven-day default includes the current UTC day; the end bound is midnight following the selected final day. The verification rate counts verified backups divided by verified, partial and failed backups. With no assessed backup there is no rate. Temporary failures mark the previous observation as stale. Denied history is discarded, not treated as zero.

Charts use the current plan, independent of table filters. RPO is the age of the latest matching, unexpired verified data. The curve can reset only after a newer usable copy finishes. RTO uses the same point ID and hash, from test confirmation through final checks, including interruption time. Older receipts fall back to job timestamps. Tests expire for measurement after 30 days by default. Missing evidence never produces a passing result.

With the assigned owner viewing the plan, the editor checks the visible session periodically and requests a native Fabric notification with a link back to objectives. Acknowledgement is browser-local. An unknown or partial result does not clear an incident. Reports can be downloaded or archived at `reports/<sha256>.json` under the plan prefix. The archive uses a create-only write, configured expiry (default 90 days) and read-back verification. It does not make backups immutable.

## Optional Cosmos history worker

This is a private, one-pass process from the **source checkout**, not part of the static website or installation ZIP. Use it if you want a separate operational history. No callback, public endpoint or always-on process is required. It does not deliver offline alerts or replace Fabric history in the editor.

1. Provision an Azure Cosmos DB for NoSQL database through the management plane. Create `jobs` and `audit-log` partitioned by `/workspaceId`, and `executions` partitioned by `/jobId`. Add a composite index on `/startedAt` **descending**, `/id` **ascending** to `executions`. The legacy local API also uses `schedules` partitioned by `/workspaceId`; the worker alone does not. Set container TTLs explicitly. Audit entries, leases and job history have their own retention, separate from ADLS reports and backups.
2. Authorize the worker identity for the database data plane and only the Fabric workspaces, items and histories it must read. Provide private network access where required. `DefaultAzureCredential` is used for both services. No account key is required. Set environment variables and run from the repository root:

```powershell
Set-Location Workload\Backend
npm ci
npm run build
$env:FABRIC_IDENTITY = 'entra'
$env:FABRIC_MONITOR_WORKSPACES = Read-Host 'Comma-separated workspace GUIDs'
$env:COSMOS_ENDPOINT = Read-Host 'Cosmos DB for NoSQL endpoint'
$env:COSMOS_DATABASE_NAME = 'pra-workload'
npm run sync:once
```

3. Schedule that command in your own private execution environment if needed. The worker discovers marked notebooks, merges exact Fabric instance IDs, follows continuation tokens and uses conditional writes and per-notebook leases. Completed jobs without matching receipts remain unverified. Page logs include request units. Failed scopes produce a nonzero exit after independent scopes have run. Rerun after throttling to resume from the saved checkpoint.

The opt-in `cosmos.integration.test.ts` requires a separate disposable database named `integration`, `PRA_COSMOS_INTEGRATION=1`, an authorized Azure CLI profile and the same container layout. It writes synthetic data using a simulated Fabric stream and real Cosmos requests. Never point it at an operational database.
