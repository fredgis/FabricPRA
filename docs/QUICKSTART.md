# Your first backup

> **Lost the original workspace?** Go straight to [Recover manually from ADLS](#recover-manually-from-adls). You need access to the backup container and a separate recovery environment.

This exercise copies one file and one Delta table, then restores both in a separate workspace. Use the [browser demo](https://pra.asmdb.cloud/demo) to practice with sample data. For a real backup, [install the workload](INSTALLATION.md) and use a test lakehouse.

Already have a plan? [Check a run](#monitor-a-plan), [trace a table](#map-backups-and-tables) or [edit a notebook](#edit-an-existing-notebook).

## Configure a plan

1. In the source workspace, choose **New item > PRA recovery plan** and name it. In **Configuration**, keep **New notebook** selected. Check **Run in** to confirm the workspace.
2. Expand a lakehouse. Select a small file under `Files` and a whole table under `Tables`. If the lakehouse uses schemas, expand the schema first. Don't select `_delta_log` or individual Parquet files inside a Delta table.
3. Enter the ADLS Gen2 account name, container and optional relative folder. For `myaccount`, `backups` and `pra`, the base path is `abfss://backups@myaccount.dfs.core.windows.net/pra`. Never enter a connection string, key or SAS.
4. Choose **Check access**. This checks paths and permissions from your browser without writing data. Spark needs [its own network path and permissions](INSTALLATION.md#network-paths).

![OneLake selection, backup destination and generated PySpark preview](images/configuration.png)

Choose **Save** and review the PySpark cells. You can download the notebook as an IPYNB file. Select **Deploy**, then **Skip** when prompted for a schedule. Fabric has created or linked the notebook. It has not copied any data yet.

## Run once

In **Configuration**, select **Execute** and confirm with **Run backup**. When the job finishes, open **Executions > Details** for that job. Check the sources and file counts. If the notebook returned a receipt, choose **Download receipt** and keep it separately so you can compare its SHA-256 with the stored manifest later.

**Completed** is the Fabric job status. Look at the backup result before choosing a recovery point.

| Backup result | What to do |
| --- | --- |
| Verified | Check that the point covers the sources you need, then [test the restore](#rehearse-recovery). |
| Partial | Inspect the [failed checks](#investigate-an-incomplete-copy). For recovery, use an earlier verified point. |
| Failed | Check the notebook run and the source and destination permissions. |
| Unverified | FabricPRA has no matching receipt yet. Refresh and inspect the notebook exit value before starting another run. |

## Rehearse recovery

1. Open a **Verified** backup in **Executions** and choose **Test restore**. Select a different **Recovery workspace** and a dedicated **Target lakehouse**.
2. Choose **Simulate**. Review the proposed paths and objects. You can still cancel without creating a notebook or writing any data.
3. Choose **Continue**, then **Run restore test**. This starts Spark in the recovery workspace. Check its receipt and inspect the recovered files, table schema and rows before scheduling the backup.

![Read-only simulation with the proposed target objects](images/restore.png)

If the test stops halfway, **Resume test** checks the point, target and saved checkpoints. Start a new test if an object has changed or exists without a matching journal. [Practice with an interrupted test](https://pra.asmdb.cloud/demo?interrupted) in the demo.

**Esc** closes one window at a time. For example, open **Recovery objectives > View copy > Test restore**. Press **Esc** twice to return to the objectives without losing unsaved targets.

![Restore simulation above the copy details and objectives](images/overlays.png)

To remove test files, choose **Review test cleanup**, inspect the paths and enter the exact exercise ID. Cleanup requires matching journals and strong file versions. It leaves directories, incomplete objects and the original backup in place. A changed file stops the operation. Inspect the target before continuing.

## Schedule the next backup

1. In **Schedules**, choose **New schedule**, name the rule and select the deployed backup notebook. **No notebook (draft only)** saves a proposal that cannot start a job.
2. Choose **Daily**, **Weekly** or **Interval**. Check **Start and end (UTC)** and **Next times**. For a weekly rule, the first run must fall on a selected day on or after the start date.
3. Choose **Create schedule**. Confirm the trigger and its run identity in Fabric. If creation times out, retry the same change in the same editor. If the editor closed or several triggers match, inspect the triggers in Fabric before creating another one.

![Schedule status, recurrence and the seven-day UTC calendar](images/schedules.png)

The colored dot identifies the same notebook in the list, calendar and **Next runs**. **Active**, **Paused** and **Draft** filter the list and calendar. The grid starts at midnight UTC. Use **Previous week**, **Today** and **Next week** to change the dates.

**Earlier planned** means the time has passed, not that a job succeeded. **Next runs** lists future starts only. Check **Executions** for the actual outcome.

## Monitor a plan

### Track concurrent runs

Once Fabric accepts one request, you can choose a different linked notebook in **Notebooks** and select **Run**. The editor blocks a second request for the same notebook while the first is pending.

Open **Pending requests** from any tab for the notebook, job ID, UTC request time and status. The count covers outstanding requests on the plan. **Active executions** also includes scheduled jobs and respects the table filters. Closing the editor does not stop Spark.

![Two requests and their individual job IDs in the ribbon dialog](images/requests.png)

If Fabric returns no job ID, inspect the notebook's run history first. When available, **Review request** opens a confirmation. **Clear request** releases the reservation. It does not cancel a job. Do not submit a replacement until you know what happened to the first one.

### Investigate an incomplete copy

In **Executions**, open **Details** and find the failing source. In the sample, the 09:00 UTC attempt verified 47 of 48 files. The earlier 08:00 point remains usable.

![A partial run with per-source checks](images/details.png)

When **Retry failed items** is available, review the affected sources. A retry writes a new point, reuses verified data and keeps the original data time. If a source changed or the required Delta version is gone, start a new full backup instead.

#### All files matched, but the result is Partial

The file count measures the transfer. Each source also needs a complete verification journal. If the notebook cannot confirm a journal, **Partial** can mean a failed evidence check rather than a missing file. Open **Transfer evidence** on that source. Preserve the original receipt and manifest. [Upgrade an older notebook](INSTALLATION.md#optional-changes-for-older-installations) and check the next backup.

![Complete file count with a separate journal warning](images/journal-error.png)

### Read the charts

The top row shows the last usable backup, success rate, next plan schedule and active executions. Six verified backups out of eight assessed attempts give a 75% success rate in the sample. Partial and failed backups count in the denominator. Running, queued, cancelled and unverified jobs and restore tests do not.

![Recovery measurements and the filtered execution table](images/executions.png)

[View the same screen in dark mode](images/executions-dark.png) or [check how the gauges are calculated](ARCHITECTURE.md#which-backup-the-gauges-describe).

**Executions** reads Fabric job history. The default seven UTC days are a display filter, not a retention policy. Filter by workspace, notebook or exact ID. Use **More filters** for the period, source, data date, integrity and last exercise. **Export history** downloads every matching row, not just the current page. **Latest run** and **Locate verified copy** move focus to the corresponding row.

**Recovery scope** selects the backup to inspect. History filters do not change the gauges or the next plan schedule. If the monitored notebook has no verified copy, a note identifies it and the picker shows which backup supplies the reading. Select the monitored notebook explicitly to see its own results.

| Target | What the bar measures | Sample at 10:00 UTC |
| --- | --- | --- |
| Recovery point objective (RPO) | Age of the newest usable data in this scope | The 08:00 copy is 2 hours old, beyond the 1-hour target. |
| Recovery time objective (RTO) | Duration of a verified restore test of that exact copy | The test took 23 minutes, within the 30-minute target. |

While backups overlap, **Previous reading** shows when the editor last calculated the gauges and trends. The table keeps updating. After the last backup finishes, the charts recalculate from verified receipts. A new verified copy has no measured restore time until you test it. **Refresh RPO/RTO** reloads receipts without starting a job.

Choose **View > Show trends** for changes over time. At 10:05, the 08:00 point reads **2 h 05 min** if no newer point has passed verification.

![Age of verified points and the duration of matching restore tests](images/trends.png)

### Define objectives and keep evidence

In **Executions > Manage alerts**, select the backup to monitor. Enter targets in minutes (0 disables the comparison), set the test validity in days and enter the alert owner's Entra object ID or choose **Assign to me**. Select **Save objectives**. Changing **Recovery scope** to inspect another backup does not redirect alerts.

The owner receives Fabric notifications while the editor is open. **Acknowledge** silences the current incident. The owner receives a separate notification when the backup meets its target again. Enable the shared inbox and [configure background monitoring](INSTALLATION.md#optional-background-alerts) to share acknowledgements across devices or deliver email when the editor is closed.

**Export report** downloads JSON for the displayed scope. Open **Recovery objectives** for a text report. **Archive in ADLS** writes a separate JSON report for the monitored scope and reads it back. It requires a connected plan, a verified point, complete history and [Blob access](INSTALLATION.md#network-paths). The default 90-day expiry applies to archived reports, not backups.

![Recovery objectives with manual refresh and UTC measurement time](images/objectives.png)

### Map backups and tables

Open [PRA Insights in the demo](https://pra.asmdb.cloud/demo?view=insights) or select **PRA Insights** next to **Executions**. The dashboard uses all available history for this plan, independently of the filters in Executions. Choose **Home > Refresh** to read the latest results without starting a notebook.

![Backup outcomes, durations, Delta table coverage and verified volume by source](images/insights.png)

Choose **By backup** and select a bar or a row. The 08:00 sample run connects one notebook to five sources. Each branch shows file counts, volume, the Delta version where applicable and the path within the ADLS point. Expand **Identifiers and storage paths** for the manifest location and SHA-256. Without a receipt, the selection shows intent, not a confirmed copy.

![One backup mapped to its sources and ADLS paths](images/backup-map.png)

Choose **By table** and search by table, schema or lakehouse. Select `dbo.t_region` to see its attempts across notebooks. The latest usable point has the newest verified data time, not necessarily the latest start time. **Restore tested** requires a valid test on that point. Coverage counts distinct Delta tables in this plan, not every table in the workspace.

![Table view with recent attempts and recovery point age](images/insights-tables.png)

Select a source in a backup map or a notebook in a table map to change direction. **Back** returns to the previous map. **Esc** closes it. You can also click a notebook name in **Executions** or select **Backup map** or a table name inside **Execution details**.

![A single table mapped to its backup attempts and stored versions](images/table-map.png)

**Export Markdown** includes Mermaid diagrams and path tables. **Export JSON** downloads `fabricpra/map/1` for automation. Both include the entire selected map, not just the visible page. A table export excludes unrelated tables. If history is incomplete, fix the access or refresh error before exporting. Keep both formats private.

The volume chart adds the bytes in each usable copy, including repeated data. It does not measure storage billing. Maps use Fabric receipts, not a storage scan. If an old job has dropped out of Fabric history, look for its point in the [ADLS catalog](#recover-manually-from-adls).

## Manage notebooks

### Find a notebook or a failed run

In **Notebooks**, filter by **Backups**, **Restore tests** or **Outside the plan**. Counts reflect your search and workspace scope. Select a notebook for its sources, destination, next runs and history. Open a marker in the run strip for the matching execution. In the demo, choose the notebook for `orders.parquet` and open its failed run to see the storage access error.

![Sources, upcoming triggers and run durations for one notebook](images/notebooks.png)

**All workspace** includes external notebooks in read-only mode. If the listing fails, retry before concluding that a notebook is missing. You can unlink a missing notebook only after Fabric confirms its absence and there is no dependent trigger or pending request. Unlinking removes a plan reference. It never deletes a Fabric notebook.

### Edit an existing notebook

**Configuration** opens with nothing checked, even when the plan has notebooks. Anyone with read access can choose **Load saved selection** to see the last saved sources. That selection can differ from a scheduled notebook's sources.

![New notebook mode with no sources selected](images/new-notebook.png)

1. Choose **Edit existing** and select the linked backup by name and ID, or use **Notebooks > Edit configuration**. You cannot edit external notebooks, restore tests or selective retries here.
2. Add or remove sources. **Select all** reads the lakehouse's tables, including collapsed or filtered schemas. A nonempty `Files` folder counts as one recursive source. Clear that checkbox before choosing individual files. **Deselect all** affects only that lakehouse.
3. Choose **Update notebook**. Check the additions, removals, destination, notebook ID and schedules. **Cancel** returns to the draft. **Confirm update** replaces the generated cells without starting a job. Future triggers use the new selection.

![Reviewing table changes before updating an existing notebook](images/edit-notebook.png)

Each notebook accepts up to 100 sources. If a schema cannot be read or the combined selection would exceed 100, the editor keeps your previous choice. Split the work across notebooks.

The editor refuses to update a running notebook or one whose code has changed. If Fabric updated the notebook but did not confirm the plan save, retry the **same** edit. Removing a table from the selection does not delete it from OneLake or from old backups.

### Keep existing backups

To deploy a separate notebook, choose **New notebook** and change the selection or destination. **Deploy** reuses an exact match. If you switch tabs during deployment, the ribbon shows progress and offers **Set schedule** when the notebook is ready. **View > Session activity** shows recent actions. [Try a slower deployment](https://pra.asmdb.cloud/demo?slowDeploy) in the demo.

![Deployment status remains visible while you inspect Executions](images/deploying.png)

To keep the notebook ID and schedules while changing its generator, use **Edit existing > Upgrade notebook**. To try a separate version, use **Notebooks > Prepare new version**, then **Deploy**. Verify the new backup before moving a trigger with **Assign existing**. Neither choice moves or rewrites earlier points. See [storage layouts by generator](ARCHITECTURE.md#what-a-backup-writes).

To reuse a selection in another workspace, choose **Export plan**, create a plan there and choose **Import plan**. Match each lakehouse explicitly. **Apply to draft** leaves the new plan's notebook and schedule links intact. Check the destination and permissions before saving. Keep the template private: it contains paths and the storage destination.

## Recover manually from ADLS

Keep the original backup read-only. Use a recovery network that can reach the container and an identity that does not depend on the missing workspace. You do not need the original FabricPRA installation.

1. Open `<folder>/fabricpra/catalog/` in the backup container. Choose a **VERIFIED** entry by UTC data time, workspace, plan and notebook. A later **PARTIAL** point does not replace it. A retry can share the original data time, so check the point ID as well.
2. Follow the entry's **Open** path from `fabricpra/`. The first GUID identifies the plan. The second identifies the backup point. If the catalog is missing, look for `RECOVERY.txt` directly inside the point. Keep the whole directory together, including the manifest and journals.
3. Read `RECOVERY.txt` and `recovery.json`. Match `point`, `asOf` and the source list to the copy you chose. Compare `manifest.json` with `manifestSha256` and a separately retained receipt when available. On a downloaded copy, run `Get-FileHash .\manifest.json -Algorithm SHA256`. Stop if the digest differs. For an annotated historical point, `capturedAt` dates the inventory, not the data.
4. Create empty lakehouses on the recovery site. Record how each `lakehouseId` maps to its new lakehouse. Create the required schemas. The old GUIDs identify the original resources, not the new workspace.
5. For each file or folder, copy `backupPath` into `sourcePath` in the mapped lakehouse. Preserve the hierarchy. Compare relative file names, lengths and SHA-256 digests with the journal. A destination copy will have its own ETags. Never merge streaming checkpoints into an active stream. Confirm the stream's offsets and configuration before restarting it.
6. For each table, read `backupPath` as a Delta snapshot, including `_delta_log`. Write into a **new** table at the listed schema and name. Do not select the original source version when reading the snapshot. The independent snapshot starts at version zero. Compare schema and rows before switching consumers.
7. Treat `notebook.ipynb` as a reference for future **backups**, not a restore script. Rebind paths and workspace IDs, grant access to the recovery identity and recreate triggers disabled. Check time zones and `metadataWarnings`. Test a backup and a restore on the recovery site before enabling triggers.

An older point might map `data/1` in ADLS to `SalesLake/Tables/sales/orders`. Use the recorded lakehouse, schema and table name. Never infer the table from the folder number or the current notebook selection.

If an older point has no recovery map, use its matching plan revision and original receipt. The GUIDs alone cannot recover friendly names. Neither the map nor the workload recreates a tenant, roles, reports, connections or semantic models.
