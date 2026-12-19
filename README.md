![FabricPRA: OneLake backup and recovery for Microsoft Fabric](docs/images/banner.png)

[![Release v0.3](https://img.shields.io/badge/release-v0.3-117865)](https://github.com/fredgis/FabricPRA/releases/tag/v0.3)
[![License: MIT](https://img.shields.io/badge/license-MIT-354954)](LICENSE)
[![Microsoft Fabric](https://img.shields.io/badge/Microsoft_Fabric-Extensibility_Toolkit-117865)](https://learn.microsoft.com/fabric/extensibility-toolkit/extensibility-toolkit-overview)

**FabricPRA backs up OneLake files and Delta tables to Azure Data Lake Storage Gen2.** It runs PySpark notebooks in your Fabric workspace and checks the copy before offering a restore test. A completed Spark job alone does not count as a verified backup.

**[Open the live demo](https://pra.asmdb.cloud/demo)** · [Download v0.3](https://github.com/fredgis/FabricPRA/releases/download/v0.3/FabricPRA-v0.3.zip) · [Installation](#installation) · [First backup](docs/QUICKSTART.md) · [Roadmap](https://github.com/fredgis/FabricPRA/issues/26)

The demo uses sample data in your browser. It never accesses your tenant. Reload to reset it.

![Configuration: OneLake tree, five selected sources, ADLS Gen2 destination and generated PySpark cells](docs/images/configuration.png)

## Installation

### Try it locally

Use Node.js 22.12 or later. You don't need an Azure account for the demo.

```powershell
git clone --branch v0.3 --depth 1 https://github.com/fredgis/FabricPRA.git
Set-Location FabricPRA\Workload\Frontend
npm ci
npm run dev
```

Open [localhost:60006/demo](http://127.0.0.1:60006/demo). Use `?empty` for a blank plan or `?readonly` for the viewer experience.

### Install in your Fabric tenant

Download and extract the [installation kit](https://github.com/fredgis/FabricPRA/releases/tag/v0.3). You need PowerShell 7, Azure CLI, a verified Entra domain, HTTPS hosting, a Spark-enabled Fabric workspace and a private ADLS Gen2 container. [Prepare storage and permissions](docs/DEPLOYMENT.md#before-you-start) first.

1. Publish the **contents of `site`** to a dedicated host such as `pra.example.org`. Use one DNS label under your verified domain. Test `/demo` and `/close` over HTTPS.
2. From the extracted folder, sign in to the target tenant and build your package. Replace the example hostname.

```powershell
$tenant = Read-Host 'Entra tenant ID'
$hostname = 'pra.example.org'
az login --tenant $tenant --use-device-code --allow-no-subscriptions
$appId = .\build\scripts\Register.ps1 -TenantId $tenant -Hostname $hostname
.\build\scripts\Package.ps1 -AppId $appId -Hostname $hostname
```

3. A Fabric admin opens **OneLake catalog > Govern > Configurations > Workloads > Publish**, uploads `build\out\Org.PRAZoneManager.1.2.0.nupkg`, selects the version and chooses **Add**. Confirm **Active in tenant**, then create a **PRA recovery plan** in your workspace.

The GitHub release is **v0.3**, the Fabric package **1.2.0**. No App Service, Cosmos DB or client secret is required. [Installation and upgrades](docs/DEPLOYMENT.md)

## Upgrading from v0.2

Keep your plan and existing schedules. Change the selection or destination, then choose **Deploy** to add a second notebook without starting a job. New notebooks keep source names such as `Files/retail/orders.csv` and `Tables/dbo/stores` inside each recovery point. Old points remain readable in place. To use the new layout for a previously deployed notebook, select **Notebooks > Prepare new version** and [follow the upgrade steps](docs/QUICKSTART.md#keep-existing-backups).

## Which copy can I restore?

In this example, the 09:00 backup verified 47 of 48 files. FabricPRA keeps the 08:00 copy as the last verified point. Select **Review copy** to see which source failed, or **Test restore** to check a separate lakehouse before you write anything.

![Executions: the verified 08:00 recovery point remains available after a partial 09:00 copy](docs/images/executions.png)

| Inspect a partial copy | Simulate an isolated restore |
| --- | --- |
| [![Checks, file counts and receipt hash](docs/images/details.png)](docs/images/details.png) | [![Target workspace, lakehouse and new object paths](docs/images/restore.png)](docs/images/restore.png) |
| **Schedules** | **Notebooks** |
| [![UTC calendar with active triggers and a draft](docs/images/schedules.png)](docs/images/schedules.png) | [![Linked notebook, trigger and run history](docs/images/notebooks.png)](docs/images/notebooks.png) |

These screenshots come from the running v0.3 demo. Choose [**Recovery objectives > Refresh RPO/RTO**](docs/images/objectives.png) to read the latest job evidence without closing the drawer. **Execute** requests one run. A schedule without a notebook is a draft and cannot start a job.

## Scope

This is an independent, open-source pilot for selected files, folders and compatible Delta snapshots. Each backup has a new path and a SHA-256 manifest. Restore tests create new objects in **another workspace**. They do not replace production data or reconstruct reports, semantic models, permissions or Delta transaction history.

Private storage requires a network route from Spark **and** a separate route from the operator's browser for access checks and restore simulation. Review [limits and operating costs](docs/DEPLOYMENT.md#scope) before using real data.

[How it works](docs/IMPLEMENTATION_SUMMARY.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/fredgis/FabricPRA/issues/new) · [v0.1 archive](https://github.com/fredgis/FabricPRA/tree/v0.1) · [MIT license](LICENSE)
