![FabricPRA: OneLake backup and recovery for Microsoft Fabric](docs/images/banner.png)

[![Release v0.9](https://img.shields.io/badge/release-v0.9-117865)](https://github.com/fredgis/FabricPRA/releases/tag/v0.9)
[![License: MIT](https://img.shields.io/badge/license-MIT-354954)](LICENSE)
[![Microsoft Fabric](https://img.shields.io/badge/Microsoft_Fabric-Extensibility_Toolkit-117865)](https://learn.microsoft.com/fabric/extensibility-toolkit/extensibility-toolkit-overview)

FabricPRA backs up OneLake files and Delta tables to Azure Data Lake Storage Gen2. Pick what to protect in your Fabric workspace, run a PySpark notebook and test the copy in a separate lakehouse. The execution history distinguishes a finished Spark job from a backup you can restore.

[Open PRA Insights](https://pra.asmdb.cloud/demo?view=insights) · [Download v0.9](https://github.com/fredgis/FabricPRA/releases/download/v0.9/FabricPRA-v0.9.zip) · [Install in Fabric](docs/INSTALLATION.md) · [Make a backup](docs/QUICKSTART.md) · [Architecture](docs/ARCHITECTURE.md) · [How a workload works](docs/WORKLOAD.md)

**If the source workspace is unavailable**, open `<folder>/fabricpra/catalog/` in the backup container. Each entry identifies a backup by UTC date, outcome, workspace, plan and notebook. Follow the path to `RECOVERY.txt` for the original lakehouse names, table schemas and file destinations. You can [recover manually from ADLS](docs/QUICKSTART.md#recover-manually-from-adls) without the original site, Fabric plan or Cosmos DB. New backup notebooks write these files automatically. [Upgrade existing notebooks](docs/INSTALLATION.md#upgrade) to get them on future runs.

## Trace a backup or a table

[PRA Insights](https://pra.asmdb.cloud/demo?view=insights) shows the backup history Fabric still holds for the open plan. The demo uses sample data in your browser and never connects to your tenant. Select an outcome to filter the list, a duration bar to open that backup, or a volume ribbon's source to trace its copies.

![PRA Insights: backup outcomes, duration, Delta coverage and the volume each source contributes](docs/images/insights.png)

| By backup | By table |
| --- | --- |
| [![One backup and its source checks and ADLS paths](docs/images/backup-map.png)](docs/images/backup-map.png) | [![One Delta table across notebooks, versions and recovery points](docs/images/table-map.png)](docs/images/table-map.png) |
| Pick a run to see its OneLake objects and the paths recorded for that point. | Pick a table to find its versions, backup jobs and verified copies, even after a notebook edit. |

Select a branch to change direction. **Export Markdown** includes a Mermaid diagram and a text table. **Export JSON** provides the same mapping for tools. These downloads stay local and may contain private paths and identifiers. [How to read a map](docs/QUICKSTART.md#map-backups-and-tables)

## Follow executions

Open **Executions** to inspect the result of a specific job, or [view the same screen in dark mode](docs/images/executions-dark.png).

![Executions: the selected backup is two hours old. Its restore test took 23 of the allowed 30 minutes.](docs/images/executions.png)

At 10:00 UTC the latest finished attempt checked only 47 of 48 files successfully. The 08:00 copy is the one you can restore. It misses the one-hour recovery point objective (RPO), but its restore test met the 30-minute recovery time objective (RTO).

Running several backups at once? Open **Pending requests** in the ribbon for their notebook names, job IDs and status. History updates as each job finishes. The charts keep the previous reading until the last overlapping backup finishes, then update automatically. A new verified point needs its own restore test before it has an RTO. [How the gauges work](docs/ARCHITECTURE.md#which-backup-the-gauges-describe)

![Two requests in one ribbon control with their individual job IDs and UTC request times](docs/images/requests.png)

## Documentation

| Task | Guide |
| --- | --- |
| Install, update or troubleshoot the workload | [Installation](docs/INSTALLATION.md) |
| Edit a notebook, monitor a run or rehearse recovery | [Operator guide](docs/QUICKSTART.md) |
| Understand the data path, evidence and optional workers | [Architecture](docs/ARCHITECTURE.md) · [Interactive diagram](https://fredgis.github.io/FabricPRA/diagrams/fabricpra.html) |
| Understand how Fabric hosts and opens custom items | [Workload guide](docs/WORKLOAD.md) |

**Help > Open documentation** opens all four guides inside the editor. Select [About](docs/images/about.png) beside **Help** for the installed editor version, GitHub repository, releases, issues and MIT license.

## Installation

### Try it locally

Use Node.js 22.12 or later. You don't need an Azure account for the demo.

```powershell
git clone --branch v0.9 --depth 1 https://github.com/fredgis/FabricPRA.git
Set-Location FabricPRA\Workload\Frontend
npm ci
npm run dev
```

Open [localhost:60006/demo](http://127.0.0.1:60006/demo). Try `?empty` for an empty plan, `?readonly` for a viewer, `?interrupted` to resume a restore, or `?slowDeploy` to follow a deployment while you change tabs. Reload to reset the demo.

### Install in your Fabric tenant

Download and extract the [installation kit](https://github.com/fredgis/FabricPRA/releases/tag/v0.9). You need PowerShell 7, Azure CLI, a verified Entra domain, HTTPS hosting, a Fabric workspace that can run Spark and a private ADLS Gen2 container. [Prepare storage and permissions](docs/INSTALLATION.md#before-you-start) first.

1. Publish the **contents of `site`** to a dedicated host such as `pra.example.org`. Use one DNS label under your verified domain. Test `/demo` and `/close` over HTTPS.
2. From the extracted folder, sign in to the target tenant and build your package. Replace the example hostname.

```powershell
$tenant = Read-Host 'Entra tenant ID'
$hostname = 'pra.example.org'
$env:AZURE_CONFIG_DIR = Join-Path $HOME '.azure-fabricpra'
az login --tenant $tenant --use-device-code --allow-no-subscriptions
$appId = .\build\scripts\Register.ps1 -TenantId $tenant -Hostname $hostname
.\build\scripts\Package.ps1 -AppId $appId -Hostname $hostname
```

3. A Fabric admin opens **OneLake catalog > Govern > Configurations > Workloads > Publish**, uploads `build\out\Org.PRAZoneManager.1.6.0.nupkg`, selects the version and chooses **Add**. Confirm **Active in tenant**, then create a **PRA recovery plan** in your workspace.

The public ZIP contains the website and packaging tools. Keep your generated Fabric package private. The editor needs no App Service, Cosmos DB or client secret. [Installation and upgrades](docs/INSTALLATION.md)

## Update an existing deployment

From v0.7 or v0.8, publish only the v0.9 website at the same hostname. Reopen the plan and check **About** for version `0.9.0`. No catalog upload or notebook update is required. Existing jobs continue in Fabric. [Upgrading from an older version](docs/INSTALLATION.md#upgrade)

## Pick the right notebook

Configuration opens with [an unchecked tree](docs/images/new-notebook.png). The account and container stay in place. Use **Select all** or **Deselect all** under an expanded lakehouse, or choose **Load saved selection** to start from the last saved sources. To change what a scheduled notebook copies, choose **Edit existing** and [review the proposed changes](docs/images/edit-notebook.png). Fabric keeps the notebook ID and schedule bindings.

While Fabric creates a notebook, the progress indicator stays in the ribbon. If you switch tabs, **Set schedule** appears there when the notebook is ready. The editor won't interrupt you with a dialog on a different tab.

![Deployment progress above the current execution history](docs/images/deploying.png)

## From OneLake to a recovery test

![Configuration: selected OneLake files and tables flow into PySpark and ADLS Gen2 alongside the notebook preview](docs/images/configuration.png)

Your backup keeps paths such as `Files/retail/orders.csv` and `Tables/dbo/stores`. To reuse a selection in another workspace, export it and choose the destination lakehouses when you import. The template leaves notebook and schedule IDs behind.

| Inspect a partial copy | Simulate an isolated restore |
| --- | --- |
| [![Checks, file counts and receipt hash](docs/images/details.png)](docs/images/details.png) | [![Target workspace, lakehouse and new object paths](docs/images/restore.png)](docs/images/restore.png) |
| **Schedules** | **Notebooks** |
| [![UTC calendar with active triggers and a draft](docs/images/schedules.png)](docs/images/schedules.png) | [![Linked notebook, trigger and run history](docs/images/notebooks.png)](docs/images/notebooks.png) |
| **Set targets and export evidence** | **Keep the previous windows in view** |
| [![Objectives, exercise freshness and reporting](docs/images/objectives.png)](docs/images/objectives.png) | [![Restore simulation layered over the copy detail and objectives](docs/images/overlays.png)](docs/images/overlays.png) |

In **Schedules**, the colored dot follows a notebook from the list to its calendar slots and next runs. **Earlier planned** marks a slot that has passed, not a successful run. Check Executions for the result.

The screenshots show the running demo. To try a restore, open **Recovery objectives > View copy > Test restore**. Press **Esc** to step back without losing your unsaved targets, table filters or scroll position.

## Scope

FabricPRA is an independent, MIT-licensed project for selected files, folders and compatible Delta snapshots. Each backup has a new path and a SHA-256 manifest. Restore tests create new objects in **another workspace**. They do not replace production data or reconstruct reports, semantic models, permissions or Delta transaction history.

Private storage requires a network route from Spark **and** a separate route from the operator's browser for access checks and restore simulation. Review [limits and operating costs](docs/INSTALLATION.md#scope) before using real data.

[Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/fredgis/FabricPRA/issues/new) · [Original screenshots](https://github.com/fredgis/FabricPRA/tree/v0.1/images) · [MIT license](LICENSE)
