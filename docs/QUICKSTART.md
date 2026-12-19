# Your first backup

Use the [interactive demo](https://pra.asmdb.cloud/demo) to practice, or [install the workload](INSTALLATION.md) to run real notebooks. The screenshots below use sample data. Start with a disposable file and a small Delta table in a test lakehouse.

## Configure a plan

Open your workspace, choose **New item > PRA recovery plan**, name the item and open **Configuration**. Expand a lakehouse. Select a file under `Files` and an entire table under `Tables`. A selected folder already includes its children. Selecting a directory under `_delta_log` is not supported.

**Run in** identifies the execution workspace. A backup plan cannot combine workspaces. To reuse the plan elsewhere, select **Export plan**, create an item in the other workspace and choose **Import plan**. Match each lakehouse explicitly. **Apply to draft** leaves the current notebook and schedule links intact. Check the destination and permissions before saving. Do not share the template publicly: it includes paths and the storage destination.

Enter an ADLS Gen2 account **name**, a container and an optional relative folder. For `myaccount`, `backups` and `pra`, the base path is `abfss://backups@myaccount.dfs.core.windows.net/pra`. Do not enter a connection string, key or SAS. **Check access** reads paths and checks directory permissions from your browser. It performs no write and cannot certify the Spark network path.

![OneLake selection and PySpark preview](images/configuration.png)

Select **Save** to persist your plan. Inspect the generated cells or download the IPYNB. **Deploy** creates or links the matching notebook and offers scheduling options. Choose **Skip** for your first run. Neither saving nor deployment starts a transfer.

## Edit an existing notebook

1. In **Configuration**, switch from **New notebook** to **Edit existing**. Select the linked backup by name and ID. You can also use **Notebooks > Edit configuration**. External notebooks, restore tests and selective retries cannot be edited here.
2. Add or remove tables and files in the OneLake tree. Review the generated PySpark cells on the right. The current deployment is unchanged while you edit.
3. Choose **Update notebook**. Check the additions, removals, destination, ID and schedules. **Cancel** returns to the draft. **Confirm update** changes the generated cells on that same Fabric notebook without starting it. Future triggers use the new selection. An unrelated default selection stays separate.

![Review of table changes before updating an existing notebook](images/edit-notebook.png)

The operation refuses a running notebook or changed code. If Fabric updated the notebook but did not confirm the plan save, retry the **same** edit to reconcile the link. Do not recreate the item. A removed table is excluded from future copies, not deleted from OneLake or older backup points.

## Keep existing backups

To deploy another notebook, use **New notebook**, change the selection or destination and click **Deploy**. An exact match reuses an existing notebook. No other notebook, trigger or previous recovery point is changed.

New backups use `<folder>/fabricpra/<plan-id>/<point-id>/Files/` and `Tables/`. For example, the file `Files/check/message.txt` retains its full path, and the Delta table `Tables/dbo/stores` retains its schema, table name and `_delta_log` directory.

A v0.2 notebook keeps writing `data/0`, `data/1`, etc. A v0.3 notebook keeps its named paths. Journals are available from v0.4 and the native Fabric deletion-vector profile from v0.5. To upgrade **without changing the old notebook**, choose **Notebooks > Prepare new version**. This copies the sources and destination into an editable draft. Review the configuration and choose **Deploy**. Run and verify a backup before explicitly moving the existing trigger using **Assign existing**. Skip scheduling if you want to keep the old trigger untouched. Do not move or rename existing backup objects.

## Run once

Select **Execute** and confirm. Once Fabric accepts the request, open **Notebooks**, select another linked notebook and choose **Run**. Both jobs can run independently. The pending list identifies each notebook and instance. The same notebook is protected from double submission. A refresh never submits or cancels a job. If the response was interrupted, check that specific instance in Fabric before clearing its request.

| Result | What to do |
| --- | --- |
| Verified | Review the source checks and receipt. Use **Test restore** to exercise the copy. |
| Partial | Inspect each failing source. Use an earlier verified copy for recovery. |
| Failed | Check the notebook's run details and access to both endpoints. |
| Unverified | The job lacks matching evidence. Refresh and check for a missing or invalid exit value. |

![A partial run with per-source checks](images/details.png)

**Retry failed items** is offered when the original versions can be identified. Review the failed sources before confirming. A retry writes a new point, reuses verified data and keeps the original data time. If a source changed or the required Delta version is gone, start a new full backup instead.

## Read the charts

![RPO and RTO gauges, target markers and the filtered execution table](images/executions.png)

The top row shows the last usable backup, the success rate, the next plan schedule and active executions. Success rate is verified backups divided by verified, partial and failed backups. Running, cancelled and unverified jobs and restore exercises do not inflate the rate. The next schedule is independent of history filters.

History defaults to seven UTC calendar days. Filter by workspace, notebook or exact ID. Use the filter icon for period, source, data date, integrity and last exercise. **Export history** downloads the complete filtered result, not just the current page. **Latest run** and **Locate verified copy** move keyboard focus to the corresponding row. **Details** opens the per-object evidence and actions.

The two horizontal gauges compare the **current plan** to its objectives, regardless of table filters. The vertical line marks the target. RPO is the age of the last verified snapshot. RTO is the duration of the matching verified restore test. No evidence means **Not measured**, not zero. Choose **View > Show trends** for the historical charts. **Refresh** and the refresh icon alongside the objectives both reload job receipts, even while monitoring another job.

## Rehearse recovery

Choose **Test restore** on a verified backup. Select a different workspace and a dedicated lakehouse. **Simulate** reads the manifest and checks paths, then lists the objects the notebook would create. **Continue** opens the confirmation screen. Cancel there to stop without creating a notebook.

![A read-only restore simulation](images/restore.png)

**Run restore test** uses Spark in the target workspace. Check its receipt and inspect the new objects. **Resume test** rechecks the original point and the exact target before using saved checkpoints. If an object has changed or exists without a matching journal, start a new test instead. Try [the interrupted example](https://pra.asmdb.cloud/demo?interrupted) without using Spark.

![Three layers: the recovery test, copy details and unsaved objectives](images/overlays.png)

**Esc** closes the top window and returns to the previous control. To remove test files, choose **Review test cleanup**, check the paths and enter the exact exercise ID. Cleanup requires matching journals and strong file versions. It never deletes a directory, a backup or the original data. A changed file stops the operation; inspect the target before continuing.

## Define objectives and keep evidence

Open **Manage alerts** from **Executions**. Set targets in minutes (0 disables a target), test validity in days and the alert owner's Entra object ID, or select **Assign to me**. The owner receives Fabric notifications. **Acknowledge** silences the current incident. A return to target is reported separately. Enable the shared inbox and [configure background monitoring](INSTALLATION.md#optional-background-alerts) to coordinate across devices or deliver email while the editor is closed.

**Export report** downloads the current JSON evidence. Open **Recovery objectives** to download a text report or choose **Archive in ADLS**. This writes a separate, read-back-verified JSON report with the configured expiry. The default retention is 90 days. It does not set a lifetime on the actual backups. Archiving requires a connected plan, a verified point, complete history and [Blob access](INSTALLATION.md#network-paths).

![Recovery objectives with manual refresh and UTC measurement time](images/objectives.png)

## Schedule the next backup

In **Schedules**, create a draft or pick a deployed backup notebook. Use UTC daily, weekly or interval times. Check the next occurrences, the end date and the identity that will own the trigger. Save and confirm the trigger in the notebook's Fabric scheduler. A draft is a preview only. A paused or expired trigger will not protect new data.

**Notebooks** starts with PRA notebooks in this workspace and the plan's linked exercises. **All workspace** includes external notebooks in read-only mode. An unavailable listing is not an empty listing. Retry the read; only a confirmed absence with no dependent trigger or pending run can be explicitly unlinked. This removes a plan reference, not a Fabric notebook.

If a schedule creation times out, retry the same change in the same editor. The editor looks for the matching paused trigger before making another request. If attribution is ambiguous or the editor was closed during the change, inspect the actual triggers in Fabric before proceeding. Do not enable both the old and new rules.
