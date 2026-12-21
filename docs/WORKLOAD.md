# How a Microsoft Fabric workload works

Choosing **New item > PRA recovery plan** creates a workspace item, not a backup. The item stores your plan. A separate Fabric notebook does the copying. A job is one execution of that notebook.

An administrator publishes a package that tells Fabric which item type to create and which HTTPS site to open. This guide explains how the site and Fabric interact. For deployment commands, see [Installation](INSTALLATION.md). For the backup files and integrity checks, see [Architecture](ARCHITECTURE.md).

| Part | In this project | Who owns it |
| --- | --- | --- |
| Workload | `Org.PRAZoneManager` | An administrator publishes its package in the tenant. |
| Custom item | `Org.PRAZoneManager.PRAZoneConfig` | An operator creates a recovery plan in a workspace. |
| Editor | `/PRAZoneConfig-editor/<item-id>` | The organization hosts the web application over HTTPS. |
| Execution | A `RunNotebook` instance | Fabric schedules and runs Spark, independently of the browser. |

## What the administrator publishes

There are two deployments. Your web host serves HTML, JavaScript, styles, screenshots and the embedded guides. The Fabric catalog takes a NuGet package containing metadata and artwork. The package format calls its folders `BE` and `FE`; this workload does not run a backend service on the web host.

| Source | Purpose |
| --- | --- |
| [WorkloadManifest.xml](../Workload/Manifest/WorkloadManifest.xml) | Hosting type `FERemote`, workload identity, version, Entra app and HTTPS endpoint. |
| [Product.json](../Workload/Manifest/Product.json) | Catalog description, creation card, learning materials, screenshots and help links. |
| [PRAZoneConfigItem.xml](../Workload/Manifest/items/PRAZoneConfig/PRAZoneConfigItem.xml) | Fully qualified item type and category. |
| [PRAZoneConfigItem.json](../Workload/Manifest/items/PRAZoneConfig/PRAZoneConfigItem.json) | Editor route, creation callbacks and tab lifecycle actions. |

`Package.ps1` places the caller's hostname and application ID in `BE/WorkloadManifest.xml`. It checks that the item type, creation card, editor route and icons agree, then copies the referenced artwork into `FE/Assets`. It also writes a SHA-256 file next to the package. The source templates keep their sample values.

| File or directory | Destination | Common mistake |
| --- | --- | --- |
| `FabricPRA-v0.9.zip` | Extract it on the machine you use for installation. | Uploading the entire ZIP to Fabric. |
| `site/` | Publish its contents at the root of your dedicated HTTPS site. | Publishing the parent folder so `/assets/` resolves to the wrong place. |
| `build/out/Org.PRAZoneManager.1.7.0.nupkg` | Upload your own generated package to the Fabric workload catalog. | Installing the CI reference package, which points to a fictitious site and identity. |

### Which version matters

[versions.json](../build/versions.json) records four independent values. Updating the website does not regenerate PySpark or change schedules.

| Setting | Value in this source tree | What it identifies |
| --- | --- | --- |
| `product` | `0.9.0` | Editor version shown in **About** |
| `fabric` | `1.7.0` | Default catalog package version. The v0.9 release ZIP defaults to `1.6.0`. Each new upload must use a higher version than the installed one. |
| `manifestSchema` | `2.0.0` | XML manifest format |
| `uxContract` | `1.100` | Frontend JSON contract |

