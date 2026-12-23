![FabricPRA: OneLake backup and recovery for Microsoft Fabric](docs/images/banner.png)

# FabricPRA

FabricPRA is an open-source disaster recovery workload for Microsoft Fabric. You choose which OneLake files, folders and Delta tables to back up. A Spark notebook copies them to your private Azure Data Lake Storage Gen2 (ADLS) container.

You can test a restore in another workspace without overwriting the originals. Each Delta table comes back as a snapshot without transaction history. You handle failover and recreate reports, semantic models and permissions separately.

## Architecture

```mermaid
flowchart LR
  subgraph source["Fabric · Source workspace"]
    plan["FabricPRA<br/>Recovery plan"] -. Deploy .-> backup["Backup notebook<br/>Manual or scheduled"]
    lake[("OneLake<br/>Files and Delta tables")] --> backup
  end

  backup -->|Copy and verify| store[("ADLS Gen2<br/>Backups and manifests")]

  subgraph recovery["Fabric · Recovery workspace"]
    restore["Restore notebook"] --> target[("Test lakehouse")]
  end

  store -->|Verified copy| restore

  classDef data fill:#DDF4EC,stroke:#11806A,color:#084C41
  class lake,backup,restore,target data
  style plan fill:#006C61,stroke:#004C44,color:#FFFFFF
  style store fill:#EAF4FF,stroke:#0078D4,color:#12395B
  style source fill:transparent,stroke:#109383,stroke-width:2px,stroke-dasharray:6 4
  style recovery fill:transparent,stroke:#0078D4,stroke-width:2px,stroke-dasharray:6 4
```

## From OneLake to a tested copy

In your source workspace, choose **New item > PRA recovery plan** and give the plan a name. For a first backup, try one small file and one Delta table in a test lakehouse. The screenshots use example resource names and IDs.

![FabricPRA opening the source workspace](docs/images/readme/opening.png)

### 1. Choose what to back up

In [Configuration](docs/QUICKSTART.md#configure-a-plan), choose **New notebook**, select your sources and enter the ADLS account, container and folder. Review the generated PySpark, then select **Deploy**. This creates or links the notebook without running it. When FabricPRA asks about scheduling, choose **Skip** for now.

If you've already deployed a notebook, choose [Edit existing](docs/QUICKSTART.md#edit-an-existing-notebook) to change its sources while keeping its ID and schedules.

![Configuration in Edit existing mode with 40 Delta tables, one folder and the PySpark preview](docs/images/readme/configuration.png)

### 2. Run the backup and check the result

Select **Execute** and confirm with **Run backup**. Look for **Verified** in [Executions](docs/QUICKSTART.md#run-once). Fabric can mark a Spark job **Completed** even if the copy failed a check.

The verified copy below is 2 hours and 15 minutes old. It misses the one-hour recovery point objective (RPO). FabricPRA shows **Not measured** for the 30-minute recovery time objective (RTO) because it has no matching restore test for this copy.

![Executions showing the age of the verified copy, the unmeasured restore time and the job history](docs/images/readme/executions.png)

### 3. Restore into a separate workspace

In **Executions**, select the notebook name to open the backup map. Check the file counts and Delta versions for the objects you need. The right column shows their paths in ADLS.

![Backup map linking a verified notebook run to OneLake objects, file checks and ADLS paths](docs/images/readme/backup-map.png)

Close the map, open **Details** for that run and choose [Test restore](docs/QUICKSTART.md#rehearse-recovery). Select the recovery workspace and lakehouse. **Simulate** shows the proposed paths without writing any data. If they look right, select **Continue > Run restore test** and inspect the recovered files and tables.

### 4. Schedule the next backup

Once you've checked the restored data, open [Schedules](docs/QUICKSTART.md#schedule-the-next-backup) and choose **New schedule**. Select the notebook, set the recurrence in UTC and confirm the trigger in Fabric. The calendar shows planned times. Check **Executions** to see what actually ran.

![Schedules showing four active rules, upcoming runs and a weekly UTC calendar color-coded by notebook](docs/images/readme/schedules.png)

## Which copy would you restore?

Open **PRA Insights** and check **Delta table coverage**. All 53 tables in this plan have a verified copy, but even the newest copies are more than an hour old.

![PRA Insights showing 10 verified backups in 12 attempts, table coverage and verified volume by source](docs/images/readme/insights.png)

Choose **By table** and select a table to compare its copies. All seven files for `dbo.order_lines` passed verification in each of the five runs below. One backup was **Partial**, so only four recovery points are usable.

![Table map showing four verified backups and one partial backup of the same Delta table](docs/images/readme/table-map.png)

Select a notebook to see the other objects in that backup. You can [export either map](docs/QUICKSTART.md#map-backups-and-tables) as Markdown or JSON.

To try this in the [browser demo](https://pra.asmdb.cloud/demo?view=insights), search for `dbo.t_region` under **By table**. Use the **08:00 UTC** copy. The 09:00 run is newer, but only 47 of 48 files passed verification.

## Guides

In the editor, **Help > Open documentation** opens all four guides.

| Task | Where to start |
| --- | --- |
| Set up or update a tenant | [Prerequisites](docs/INSTALLATION.md#before-you-start) · [Limits and costs](docs/INSTALLATION.md#scope) · [Upgrade](docs/INSTALLATION.md#upgrade) |
| Operate a plan | [First backup](docs/QUICKSTART.md) · [Edit a notebook](docs/QUICKSTART.md#edit-an-existing-notebook) · [Read the charts](docs/QUICKSTART.md#read-the-charts) |
| Understand the system | [How Fabric hosts the workload](docs/WORKLOAD.md) · [Backup architecture](docs/ARCHITECTURE.md) · [Interactive diagram](https://fredgis.github.io/FabricPRA/diagrams/fabricpra.html) |
| Investigate a problem | [Installation and access](docs/INSTALLATION.md#troubleshooting) · [Unexpected job results](docs/ARCHITECTURE.md#where-to-investigate) |
| Work on the project | [Run locally and contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/fredgis/FabricPRA/issues/new) · [MIT license](LICENSE) |

Before reporting an issue, open **About** next to **Help** to check which version of the editor you're running.

![About FabricPRA with the editor version, MIT license and links to the GitHub repository, releases and issues](docs/images/readme/about.png)

[Try the demo](https://pra.asmdb.cloud/demo) · [Install in Fabric](docs/INSTALLATION.md) · [Download v0.9](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip) ([SHA-256](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip.sha256))
