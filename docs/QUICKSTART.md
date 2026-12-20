# Your first backup

Try the [sample plan](https://pra.asmdb.cloud/demo) before you run a real notebook. The screenshots in this guide use that plan. For a first run in your own tenant, [install the workload](INSTALLATION.md) and pick one disposable file and one small Delta table in a test lakehouse.

If you have lost the original workspace, skip to [Recover manually from ADLS](#recover-manually-from-adls). You need read access to the backup container and a separate recovery environment, not the original workload.

## Configure a plan

In your workspace, choose **New item > PRA recovery plan** and name it. Configuration opens in **New notebook** mode with nothing checked, even if you reopen a plan that already has notebooks. The empty tree does not mean your previous backup disappeared.

![New notebook with no sources selected and controls for the expanded lakehouse](images/new-notebook.png)

Expand a lakehouse. Select a file under `Files` and a whole table under `Tables`. If the lakehouse uses schemas, open the schema first. Don't select `_delta_log` or individual Parquet files inside a Delta table.

| To do this | Choose |
| --- | --- |
| Start from the last saved sources | **Load saved selection**. You can also do this with read access. |
| Include a whole lakehouse | **Select all** under its name. This reads every table schema, even collapsed or filtered ones. A nonempty `Files` folder counts as one recursive source. |
| Remove one lakehouse from the draft | **Deselect all** under its name. Other lakehouses stay selected. |
| Change a scheduled backup | **Edit existing**. This opens the sources for the notebook you choose, which can differ from the last saved selection. |

Each notebook accepts up to 100 sources. If a schema cannot be read or the combined selection would exceed 100, the editor keeps your previous choice. Split the work across notebooks. If you want only some files, clear the top-level `Files` checkbox before choosing individual files or subfolders.

**Run in** identifies the execution workspace. A backup plan cannot combine workspaces. To reuse the plan elsewhere, select **Export plan**, create an item in the other workspace and choose **Import plan**. Match each lakehouse explicitly. **Apply to draft** leaves the current notebook and schedule links intact. Check the destination and permissions before saving. Do not share the template publicly: it includes paths and the storage destination.

Enter an ADLS Gen2 account **name**, a container and an optional relative folder. For `myaccount`, `backups` and `pra`, the base path is `abfss://backups@myaccount.dfs.core.windows.net/pra`. Do not enter a connection string, key or SAS. **Check access** reads paths and checks directory permissions from your browser. It performs no write and cannot certify the Spark network path.

![OneLake selection and PySpark preview](images/configuration.png)

Choose **Save**. Inspect the PySpark cells or download the IPYNB. **Deploy** creates or links a matching notebook without running it. Stay on Configuration to see the scheduling dialog, then choose **Skip** for your first run.

If you switch tabs, watch the progress indicator in the ribbon. When deployment finishes, **Set schedule** opens the same options without taking you back to Configuration. **View > Session activity** shows recent actions in this editor. [Try a slower deployment in the demo](https://pra.asmdb.cloud/demo?slowDeploy) by selecting a new set of sources and clicking **Deploy**.

![Deployment in progress while the operator checks Executions](images/deploying.png)

## Edit an existing notebook

1. In **Configuration**, switch from **New notebook** to **Edit existing**. Select the linked backup by name and ID. You can also use **Notebooks > Edit configuration**. External notebooks, restore tests and selective retries cannot be edited here.
2. Add or remove tables and files in the OneLake tree. Review the generated PySpark cells on the right. The current deployment is unchanged while you edit.
3. Choose **Update notebook**. Check the additions, removals, destination, ID and schedules. **Cancel** returns to the draft. **Confirm update** changes the generated cells on that same Fabric notebook without starting it. Future triggers use the new selection. An unrelated default selection stays separate.

![Review of table changes before updating an existing notebook](images/edit-notebook.png)

The operation refuses a running notebook or changed code. If Fabric updated the notebook but did not confirm the plan save, retry the **same** edit to reconcile the link. Do not recreate the item. A removed table is excluded from future copies, not deleted from OneLake or older backup points.

## Keep existing backups

To deploy a separate notebook, choose **New notebook**, select its sources and click **Deploy**. An exact match reuses an existing notebook. Deployment does not edit other notebooks, move a trigger or overwrite an earlier recovery point.

New backups use `<folder>/fabricpra/<plan-id>/<point-id>/Files/` and `Tables/`. For example, the file `Files/check/message.txt` retains its full path, and the Delta table `Tables/dbo/stores` retains its schema, table name and `_delta_log` directory.

A v0.2 notebook keeps writing `data/0`, `data/1`, etc. A v0.3 notebook uses named paths. Journals are available from v0.4 and the native Fabric deletion-vector profile from v0.5. Generator 0.7 reads large journals in full and writes a manual recovery map.

To keep the same notebook ID and schedules, choose **Edit existing > Upgrade notebook**, review the proposed change and confirm. To try the new generator on a separate notebook, choose **Notebooks > Prepare new version** and then **Deploy**. Verify a new backup before moving the existing trigger with **Assign existing**. Neither choice moves old points.

## Run once

Select **Execute** and confirm. Once Fabric accepts the request, open **Notebooks**, select another linked notebook and choose **Run**. Both jobs run independently. A pending request prevents a second submission for the same notebook.

Open **Pending requests** in the ribbon from any tab. The number counts outstanding requests on this plan, not all scheduled jobs. Each entry shows the notebook, full job ID when available, request time in UTC and last known status. Press **Esc** to return. Closing this window does not stop a job.

![Inspecting two requests without pushing the dashboard down](images/requests.png)

If a request has no ID, check the notebook's run history in Fabric first. **Review request** opens a separate confirmation when available. **Clear request** releases the reservation, not the job. Do not submit another run until you know what happened to the first one.

| Result | What to do |
| --- | --- |
| Verified | Review the source checks and receipt. Use **Test restore** to exercise the copy. |
| Partial | Inspect each failing source. Use an earlier verified copy for recovery. |
| Failed | Check the notebook's run details and access to both endpoints. |
| Unverified | The job lacks matching evidence. Refresh and check for a missing or invalid exit value. |

![A partial run with per-source checks](images/details.png)

**Retry failed items** is offered when the original versions can be identified. Review the failed sources before confirming. A retry writes a new point, reuses verified data and keeps the original data time. If a source changed or the required Delta version is gone, start a new full backup instead.

### All files matched, but the result is Partial

A file count tells you how many files matched. Each source also needs a complete verification journal. If Spark cannot confirm the journal it wrote, the point stays **Partial** even when the file count is complete. Errors count failed checks, not necessarily missing files. Open **Transfer evidence** on that source. Preserve its files and original receipt. Check the next backup with the updated generator rather than editing the manifest.

![A complete file count with a separate journal warning](images/journal-error.png)

## Read the charts

![RPO and RTO gauges, target markers and the filtered execution table](images/executions.png)

The top row shows the last usable backup, the success rate, the next plan schedule and active executions. In the sample, six verified backups out of eight finished attempts give a 75% success rate. Partial and failed backups count in the denominator. Running, cancelled and unverified jobs and restore exercises do not. The next schedule comes from the plan, regardless of the history filters.

History defaults to seven UTC calendar days. Filter by workspace, notebook or exact ID. Use the filter icon for period, source, data date, integrity and last exercise. **Export history** downloads the complete filtered result, not just the current page. **Latest run** and **Locate verified copy** move keyboard focus to the corresponding row. **Details** opens the per-object evidence and actions.

Use **Recovery scope** above the gauges to choose the backup to inspect. The history filters do not change this choice. If the monitored notebook has no verified copy, a note identifies it and the picker shows which other backup supplies the reading. Select the monitored notebook explicitly to see its own results without a fallback.

Read each bar against the vertical target marker. RPO is the age of the latest verified data for that scope. RTO is the duration of a verified restore of that exact copy. A missing measurement is not zero. The display uses minutes below one hour and hours with minutes after that. At 10:05, the 08:00 point reads **2 h 05 min**. Enter targets in minutes when editing them.

While backups overlap, **Previous reading** shows when the editor last calculated the gauges and trends. The run table keeps updating. Once the last backup finishes, the charts recalculate automatically from verified receipts. If the next copy is partial, the 08:00 point still counts. If a newer copy passes, the RPO shows its age. The RTO reads **Not measured** until you verify a restore of that copy.

**Refresh RPO/RTO** reloads receipts without starting a job. **View > Show trends** plots the age of verified copies and the duration of matching restore tests.

The table comes from Fabric notebook job history. The default seven days are a display filter, not a retention policy. If Fabric no longer lists an old run, check the [ADLS catalog](#recover-manually-from-adls) for its recovery point. A failed job that wrote no point will not appear there.

![The RPO history changes only when a newer verified snapshot becomes available](images/trends.png)

## Map backups and tables

Open [PRA Insights in the demo](https://pra.asmdb.cloud/demo?view=insights) or select **PRA Insights** next to **Executions**. The dashboard covers the open plan's available history, independently of the date and status filters in Executions. Select **Home > Refresh** to read the latest results. No notebook starts.

![Backup outcomes, recent durations, Delta table coverage and volume by source](images/insights.png)

**By backup.** Select a bar or a backup row. In the sample, choose the 08:00 UTC run. The map connects its notebook to the tables and files it copied. Each branch shows the file count, volume, Delta version when applicable and path within the ADLS point. Expand **Identifiers and storage paths** for the manifest location and SHA-256. If there's no receipt, the source list describes the selection, not a confirmed copy.

![Backup map: the notebook, its five sources and each ADLS path](images/backup-map.png)

**By table.** Search for a table, schema or lakehouse. Select `dbo.t_region` to follow one table through all the matching attempts. Its latest usable point comes from the newest verified data time, not necessarily the most recent start. **Restore tested** requires a valid test on that point. The coverage rings count distinct Delta tables in this plan, not every table in the workspace.

![Table view in dark mode with recent outcomes and recovery point age](images/insights-tables.png)

Select a source in a backup map or a notebook in a table map to change direction. **Back** returns to the previous map. **Esc** closes the map. You can also click a notebook name in **Executions**, or choose **Backup map** or a table name inside **Execution details**.

![A single table mapped to its backup attempts and stored versions](images/table-map.png)

**Export Markdown** downloads a diagram and readable path tables. A Markdown viewer with Mermaid support renders the diagram. **Export JSON** downloads `fabricpra/map/1` for automation. Both formats include the entire selected map, not just the visible page. A table export excludes unrelated tables. If history is incomplete, resolve the access or refresh error before exporting. Keep the downloads private.

The volume chart adds the bytes in each usable copy, including repeated data. It does not measure storage billing. The maps use Fabric receipts, not a live storage scan. If you lose access to the original site, use the catalog below.

## Recover manually from ADLS

Use this procedure if you cannot open the original Fabric site or plan. Keep the original backup read-only. Start on a recovery network that can reach storage, with an identity that does not rely on the missing workspace.

1. In the backup container, open `<folder>/fabricpra/catalog/`. Each text file names the UTC data time, result, workspace, plan and notebook. Choose a **VERIFIED** entry for the sources you need. A later **PARTIAL** point does not replace it. A retry can have the same data time as the original run, so check the point ID as well.
2. Follow the entry's **Open** path from `fabricpra/`. The first GUID identifies the original plan. The second identifies one backup point. If the catalog is missing, look for `RECOVERY.txt` directly inside each point. Keep the whole directory, including the manifest and journals.
3. Read `RECOVERY.txt` and `recovery.json`. Match `point`, `asOf` and the source list to the copy you chose. Compare `manifest.json` with `manifestSha256` and an independently retained receipt when available. For example, run `Get-FileHash .\manifest.json -Algorithm SHA256` on a downloaded copy. Stop if the digest differs. For an annotated historical point, `capturedAt` dates the inventory, not the data.
4. Create empty lakehouses on the recovery site. Record how each `lakehouseId` maps to its new lakehouse. Create any required schemas before loading tables. The old GUIDs are references, not the IDs of the new workspace.
5. For each file or folder, copy `backupPath` from the point into `sourcePath` in the mapped lakehouse. Preserve the hierarchy. For a folder, compare the relative file names, lengths and SHA-256 digests with its journal. A destination copy will have its own ETags. Never merge streaming checkpoints into an active stream. Confirm the stream's offsets and configuration before restart.
6. For each table, read `backupPath` as a Delta snapshot, including `_delta_log`. Write into a **new** table at the listed schema and name. Do not select the original source version when reading the snapshot. That version describes the original lakehouse, while the independent snapshot starts at version zero. Compare schema and rows before switching consumers.
7. Review `notebook.ipynb` as a reference for future **backups**. It is not a restore script. Rebind paths and workspace IDs, grant access to the recovery identity and recreate triggers disabled. Check the schedule time zone and any `metadataWarnings` before enabling triggers. Test a backup and a restore on the recovery site first.

For example, a mapping can say `data/1` in ADLS belongs to `SalesLake/Tables/sales/orders`. Copying the folder into a lakehouse as `data/1` would lose the table's meaning. Use the recorded lakehouse, schema and name. Never infer the table from the folder number or the notebook's current source list.

If an older point has no recovery map, retain its matching plan revision and original receipt. You may still be able to read the data, but the old GUIDs alone cannot recover the friendly names. Neither the map nor the workload recreates a tenant, roles, reports, connections or semantic models.

## Rehearse recovery

Choose **Test restore** on a verified backup. Select a different workspace and a dedicated lakehouse. **Simulate** reads the manifest and checks paths, then lists the objects the notebook would create. **Continue** opens the confirmation screen. Cancel there to stop without creating a notebook.

![A read-only restore simulation](images/restore.png)

**Run restore test** uses Spark in the target workspace. Check its receipt and inspect the new objects. **Resume test** rechecks the original point and the exact target before using saved checkpoints. If an object has changed or exists without a matching journal, start a new test instead. Try [the interrupted example](https://pra.asmdb.cloud/demo?interrupted) without using Spark.

![Three layers: the recovery test, copy details and unsaved objectives](images/overlays.png)

**Esc** closes the top window and returns to the previous control. To remove test files, choose **Review test cleanup**, check the paths and enter the exact exercise ID. Cleanup requires matching journals and strong file versions. It never deletes a directory, a backup or the original data. A changed file stops the operation; inspect the target before continuing.

## Define objectives and keep evidence

In **Executions > Manage alerts**, select the backup to monitor. Changing **Recovery scope** to inspect another notebook does not change this setting. Enter the targets in minutes (0 disables a target), set the test validity in days and enter the alert owner's Entra object ID or choose **Assign to me**. Save the objectives.

The owner receives Fabric notifications while the editor is open. **Acknowledge** silences the current incident. The owner hears separately when the backup meets its target again. Enable the shared inbox and [configure background monitoring](INSTALLATION.md#optional-background-alerts) to share acknowledgements across devices or deliver email when the editor is closed.

**Export report** downloads JSON for the scope you are viewing. Open **Recovery objectives** to download a text report. For the monitored scope, **Archive in ADLS** writes a separate JSON report and reads it back. The default expiry is 90 days. It does not set a lifetime on the backups themselves. Archiving requires a connected plan, a verified point, complete history and [Blob access](INSTALLATION.md#network-paths).

![Recovery objectives with manual refresh and UTC measurement time](images/objectives.png)

## Schedule the next backup

In **Schedules**, the dot next to each notebook matches its calendar slots and **Next runs**. Use the notebook name to distinguish two rules with the same title. The status counts reflect your search. **Active**, **Paused** and **Draft** filter both the list and the seven-day calendar. A paused rule has no upcoming run. Drafts only show what a proposed schedule would do.

The grid starts at midnight UTC. **Earlier planned** means the time has passed, not that a job ran or succeeded. Check **Executions** for the result. **Next runs** lists future departures only. Use **Previous week**, **Today** and **Next week** to change the dates. If a Tuesday/Saturday rule starts next Tuesday, its first Saturday belongs to the next week.

![Status counts, active weekdays and the next scheduled times in the UTC calendar](images/schedules.png)

Choose **New schedule** to create a draft or pick a deployed backup notebook. Use UTC daily, weekly or interval times. Check the next occurrences, the end date and the identity that will own the trigger. Save and confirm the trigger in the notebook's Fabric scheduler.

If a schedule creation times out, retry the same change in the same editor. The editor looks for the matching paused trigger before making another request. If attribution is ambiguous or the editor was closed during the change, inspect the actual triggers in Fabric before proceeding. Do not enable both the old and new rules.

## Find a notebook or a failed run

Use **Backups**, **Restore tests** or **Outside the plan** to narrow the list. The counts follow the current search and workspace scope. Select a notebook to see its sources, destination, next runs and history. Open a marker in the run strip for the matching execution. In the sample, choose the notebook for `orders.parquet` and open its failed run to see the storage access error.

![Notebooks: source summary, upcoming triggers and run durations for the selected backup](images/notebooks.png)

**All workspace** includes external notebooks in read-only mode. If the listing fails, retry before concluding that a notebook is missing. You can unlink a missing notebook only after Fabric confirms the absence and there is no dependent trigger or pending request. Unlinking removes a plan reference. It never deletes a Fabric notebook.