The plan uses schema `2`. Newly deployed notebooks use generator `0.7.0`. Existing notebooks keep their own generator until an operator [reviews and confirms an upgrade](INSTALLATION.md#optional-changes-for-older-installations).

Select **About** beside **Help** for the editor version, GitHub repository, releases, issue tracker and MIT license. **Help > Open documentation** opens the four bundled guides.

![About FabricPRA with the project banner, editor version and open-source links](images/about.png)

## From New item to an open editor

1. The operator chooses **Create** or **Workspace > New item**, then **PRA recovery plan**. The host owns the naming dialog and item creation. Cancelling leaves the workspace unchanged.
2. On success the host sends `item.onCreationSuccess` with the new object's ID. The [workload worker](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/index.worker.ts) asks Fabric to open `/PRAZoneConfig-editor/<item-id>`. Two callbacks for the same item share the in-flight open request. On failure, the worker shows a notification rather than creating another item.
3. Fabric embeds the [application](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/main.tsx) in an iframe. The [UI entry point](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/index.ui.tsx) reads the host theme and subscribes to changes. Fabric draws the global navigation, search and workspace tabs. The ribbon and the five tabs below it belong to FabricPRA.
4. The [Fabric adapter](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/src/clients/FabricGateway.ts) resolves a single item ID, confirms its type and workspace, checks permissions and requests its definition. A new item may not have a plan part yet. A failed request or a definition from another workspace stops the load instead of creating an empty replacement.

The opening screen appears while the editor loads. **Opening the workspace** covers the connection and permission check. **Reading the backup plan** covers the item definition. If a read fails, **Retry** starts another read, not a Spark run. There is no timed delay or simulated percentage.

![The editor waiting for the plan definition in an isolated host fixture](images/opening.png)

The source tree opens unchecked even when the plan already has notebooks. **Load saved selection** brings the last saved sources into a draft. **Edit existing** loads the sources of a specific linked backup. Opening the editor does not save either choice. [How to edit a linked notebook](QUICKSTART.md#edit-an-existing-notebook)

## What the host asks the editor to do

The SDK starts a worker for host actions and a UI for the visible editor. The worker does not run Spark, poll job history or send background email. It can navigate even when the editor has not finished loading.

| Event | What FabricPRA does |
| --- | --- |
| `item.onCreationCancelled` | Returns without opening an editor or creating an item. |
| `item.onCreationFailure` | Reports the failure. Check the workspace before you try again. |
| `item.tab.canDeactivate` | Allows the operator to switch to a different Fabric tab. |
| `item.tab.canDestroy` | Reports that the tab cannot be destroyed while a draft is dirty or a write is in progress. This is a host check, not an autosave. |
| `item.tab.onDelete` or `item.tab.onDestroy` | Unmounts the editor. This handler never deletes ADLS data or cancels a running job. |
| `pra.openObjectives` | Opens the correct item with `view=objectives` and takes the owner to its monitored recovery scope. |

Opening another item through a same-origin navigation creates a new editor state. Switching between **Configuration**, **Executions**, **PRA Insights**, **Schedules** and **Notebooks** within one item does not. The ribbon stays mounted, so you can see a deployment finish from another tab. Choose **Set schedule** there if you want to configure the new notebook.

**PRA Insights** reads the plan's available job history. It does not deploy a report or semantic model. Open a [backup or table map](QUICKSTART.md#map-backups-and-tables) and export it locally as Markdown or JSON. The map describes recorded evidence, not a live storage check.

## What Save writes

Fabric returns the item definition as a collection of parts. FabricPRA owns one part, `fabricpra.json`. In the SDK payload the part looks like this, with the data abbreviated:

```json
{
  "path": "fabricpra.json",
  "payloadType": "InlineBase64",
  "payload": "<base64 of the UTF-8 plan>"
}
```

Base64 is a transport encoding, not encryption. The plan contains source paths, storage settings and resource IDs. Share it only with people who should see that information. The editor requests tokens at runtime and does not put them in the plan or generated notebook.

On save, the editor checks the current `revision`, preserves every unrelated part and writes a new revision. It reads the definition back before reporting success. If another editor saved first, reload the plan and reapply your changes. You cannot use a definition copied from a different item as a shortcut: the stored workspace and item IDs must match. Use **Export plan** and **Import plan** to move the selection, then bind each lakehouse in the destination workspace.

## Which action starts Spark

| Command | What it changes | Starts a job? |
| --- | --- | --- |
| Save | Plan definition in this workspace. | No |
| Generate or download | The local preview or a downloaded IPYNB file. | No |
| Deploy | Creates or reuses a native notebook and saves its link. | No |
| Confirm update | Changes the generated code under the existing notebook ID. Future triggers use that code. | No |
| Upgrade notebook | Opens the same review for a newer generator without changing the source selection. | No |
| Execute | Deploys if necessary, then requests one notebook job. | Yes |
| Run in Notebooks | Requests a job on the selected managed backup. | Yes |
| Run selective retry | Requests a new backup using the original data time and eligible source versions. | Yes |
| Refresh or export a map | Reads job evidence or downloads the selected map locally. | No |
| Save draft in Schedules | Stores a proposed rule with no live trigger. | No |
| Create schedule | Sets up a native trigger for a linked notebook. | At the scheduled time |
| Simulate | Reads the backup evidence, target permissions and destination paths. | No |
| Run restore test | Creates a restore notebook in a different workspace and requests its job. | Yes |

## Why the browser can close during a backup

Suppose you start one backup for orders and another for invoices. **Pending requests** shows two requests in the ribbon. Open it to see each notebook and its instance ID. When the invoices job finishes, its result clears only the invoices request. If Fabric returned no ID, review the job in Fabric before trying again. Neither closing the dialog nor closing the editor cancels the jobs.

The plan stores outstanding requests, not a complete run log. **Executions** reads job history and exit values from Fabric. A schedule can start a job without creating a request in the ribbon. The table follows each job while the [charts retain their previous reading](ARCHITECTURE.md#while-backups-overlap). ADLS keeps the recovery points independently of Fabric's history retention. Cosmos DB is optional.

The Jobs API addresses the notebook, not the custom plan. The paths below are relative to `https://api.fabric.microsoft.com/v1/workspaces/<workspace-id>/`. They explain what to look for in a trace. Do not replay a submission to find out whether it succeeded.

| Request | What comes back |
| --- | --- |
| `POST items` with type `Notebook` | An item or a long-running operation. Its operation ID tracks notebook creation. |
| `POST notebooks/<notebook-id>/updateDefinition` | Confirmation or an operation to poll. The notebook keeps its existing ID. |
| `POST items/<notebook-id>/jobs/RunNotebook/instances` | Acceptance and, when available, an instance URL. This is the Spark job ID. |
| `GET items/<notebook-id>/jobs/instances` | A page of job history. The editor follows continuation tokens. |
| `GET items/<notebook-id>/jobs/RunNotebook/schedules` | Native triggers visible to the caller. The editor compares them with the plan's rules. |

After a run finishes, the editor checks the exit value against the correct notebook revision. Only a valid receipt can establish a recovery point. For an example with a partial copy and an earlier usable point, see [the operator guide](QUICKSTART.md#read-the-charts).

The current notebook generator also writes `RECOVERY.txt` and `recovery.json` beside the backup in ADLS. Unlike a map exported from PRA Insights, these files travel with the point. You can [recover manually from ADLS](QUICKSTART.md#recover-manually-from-adls) even if the web host, plan and original workspace no longer exist.

## Identity and publication

The SDK asks Microsoft Entra for delegated access to Fabric and Azure Storage separately. The app registration identifies the workload. It does not turn the operator into a workspace contributor. Fabric decides whether the operator can read the item, create a notebook or run a job. Storage permissions and the client network decide whether the browser can read a manifest. The Spark run identity also needs its own route and data permissions. Review [who can do what](INSTALLATION.md#who-can-do-what) before you enable a trigger.

To update the editor, publish the site under the same hostname and reopen the item. To change a creation card, catalog image, endpoint or manifest, build a higher package version and have an administrator activate it. Keep `Org.PRAZoneManager` and `PRAZoneConfig` unchanged. You do not need to uninstall the workload or recreate workspace items.

## Check the right environment

| Environment | What it can tell you | What it cannot tell you |
| --- | --- | --- |
| [Standalone demo](https://pra.asmdb.cloud/demo) | How to select sources, read the timeline and try an interrupted restore. Reload resets its sample data. | Whether your tenant accepted the workload or Spark can write to your container. |
| [Browser host fixture](https://github.com/fredgis/FabricPRA/blob/v0.9/Workload/Frontend/tests/browser/host.spec.ts) | How the editor and worker respond to creation, cancellation, theme, focus and tab events on both supported parent origins. | Whether a signed-in user has permission in either portal. The fixture handles the requests locally. |
| Your Fabric workspace | Whether the catalog, Entra registration, host and permissions work together. | Whether your data can be recovered until you actually restore and read it back. |

Outside an iframe, `/PRAZoneConfig-editor/<item-id>` asks you to open the item from Fabric. It does not fall back to the demo. If the demo works but your item does not open, check the active package's hostname, the SPA fallback for the editor path, the allowed frame origins and the Entra redirects. If you can open the item but cannot run it, start with **Recheck permissions**.

## Microsoft references

[Fabric Extensibility Toolkit](https://learn.microsoft.com/fabric/extensibility-toolkit/extensibility-toolkit-overview) · [Item manifest](https://learn.microsoft.com/fabric/extensibility-toolkit/manifest-item)
