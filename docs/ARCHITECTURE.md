# FabricPRA architecture

You can close the Fabric tab after Fabric accepts a run. Spark reads the lakehouse and writes the copy to your storage account. When you reopen the plan, the editor asks Fabric for the job history and checks each notebook's return value. If a job finished without a valid receipt, the editor cannot tell you that the data is safe to restore.

![FabricPRA architecture: an embedded editor controls Spark jobs that copy OneLake data to ADLS Gen2 and restore to a separate workspace.](diagrams/fabricpra.svg)

[Interactive diagram](https://fredgis.github.io/FabricPRA/diagrams/fabricpra.html) · [Diagram source](diagrams/fabricpra.architecture.json) · [Workload fundamentals](WORKLOAD.md) · [Installation](INSTALLATION.md)

For a missing or unexpected result, start with [which backup the gauges describe](#which-backup-the-gauges-describe) and [where to investigate](#where-to-investigate). For an implementation change, follow [one run](#follow-one-run) into [the stored evidence](#what-a-backup-writes) and [the restore checks](#how-a-restore-test-uses-the-copy).

## Runtime boundaries

| Boundary | Reads | Writes |
| --- | --- | --- |
| Browser inside Fabric | Plan, authorized inventory, jobs, manifests and journals | Plan and notebook definitions, native triggers, optional shared incident state, requested archives or reviewed test cleanup |
| Backup Spark job | Selected OneLake files, folders and pinned Delta snapshots; available plan and trigger settings | A new ADLS point with journals, manifest, recovery files and one catalog entry |
| Recovery Spark job | Verified backup, previous checkpoints and the isolated target | New objects in a different workspace and a separate receipt |
| Optional private workers | Authorized Fabric history and configured policies | Cosmos operational history or the shared incident inbox |

Your HTTPS host serves the React bundle. The `FERemote` entry in the workload manifest tells Fabric where to find it. The site needs neither a storage role nor a public API server. The development API in `Workload/Backend` belongs to the [original prototype](https://github.com/fredgis/FabricPRA/tree/v0.1); keep it off the public network.

There are two network paths to check when storage is private. The operator's browser needs to reach the DFS endpoint to read inventories and the Blob endpoint for archives and shared alerts. Spark needs a path from **each** workspace to the storage account. A managed private endpoint in the source workspace cannot give the operator's laptop or the recovery workspace access. [Network setup](INSTALLATION.md#network-paths) lists the endpoints and CORS headers.

## What survives closing the editor

| State | Where to look | What survives |
| --- | --- | --- |
| New notebook selection | Configuration | The tree opens unchecked. Unsaved edits survive switching tabs in the editor, not closing it. **Load saved selection** brings back the plan's last saved sources. |
| Saved configuration | `fabricpra.json` in the Fabric item definition | Source and lakehouse IDs, destination, notebook links and previous definitions, rules, objectives, owner and outstanding job requests. |
| Deployed code | A native Fabric notebook identified by its item ID | The exact sources and destination the notebook will use. Editing another selection does not rewrite this notebook. |
| Trigger | The notebook's `RunNotebook` schedules in Fabric | Fabric owns when the job runs. A local draft in the plan has no remote trigger. |
| Execution | Fabric job instance and exit value | Available for as long as Fabric retains that history and the operator has access. |
| Recovery point | ADLS Gen2 | The copied data, object journals and manifest follow the account's storage policies. Losing job history does not delete them. |
| Evidence and incidents | Local download, optional ADLS archive or shared inbox | Report expiry and backup retention are separate. Without a shared inbox, the editor only keeps acknowledgements in the current browser. |

For an ordinary retry, keep the Fabric item and notebook links. In a disaster, [recover the data directly from ADLS](QUICKSTART.md#recover-manually-from-adls). The recovery files describe the point without querying Fabric. They differ from **Export plan**, which prepares a selection for another workspace and omits job IDs, live links and credentials.

## Plan and job identity

`fabricpra.json` is one UTF-8 inline part of the Fabric item definition. Before saving, the editor reads the latest revision. It replaces that part, keeps the other parts, writes a new revision ID and reads the item back. A stale editor stops instead of replacing a newer revision. This check cannot make two simultaneous writes atomic. Use one editor for operational changes.

The editor sorts the source paths, normalizes the storage destination and calculates a SHA-256 signature over the configuration, workspace, plan ID and notebook generator. The signature also covers the layout, recovery or retry instructions when applicable. An ordinary backup name starts with `PRA_` and the first 16 characters of that signature. A display name alone never proves ownership.

**Deploy** checks the plan links first. If a notebook with the expected name exists outside those links, the editor checks its `FabricPRA/2 <plan-id> <signature>` marker and the code cells before reusing it. A conflicting name or changed code stops deployment. Creating the notebook and saving its link are separate operations. If the link save fails, reload and deploy the same selection to recover it.

**Edit existing** checks the item ID, ownership, permissions, job state and deployed code before replacing the generated cells. It keeps the Markdown cells, notebook metadata, item ID and trigger bindings. The plan retains each prior selection and signature in `previousNotebooks`. When a receipt arrives, the reader matches both the notebook ID and signature. An old receipt therefore describes the old table list, even if you removed a table yesterday. If Fabric updated the code but the marker or plan save did not finish, retry the same edit.

## Follow one run

1. **Execute** finds or creates a matching notebook. **Notebooks > Run** uses the specific item you picked. Creating a notebook may return an operation ID. It does not start Spark.
2. The editor records a reservation for that notebook before asking Fabric to run it. The first request occupies `pending` in the schema 2 plan. Concurrent requests use `additionalPending`. This prevents a second click from submitting the same notebook again.
3. Fabric returns `202 Accepted`. The editor checks the instance URL against the workspace and notebook and saves the job ID. Once the short plan update finishes, you can submit a different notebook. The two Spark jobs can finish in either order.
4. The notebook checks its inputs, writes a new point and returns a receipt. During refresh the editor reads all accessible job pages, then requests missing exit values. A passive poll yields to a manual refresh. Neither kind of refresh resubmits a job.
5. A terminal result releases only the reservation for that notebook and instance. A missing instance ID leaves a request for the operator to review. Clearing that request does not cancel the job. A job that ended successfully can still have an unverified backup.

**Pending requests** in the ribbon counts the plan's unresolved reservations. It can include a request with no job ID. **Active executions** counts queued and running jobs in the filtered history, including native scheduled jobs. These counts need not agree. **View > Session activity** lists actions taken in this editor, not notebook history.

The editor respects Fabric's initial retry delay. It checks accepted jobs about every 30 seconds while visible, for up to 15 minutes in the submission loop. The visible **Executions** tab continues to check queued and running jobs after that. If Fabric reports `Completed` before it returns the exit value, the page keeps checking for up to two minutes after the reported end time. A read never resubmits the job. Closing the editor stops browser polling, not Spark.

### Scheduled runs

The local rule ID and the remote Fabric schedule ID have different jobs. The first identifies a rule in the plan. The second identifies the trigger on a particular notebook in a particular workspace. The editor reads the remote rule before changing it. When a change needs a replacement, it prepares a paused trigger, confirms its identity, switches and reads back the result.

If the creation response never arrives, retry the same change in the same editor. It can recognize a single matching paused trigger that appeared during the request. If several match or you closed the editor, inspect the notebook in Fabric before creating another trigger. Duplicate schedules can run twice and incur extra Spark cost.

## What a backup writes

For example, select `Files/check/message.txt` and `Tables/dbo/stores` in one lakehouse and set the folder to `pra`. The container then holds the following paths. Angle brackets stand for identifiers, not literal folder names.

```text
pra/fabricpra/catalog/
  <UTC>__<outcome>__<workspace>__<plan>__<notebook>__<point-id>.txt
pra/fabricpra/<plan-id>/
  <point-id>/
    Files/check/message.txt
    Tables/dbo/stores/_delta_log/
    Tables/dbo/stores/<data-files>
    journal/0.json
    journal/1.json
    manifest.json
    RECOVERY.txt
    recovery.json
    notebook.ipynb
  <test-attempt-id>/manifest.json
  reports/<report-sha256>.json
  alerts/<scope-sha256>.json
```

When several lakehouses contribute sources, the next directory below `Files` or `Tables` is the lakehouse name. The generator uses lakehouse IDs if names collide or cannot form a valid path. Only the journal files use positional indexes. Match an index to `checks[index].source` and `backupPath` in the manifest. Report and alert files exist only if you use those options.

`manifest.json` records the ordered source keys, counts, verified bytes, digests, Delta versions and outcome. Spark reads the file back, hashes the exact text and returns the receipt **with** the hash as the notebook exit value. The stored manifest does not contain its own hash. The reader checks the hash, counts, source order, operation, plan and deployment signature. SHA-256 detects inconsistency. It is not an independent signature of who wrote the data.

Deployments without `layout` retain the v0.2 generator and `data/<index>` paths. A named layout without `generator` identifies v0.3. Starting with v0.4, notebooks write `journal/<index>.json` per object. The receipt contains each journal hash and separate totals for files, verified files, bytes, errors and omissions. The verifier derives expected paths from the deployment, not from an arbitrary manifest path.

### Reading the complete journal

A file count measures the data transfer. An object check also requires a readable journal. A folder with thousands of small files can produce a larger journal than a single large data file. In an earlier generator, the Spark file preview could return only the first 100 KiB even when the caller asked for more. The notebook compared that prefix with the whole journal, then tried to record a second journal at the same path. Two errors could therefore describe one failed check, not two missing files.

Generator 0.7 reads the full Hadoop stream and checks its length and available ETag. It refuses to overwrite evidence. A failed journal check retains its original cause and cannot promote the point. Manifests have a 1 MiB limit. The current per-object journal limit is 16 MiB, up from 1 MiB in earlier generators. The restore and resume paths use the same reader.

### How a point describes itself

The notebook writes `manifest.json` and checks its hash before publishing recovery files. It takes the source paths and lakehouse names from the deployed selection, reads the workspace and notebook identity from the Spark context and requests the current plan settings and native schedules. If those extra reads fail, `metadataWarnings` lists the gap. A missing schedule listing does not prove there were no schedules.

| File | How to use it on the recovery site |
| --- | --- |
| `RECOVERY.txt` | Read the outcome and the mapping from each stored path to the original lakehouse and relative path. It includes a short recovery checklist. |
| `recovery.json` | Match `plan.id`, `point`, `asOf`, `manifestSha256` and the notebook signature. Each object identifies its lakehouse, kind, schema, original path, stored path, Delta source version when applicable and checks. Schedules describe the capture time. |
| `notebook.ipynb` | Inspect the generated backup cells without user-added cells or outputs. The reference omits the recovery publisher so it cannot recursively embed itself. It is not a restore notebook. |
| `catalog/*.txt` | Pick a point by UTC data time, status and notebook without opening every GUID directory. Each file references exactly one point. Parallel runs never update a shared index file. |

`origin: backfill` identifies older copies annotated later. In that case, `capturedAt` describes when the settings were inventoried, not when the data was backed up. Additional checks recorded in `independentCheck` never replace the original receipt or change the original result. If a catalog entry is missing, start from the point directory. Keep its files together and verify them against a separate trusted copy of the receipt when available.

### Files and folders

Spark lists a folder recursively. For each file it compares the length and available ETag before and after reading the bytes. It then compares source and destination by relative path, length and SHA-256 digest and checks the source again. An empty inventory cannot pass. ETags can differ between storage systems, so the portable fingerprint omits them. A later cleanup still needs a strong version on the target.

**Retry failed items** writes a new point with the original data time. Spark rechecks the objects that passed and reads them from the prior backup. For a failed object it requires the recorded file inventory or the original Delta version. If the files changed or the log version disappeared, run a new full backup.

### Delta tables

For Delta the notebook pins a version, materializes a snapshot and compares schema and logical rows in both directions. The v0.5 generator recognizes the classic protocol (reader 1, writer 1 or 2) and the native Fabric deletion-vector profile (reader 3, writer 7, deletion vectors with optional append-only and invariants). Spark reads the pinned version; it does not treat all Parquet files as live rows. Unknown features, column mapping, constraints, change data feed, map/void types and missing commits are rejected. Delta history, table properties and access controls are not replicated. There is no transaction across tables.

When inventorying a newly restored Delta table, the notebook excludes the top-level `metadata/` directory that [OneLake virtualizes for Iceberg readers](https://learn.microsoft.com/fabric/onelake/onelake-iceberg-tables). These files can change between listing and opening them. The notebook still verifies the Delta log, Parquet data and row contents. This exception never applies to ADLS backup data or ordinary `Files/metadata/` folders.

## How a restore test uses the copy

The browser first checks the saved receipt against the manifest, the required ADLS objects, the target workspace and lakehouse, the caller's rights, shortcuts and path conflicts. A shortcut that could redirect a test path blocks the simulation. The source workspace cannot be the target. Simulation creates no notebook, test data or job.

Confirmation repeats those checks and compares the result with the reviewed simulation. If the target changed, start again. Only then does the editor create and run a restore notebook in the separate workspace. Spark reads the backup, not the original source files. It rechecks the inventory and writes to new names:

| Object | Path in the test lakehouse |
| --- | --- |
| File or folder | `Files/PRA_tests/<exercise-id>/<index>/<original-name>` |
| Delta table | `Tables/<default-schema>/pra_<exercise-id-without-hyphens>_<index>`; omit the schema for a lakehouse without schemas |

An **exercise** identifies those paths. An **attempt** identifies a job's test receipt. On the first run the IDs match. If Spark stops after copying the file, **Resume test** checks its journal and live target against the saved checkpoint. The new attempt keeps the exercise ID and original confirmation time. It skips the verified file and restores the unfinished table. A changed file, a different backup hash or an existing output without a journal stops the resume.

Cleanup requires a separate review of the latest eligible attempt and the exact exercise ID. Each delete applies to a single recorded test file with an `If-Match` header. A failed version check stops the operation. Cleanup does not recursively delete directories or remove the backup point, its receipt or any other exercise.

## Which backup the gauges describe

The editor follows all available Fabric job pages and deduplicates by workspace, notebook and instance. It applies date, search and state filters before counts and paging. The seven-day default includes the current UTC day; the end bound is midnight following the selected final day. The verification rate counts verified backups divided by verified, partial and failed backups. With no assessed backup there is no rate. Temporary failures mark the previous observation as stale. Denied history is discarded, not treated as zero.

The source tree is a working selection. **Recovery scope** in Executions chooses the sources and storage destination whose receipts you want to inspect. This choice survives tab changes and refreshes. A table filter never changes the gauges. **Manage alerts > Monitor backup** sets the saved monitoring choice. A dashboard selection by itself cannot redirect background alerts.

Suppose A protects a table and has a verified point. Deploy B for a different set of files. B has no receipt yet. Saving the second selection keeps A's notebook ID in `objectiveNotebookId` when A was the linked default. Choose B explicitly and both gauges show **Not measured** until it has evidence of its own.

If the monitored scope has no usable point in a complete inventory, the dashboard can show the newest verified backup for another linked scope. A queued job, a running job or a partial copy does not end this fallback. The note names the monitored notebook. The picker names the notebook actually shown. Choosing a scope explicitly always takes precedence. An older generator's receipt can still count if its recorded selection and destination match. Changing the sources or the destination breaks that match.

### While backups overlap

Suppose the last reading at 10:00 shows a two-hour-old point with a 23-minute restore test. Start two backups. If the first finishes at 10:04, the table shows its result immediately. The gauges, trend lines, objectives window and dashboard export still use the 10:00 reading, marked **Previous reading**. When the second job finishes, the editor evaluates both receipts together. An unverified result cannot displace a verified point. If the chosen point changes, a restore test for the old one cannot supply the new RTO.

The editor keeps this reading in memory. It does not save a second history in Fabric, ADLS or Cosmos DB. Reopening the editor starts with the accessible job history. Lost access, incomplete inventory or expired evidence can invalidate a reading before the run finishes. Alert evaluation and **Manage alerts** always use the current inventory for the monitored scope, never the dashboard fallback.

| Reading | Calculation | What can change it |
| --- | --- | --- |
| Recovery point age (RPO) | Observation time minus `asOf` of the latest unexpired, verified backup in the chosen scope | A newer usable snapshot. An incomplete run or a retry of old data cannot make the data younger. |
| Restore test duration (RTO) | Final `checkedAt` minus `confirmedAt` for a verified exercise on that exact point ID **and** manifest hash | A matching test, including any interruption. Old receipts use job timestamps. A test of another point cannot fill the gap. |

The comparison uses the full timestamp precision. At 10:05 UTC, an 08:00 point is **2 h 05 min** old even if a partial run started at 09:00. The target fields take minutes. A zero target disables comparison. The default validity of a restore exercise is 30 days. An expired exercise cannot show a passing RTO.

![History of verified recovery point ages and restore times for the selected scope](images/trends.png)

## How PRA Insights builds the map

The [index](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/insights.ts) reads the saved plan and the same authorized inventory as Executions. It does not list storage, submit a notebook or call a separate reporting service. On refresh, an open map resolves its selection against the new inventory. A missing or denied notebook drops out of the index. Stale or incomplete history disables downloads.

| View | Identity and calculation |
| --- | --- |
| Backup outcomes | All retained backup attempts, including retries. Restore jobs never enter this denominator. The ring uses verified, partial and failed results. In-progress jobs appear separately. |
| Backup duration | Start to finish for recent runs in start order. A clock means no final duration. Select a column for the exact execution. |
| Delta table coverage | One entry per lakehouse ID and source path in the open plan, including schema. The index includes currently linked tables without a run and sources from earlier revisions still in history. A file or folder is not a Delta table. |
| Recovery age and tests | For each table, choose the newest `asOf` from unexpired verified points. Check the plan's RPO against that age. Match restore tests by both point ID and manifest digest, and apply the test validity window. |
| Volume by source | Sum per-object bytes from usable points. Each copy contributes separately. The six largest sources have individual flows. The rest share one band. |

The backup map starts with a workspace, notebook ID and job ID. Each object points back to its revision's lakehouse and forward to the ADLS path. The table map follows those same connections in reverse. An object that passed its check in a partial run does not make the point usable. An attempt without a receipt has no recorded point, hash or ADLS object path.

The [exporter](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/insightExport.ts) builds the selected map locally. JSON includes `observedAt`, the plan and workspace IDs, selected source when applicable and `backups[]` with per-object paths, versions and checks. Markdown adds Mermaid diagrams in groups of up to 12 connections, followed by the full path tables. Neither format includes the full plan, identity tokens or raw failure messages. [Map walkthrough](QUICKSTART.md#map-backups-and-tables)

## Alerts and report retention

The editor requests a native Fabric notification with a link back to objectives. An unknown or partial result does not clear an incident. With the shared inbox enabled, the editor and a private scheduled process coordinate through `alerts/<scope-hash>.json` under the plan prefix. The scope includes owner, workspace, item, sources and destination. Conditional writes prevent two workers from claiming the same notification. Acknowledgement is tied to the exact incident and applies across devices. Without shared storage the editor keeps local state. [Background monitoring and optional mail](INSTALLATION.md#optional-background-alerts) do not require Cosmos DB.

Reports can be downloaded or archived at `reports/<sha256>.json` under the plan prefix. The archive uses a create-only write, configured expiry (default 90 days) and read-back verification. It does not make backups immutable.

## Where to investigate

| Symptom | First check | Why |
| --- | --- | --- |
| Notebook exists but Executions is empty | Notebook ID, run history and UTC filters | Deployment creates no job. The history table defaults to seven days. |
| Fabric says Completed, the row says Unverified | Notebook exit value, receipt hash and matching deployment revision | Spark can finish without returning a usable receipt. Refresh before deciding whether to run again. |
| A job is still reserved | Notebook ID and exact instance in Fabric | A lost response leaves the outcome uncertain. Do not submit a replacement until you know what happened. |
| The latest row is partial | **Details** and the failed source's journal | A previous verified copy may still be usable. The latest attempt need not be the latest recovery point. |
| RPO is visible but RTO is missing | Exact point ID, hash and test date | The latest verified copy may never have been tested. Test that copy, or inspect the previous exercise separately. |
| Restore simulation succeeds, Spark cannot read ADLS | Target workspace endpoints and Spark identity | The operator and the Spark job use separate network paths and permissions. |

For implementation details, see [plan and job commands](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/operations.ts), [notebook generation](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/journalNotebook.ts), [manual recovery files](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/recoveryDocuments.py), [receipt validation](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/clients/JobReceipt.ts) and [dashboard readings](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/recoveryScope.ts).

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
