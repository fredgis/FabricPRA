![FabricPRA: OneLake backup and recovery for Microsoft Fabric](docs/images/banner.png)

[![Release v0.5](https://img.shields.io/badge/release-v0.5-117865)](https://github.com/fredgis/FabricPRA/releases/tag/v0.5)
[![License: MIT](https://img.shields.io/badge/license-MIT-354954)](LICENSE)
[![Microsoft Fabric](https://img.shields.io/badge/Microsoft_Fabric-Extensibility_Toolkit-117865)](https://learn.microsoft.com/fabric/extensibility-toolkit/extensibility-toolkit-overview)

**FabricPRA backs up OneLake files and Delta tables to Azure Data Lake Storage Gen2.** It runs PySpark notebooks in your Fabric workspace and checks the copy before offering a restore test. A completed Spark job alone does not count as a verified backup.

**[Open the demo](https://pra.asmdb.cloud/demo)** · [Download v0.5](https://github.com/fredgis/FabricPRA/releases/download/v0.5/FabricPRA-v0.5.zip) · [Installation](docs/INSTALLATION.md) · [First backup](docs/QUICKSTART.md) · [Architecture](docs/ARCHITECTURE.md) · [How a workload works](docs/WORKLOAD.md)

The demo uses sample data in your browser. It never accesses your tenant. Open **Executions** to explore the [light](docs/images/executions.png) and [dark](docs/images/executions-dark.png) views. Reload to reset the demo.

![Executions: the last verified point is 120 minutes old against a 60-minute target. Its restore test took 23 of the allowed 30 minutes.](docs/images/executions.png)

**Which copy can I restore?** At 10:00 UTC, the 09:00 backup has verified only 47 of 48 files. The 08:00 copy is still the latest usable point. Its age exceeds the recovery point objective (RPO) by an hour. Its restore test finished seven minutes inside the recovery time objective (RTO). **Refresh RPO/RTO** checks the latest evidence without starting a job.

## Documentation

| I want to… | Start here |
| --- | --- |
| Install, update or troubleshoot the workload | [Installation](docs/INSTALLATION.md) |
| Edit a notebook, monitor a run or rehearse recovery | [Operator guide](docs/QUICKSTART.md) |
| Understand the data path, evidence and optional workers | [Architecture](docs/ARCHITECTURE.md) · [Interactive diagram](https://fredgis.github.io/FabricPRA/diagrams/fabricpra.html) |
| Understand how Fabric hosts and opens custom items | [Workload guide](docs/WORKLOAD.md) |

The same four guides are bundled with the editor under **Help > Open documentation**. No popup or GitHub sign-in is needed.

## Installation

### Try it locally

Use Node.js 22.12 or later. You don't need an Azure account for the demo.

```powershell
git clone --branch v0.5 --depth 1 https://github.com/fredgis/FabricPRA.git
Set-Location FabricPRA\Workload\Frontend
npm ci
npm run dev
```

Open [localhost:60006/demo](http://127.0.0.1:60006/demo). Use `?empty` for a blank plan, `?readonly` for the viewer experience or `?interrupted` for a restore that needs to resume.

### Install in your Fabric tenant

Download and extract the [installation kit](https://github.com/fredgis/FabricPRA/releases/tag/v0.5). You need PowerShell 7, Azure CLI, a verified Entra domain, HTTPS hosting, a Spark-enabled Fabric workspace and a private ADLS Gen2 container. [Prepare storage and permissions](docs/INSTALLATION.md#before-you-start) first.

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

3. A Fabric admin opens **OneLake catalog > Govern > Configurations > Workloads > Publish**, uploads `build\out\Org.PRAZoneManager.1.4.0.nupkg`, selects the version and chooses **Add**. Confirm **Active in tenant**, then create a **PRA recovery plan** in your workspace.

The public ZIP contains the website and packaging tools. Keep your generated Fabric package private. The editor needs no App Service, Cosmos DB or client secret. [Installation and upgrades](docs/INSTALLATION.md)

## Update an existing deployment

Keep the same workload, hostname, plan and storage. Update the website, then reopen the plan. [Review the delegated shortcut permission](docs/INSTALLATION.md#upgrade) before a restore. Updating the editor does not redeploy notebooks or reassign schedules.

Choose **Configuration > Edit existing** to add or remove tables on a linked notebook. Review the changes and confirm the update. The Fabric ID, trigger bindings and earlier backup definitions stay in place. **New notebook** is a separate action. You can launch a different notebook while a run is active and refresh the history without starting another job.

## From OneLake to a recovery test

![Configuration: selected OneLake files and tables flow into PySpark and ADLS Gen2 alongside the notebook preview](docs/images/configuration.png)

**Configuration** keeps the OneLake tree, destination and generated notebook side by side. New copies preserve names such as `Files/retail/orders.csv` and `Tables/dbo/stores`. Export a selection to reuse it in a different workspace without copying live notebook or schedule IDs.

| Inspect a partial copy | Simulate an isolated restore |
| --- | --- |
| [![Checks, file counts and receipt hash](docs/images/details.png)](docs/images/details.png) | [![Target workspace, lakehouse and new object paths](docs/images/restore.png)](docs/images/restore.png) |
| **Schedules** | **Notebooks** |
| [![UTC calendar with active triggers and a draft](docs/images/schedules.png)](docs/images/schedules.png) | [![Linked notebook, trigger and run history](docs/images/notebooks.png)](docs/images/notebooks.png) |
| **Set targets and export evidence** | **Keep the previous windows in view** |
| [![Objectives, exercise freshness and reporting](docs/images/objectives.png)](docs/images/objectives.png) | [![Restore simulation layered over the copy detail and objectives](docs/images/overlays.png)](docs/images/overlays.png) |

These are screenshots of the running v0.5 demo. From **Recovery objectives > View copy > Test restore**, press **Esc** to go back one step. Unsaved targets, table filters and scroll position stay in place.

## Scope

This is an independent, open-source pilot for selected files, folders and compatible Delta snapshots. Each backup has a new path and a SHA-256 manifest. Restore tests create new objects in **another workspace**. They do not replace production data or reconstruct reports, semantic models, permissions or Delta transaction history.

Private storage requires a network route from Spark **and** a separate route from the operator's browser for access checks and restore simulation. Review [limits and operating costs](docs/INSTALLATION.md#scope) before using real data.

[Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/fredgis/FabricPRA/issues/new) · [Original screenshots](https://github.com/fredgis/FabricPRA/tree/v0.1/images) · [MIT license](LICENSE)
