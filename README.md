![FabricPRA: OneLake backup and recovery for Microsoft Fabric](docs/images/banner.png)

# FabricPRA

FabricPRA is an open-source disaster recovery workload for Microsoft Fabric. You choose which OneLake files, folders and Delta tables to back up. A Spark notebook copies them to your private Azure Data Lake Storage Gen2 (ADLS) container.

You can test a restore in another workspace without overwriting the originals. Each Delta table comes back as a snapshot without transaction history. You handle failover and recreate reports, semantic models and permissions separately.

[Try the demo](https://pra.asmdb.cloud/demo) · [Install in Fabric](docs/INSTALLATION.md) · [Download v0.9](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip) ([SHA-256](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip.sha256))

> **Source workspace unavailable?** In the backup container, open `<folder>/fabricpra/catalog/`. Pick a `VERIFIED` entry for the data you need and follow its `Open` path to `RECOVERY.txt`. You can [recover directly from ADLS](docs/QUICKSTART.md#recover-manually-from-adls) without the original workload or Cosmos DB.

## From OneLake to a tested copy

These screenshots show the demo, which runs in your browser without connecting to your tenant. For your first backup in Fabric, try one small file and one Delta table in a test lakehouse.

### 1. Choose what to back up

In [Configuration](docs/QUICKSTART.md#configure-a-plan), select your sources and enter the ADLS account, container and folder. Review the generated PySpark, then select **Deploy**. This creates or links the notebook without running it. When FabricPRA asks about scheduling, choose **Skip** for now.

![Configuration with the OneLake tree, ADLS destination and generated notebook side by side](docs/images/configuration.png)

### 2. Run the backup and check the result

Select **Execute** and confirm with **Run backup**. Look for **Verified** in [Executions](docs/QUICKSTART.md#run-once). Fabric can mark a Spark job **Completed** even if the copy failed a check.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/executions-dark.png">
  <img src="docs/images/executions.png" alt="Executions shows a two-hour-old verified copy and a 23-minute restore test above the job history.">
</picture>

### 3. Restore into a separate workspace

Open a verified copy and choose [Test restore](docs/QUICKSTART.md#rehearse-recovery). Select the recovery workspace and lakehouse. **Simulate** shows the proposed paths without writing any data. If they look right, select **Continue > Run restore test** and inspect the recovered files and tables.

![Restore simulation with the target lakehouse and the paths for five objects](docs/images/restore.png)

### 4. Schedule the next backup

Once you've checked the restored data, open [Schedules](docs/QUICKSTART.md#schedule-the-next-backup) and choose **New schedule**. Select the notebook, set the recurrence in UTC and confirm the trigger in Fabric. The calendar shows planned times. Check **Executions** to see what actually ran.

![Weekly UTC calendar with a different color for each notebook and a list of upcoming runs](docs/images/schedules.png)

## Which copy would you restore?

In the demo, use the **08:00 UTC** copy. The 09:00 run is newer, but only 47 of 48 files passed verification, so the result is **Partial**.

At 10:00, the verified data is two hours old. It misses the one-hour recovery point objective (RPO). The restore test took 23 minutes, within the 30-minute recovery time objective (RTO).

To see where the data went, open [PRA Insights](https://pra.asmdb.cloud/demo?view=insights), choose **By table** and select `dbo.t_region`. Follow the 08:00 run to see every object in that backup and its ADLS path. You can [export either map](docs/QUICKSTART.md#map-backups-and-tables) as Markdown or JSON.

![PRA Insights showing backup outcomes, durations, Delta table coverage and verified volume by source](docs/images/insights.png)

## Guides

In the editor, **Help > Open documentation** opens all four guides.

| Task | Where to start |
| --- | --- |
| Set up or update a tenant | [Prerequisites](docs/INSTALLATION.md#before-you-start) · [Limits and costs](docs/INSTALLATION.md#scope) · [Upgrade](docs/INSTALLATION.md#upgrade) |
| Operate a plan | [First backup](docs/QUICKSTART.md) · [Edit a notebook](docs/QUICKSTART.md#edit-an-existing-notebook) · [Read the charts](docs/QUICKSTART.md#read-the-charts) |
| Understand the system | [How Fabric hosts the workload](docs/WORKLOAD.md) · [Backup architecture](docs/ARCHITECTURE.md) · [Interactive diagram](https://fredgis.github.io/FabricPRA/diagrams/fabricpra.html) |
| Investigate a problem | [Installation and access](docs/INSTALLATION.md#troubleshooting) · [Unexpected job results](docs/ARCHITECTURE.md#where-to-investigate) |
| Work on the project | [Run locally and contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/fredgis/FabricPRA/issues/new) · [MIT license](LICENSE) |
