# Your first backup

Use the [interactive demo](https://pra.asmdb.cloud/demo) to practice, or [install the workload](DEPLOYMENT.md) to run real notebooks. The screenshots below use sample data. Start with a disposable file and a small Delta table in a test lakehouse.

## Configure a plan

Open your workspace, choose **New item > PRA recovery plan**, name the item and open **Configuration**. Expand a lakehouse. Select a file under `Files` and an entire table under `Tables`. A selected folder already includes its children. Selecting a directory under `_delta_log` is not supported.

**Run in** identifies the execution workspace. A backup plan cannot combine workspaces. To reuse the plan elsewhere, select **Export plan**, create an item in the other workspace and choose **Import plan**. Match each lakehouse explicitly. **Apply to draft** leaves the current notebook and schedule links intact. Check the destination and permissions before saving. Do not share the template publicly: it includes paths and the storage destination.

Enter an ADLS Gen2 account **name**, a container and an optional relative folder. For `myaccount`, `backups` and `pra`, the base path is `abfss://backups@myaccount.dfs.core.windows.net/pra`. Do not enter a connection string, key or SAS. **Check access** reads paths and checks directory permissions from your browser. It performs no write and cannot certify the Spark network path.

![OneLake selection and PySpark preview](images/configuration.png)

Select **Save** to persist your plan. Inspect the generated cells or download the IPYNB. **Deploy** creates or links the matching notebook and offers scheduling options. Choose **Skip** for your first run. Neither saving nor deployment starts a transfer.

## Keep existing backups

To deploy a second notebook, change the selected sources or the destination, then click **Deploy**. The first notebook, its schedule and earlier recovery points remain available. Repeating the same configuration reuses the matching notebook. A pending job blocks another execution, not another deployment.

New backups use `<folder>/fabricpra/<plan-id>/<point-id>/Files/` and `Tables/`. For example, the file `Files/check/message.txt` retains its full path, and the Delta table `Tables/dbo/stores` retains its schema, table name and `_delta_log` directory.

A v0.2 notebook keeps writing `data/0`, `data/1`, etc. A v0.3 notebook keeps its named paths. To add the v0.4 journals, choose **Notebooks > Prepare new version**. This copies the sources and destination into an editable draft. Review the configuration and choose **Deploy**. Run and verify a backup before explicitly moving the existing trigger using **Assign existing**. Skip scheduling if you want to keep the old trigger untouched. Do not move or rename existing backup objects.

## Run once

Select **Execute** and confirm. Under **Executions**, find the job by its instance ID. An accepted request is not proof of completion. If a response is interrupted, check the notebook's job history in Fabric before clearing the pending request. Clearing the request does not cancel a job.

| Result | What to do |
| --- | --- |
| Verified | Review the source checks and receipt. Use **Test restore** to exercise the copy. |
| Partial | Inspect each failing source. Use an earlier verified copy for recovery. |
| Failed | Check the notebook's run details and access to both endpoints. |
| Unverified | The job lacks matching evidence. Refresh and check for a missing or invalid exit value. |

![A partial run with per-source checks](images/details.png)

**Retry failed items** is offered when the original versions can be identified. Review the failed sources before confirming. A retry writes a new point, reuses verified data and keeps the original data time. If a source changed or the required Delta version is gone, start a new full backup instead.

## Read the charts

![RPO history, RTO comparison, targets and the filtered execution table](images/executions.png)

The charts always use the current selection and destination. The history below defaults to seven UTC calendar days. Change the workspace, search by notebook name or exact ID, or use **More filters** for source, data date, integrity and last exercise. The summary counts the whole filtered result before pagination. **Latest run** and **Locate verified copy** move keyboard focus to the corresponding row.

The RPO curve advances with the age of the latest verified data. A partial run cannot reset it. The RTO chart compares verified exercises for that exact point with the target. No evidence means **Not measured**, not zero. **Refresh RPO/RTO** reloads the job receipts without launching work or clearing filters.

## Rehearse recovery

Choose **Test restore** on a verified backup. Select a different workspace and a dedicated lakehouse. **Simulate** reads the manifest and checks paths, then lists the objects the notebook would create. **Continue** opens the confirmation screen. Cancel there to stop without creating a notebook.

![A read-only restore simulation](images/restore.png)

**Run restore test** uses Spark in the target workspace. Check its receipt and inspect the new objects. **Resume test** rechecks the original point and the exact target before using saved checkpoints. If an object has changed or exists without a matching journal, start a new test instead. Try [the interrupted example](https://pra.asmdb.cloud/demo?interrupted) without using Spark.

![Three layers: the recovery test, copy details and unsaved objectives](images/overlays.png)

**Esc** closes the top window and returns to the previous control. To remove test files, choose **Review test cleanup**, check the paths and enter the exact exercise ID. Cleanup requires matching journals and strong file versions. It never deletes a directory, a backup or the original data. A changed file stops the operation; inspect the target before continuing.

## Define objectives and keep evidence

Open **Recovery objectives** from **Executions**. Set targets in minutes (0 disables a target), test validity in days and the alert owner's Entra object ID, or select **Assign to me**. The owner receives notifications while viewing the plan. **Acknowledge** silences the current incident in this browser. A return to target is reported separately. There is no offline notification service.

Save the objectives before exporting a text or JSON report. **Archive in ADLS** writes a separate, read-back-verified JSON report with the configured expiry. The default retention is 90 days. It does not set a lifetime on the actual backups. This action requires a connected plan, a verified point, complete history and [Blob access](DEPLOYMENT.md#network-paths).

![Recovery objectives with manual refresh and UTC measurement time](images/objectives.png)

## Schedule the next backup

In **Schedules**, create a draft or pick a deployed backup notebook. Use UTC daily, weekly or interval times. Check the next occurrences, the end date and the identity that will own the trigger. Save and confirm the trigger in the notebook's Fabric scheduler. A draft is a preview only. A paused or expired trigger will not protect new data.

**Notebooks** starts with PRA notebooks in this workspace and the plan's linked exercises. **All workspace** includes external notebooks in read-only mode. An unavailable listing is not an empty listing. Retry the read; only a confirmed absence with no dependent trigger or pending run can be explicitly unlinked. This removes a plan reference, not a Fabric notebook.

If a schedule creation times out, retry the same change in the same editor. The editor looks for the matching paused trigger before making another request. If attribution is ambiguous or the editor was closed during the change, inspect the actual triggers in Fabric before proceeding. Do not enable both the old and new rules.
