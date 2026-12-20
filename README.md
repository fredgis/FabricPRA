![FabricPRA: OneLake backup and recovery for Microsoft Fabric](docs/images/banner.png)

# FabricPRA

FabricPRA is an open-source disaster recovery workload for Microsoft Fabric. A Spark notebook copies selected OneLake files, folders and Delta tables to private Azure Data Lake Storage Gen2 (ADLS). You can test the copy in a separate workspace without overwriting the source.

The backup covers lakehouse data, not the whole workspace. Delta tables come back as snapshots without transaction history. You handle failover and recreate reports, semantic models and permissions separately.

[Try the demo](https://pra.asmdb.cloud/demo) · [Install in Fabric](docs/INSTALLATION.md) · [Download v0.9](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip) ([SHA-256](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip.sha256))

> **Source workspace unavailable?** Open `<folder>/fabricpra/catalog/` in your backup container. Choose a `VERIFIED` entry for the data you need and follow its `Open` path to `RECOVERY.txt`. The [manual recovery procedure](docs/QUICKSTART.md#recover-manually-from-adls) works without the original workload or Cosmos DB.

## From OneLake to a tested copy

Once an administrator has installed the workload, start with one small file and one Delta table in a test lakehouse.

1. [Configure the plan](docs/QUICKSTART.md#configure-a-plan). Choose the sources and a private ADLS destination. **Deploy** creates or links a notebook without running it.
2. [Run the backup](docs/QUICKSTART.md#run-once). Choose **Execute**, then **Run backup**. In **Executions**, check for **Verified**. A completed Spark job alone does not prove the copy passed its checks.
3. [Test the restore](docs/QUICKSTART.md#rehearse-recovery). Select a verified point, simulate the restore in another workspace, then run the test and inspect the recovered data.
4. [Schedule the notebook](docs/QUICKSTART.md#schedule-the-next-backup). Confirm the trigger in Fabric. Scheduled jobs run even when the editor is closed.

## Which copy would you restore?

In the demo, the 09:00 UTC backup verified 47 of 48 files. That makes it **Partial**. The 08:00 copy remains the last verified point for that notebook. At 10:00, the data is two hours old, beyond the one-hour recovery point objective (RPO). Its 23-minute restore test met the 30-minute recovery time objective (RTO).

![PRA Insights showing backup outcomes, durations, Delta table coverage and verified volume by source](docs/images/insights.png)

Open [PRA Insights](https://pra.asmdb.cloud/demo?view=insights) and choose **By table**. Select `dbo.t_region`, then the 08:00 run to see the other objects in that backup and their ADLS paths. You can [export either map](docs/QUICKSTART.md#map-backups-and-tables) as Markdown or JSON. The demo uses sample data in your browser and never connects to your tenant.

## Guides

In the editor, **Help > Open documentation** opens the four bundled guides.

| Task | Where to start |
| --- | --- |
| Set up or update a tenant | [Prerequisites](docs/INSTALLATION.md#before-you-start) · [Limits and costs](docs/INSTALLATION.md#scope) · [Upgrade](docs/INSTALLATION.md#upgrade) |
| Operate a plan | [First backup](docs/QUICKSTART.md) · [Edit a notebook](docs/QUICKSTART.md#edit-an-existing-notebook) · [Read the charts](docs/QUICKSTART.md#read-the-charts) |
| Understand the system | [How Fabric hosts the workload](docs/WORKLOAD.md) · [Backup architecture](docs/ARCHITECTURE.md) · [Interactive diagram](https://fredgis.github.io/FabricPRA/diagrams/fabricpra.html) |
| Investigate a problem | [Installation and access](docs/INSTALLATION.md#troubleshooting) · [Unexpected job results](docs/ARCHITECTURE.md#where-to-investigate) |
| Work on the project | [Run locally and contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/fredgis/FabricPRA/issues/new) · [MIT license](LICENSE) |
