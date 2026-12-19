# Your first backup

Use the [interactive demo](https://pra.asmdb.cloud/demo) to practice, or [install the workload](DEPLOYMENT.md) to run real notebooks. The screenshots below use sample data. Start with a disposable file and a small Delta table in a test lakehouse.

## Configure a plan

Open your workspace, choose **New item > PRA recovery plan**, name the item and open **Configuration**. Expand a lakehouse. Select a file under `Files` and an entire table under `Tables`. A selected folder already includes its children. Selecting a directory under `_delta_log` is not supported.

Enter an ADLS Gen2 account **name**, a container and an optional relative folder. For `myaccount`, `backups` and `pra`, the base path is `abfss://backups@myaccount.dfs.core.windows.net/pra`. Do not enter a connection string, key or SAS. **Check access** reads paths and checks directory permissions from your browser. It performs no write and cannot certify the Spark network path.

![OneLake selection and PySpark preview](images/configuration.png)

Select **Save** to persist your plan. Inspect the generated cells or download the IPYNB. **Deploy** creates or links the matching notebook and offers scheduling options. Choose **Skip** for your first run. Neither saving nor deployment starts a transfer.

## Keep existing backups

To deploy a second notebook, change the selected sources or the destination, then click **Deploy**. The first notebook, its schedule and earlier recovery points remain available. Repeating the same configuration reuses the matching notebook. A pending job blocks another execution, not another deployment.

New backups use `<folder>/fabricpra/<plan-id>/<point-id>/Files/` and `Tables/`. For example, the file `Files/check/message.txt` retains its full path, and the Delta table `Tables/dbo/stores` retains its schema, table name and `_delta_log` directory.

An older notebook keeps writing `data/0`, `data/1`, etc. In **Notebooks**, select it and choose **Prepare new version**. This copies its sources and destination into an editable draft. Review the configuration and choose **Deploy**. Run and verify a backup before explicitly moving the existing trigger using **Assign existing**. Skip scheduling if you want to keep the old trigger untouched. Do not move or rename existing backup objects.

## Run once

Select **Execute** and confirm. Under **Executions**, find the job by its instance ID. An accepted request is not proof of completion. If a response is interrupted, check the notebook's job history in Fabric before clearing the pending request. Clearing the request does not cancel a job.

| Result | What to do |
| --- | --- |
| Verified | Review the source checks and receipt. Use **Test restore** to exercise the copy. |
| Partial | Inspect each failing source. Use an earlier verified copy for recovery. |
| Failed | Check the notebook's run details and access to both endpoints. |
| Unverified | The job lacks matching evidence. Refresh and check for a missing or invalid exit value. |

![A partial run with per-source checks](images/details.png)

## Rehearse recovery

Choose **Test restore** on a verified backup. Select a different workspace and a dedicated lakehouse. **Simulate** reads the manifest and checks paths, then lists the objects the notebook would create. **Continue** opens the confirmation screen. Cancel there to stop without creating a notebook.

![A read-only restore simulation](images/restore.png)

**Run restore test** uses Spark in the target workspace. Check its receipt and inspect the new objects. Keep the evidence you need before removing test data. **Recovery objectives** compares the age of the last verified point and the duration of its last verified exercise with your configured targets. Export a text or JSON report.

Select **Refresh RPO/RTO** inside the drawer to reload notebook jobs and receipts and recalculate both measurements in UTC. It keeps unsaved targets and table filters. A backup without a matching verified exercise has no measured RTO. Refreshing does not start a test.

![Recovery objectives with manual refresh and UTC measurement time](images/objectives.png)

## Schedule the next backup

In **Schedules**, create a draft or pick a deployed backup notebook. Use UTC daily, weekly or interval times. Check the next occurrences, the end date and the identity that will own the trigger. Save and confirm the trigger in the notebook's Fabric scheduler. A draft is a preview only. A paused or expired trigger will not protect new data.

The **Notebooks** tab shows links recorded by this item. A read failure never deletes a link. If an operator edits a notebook outside FabricPRA, review its code before running it again.
