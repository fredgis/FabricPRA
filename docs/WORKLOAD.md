# How a Microsoft Fabric workload works

A **workload** adds an application and its item types to the Fabric portal. An **item** is one saved instance in a workspace. A **job** is one execution on a supported item. In FabricPRA, the plan is the custom item, and the notebook is the item that actually runs.

| Part | In this project | Who owns it |
| --- | --- | --- |
| Workload | `Org.PRAZoneManager` | An administrator publishes its package in the tenant. |
| Custom item | `Org.PRAZoneManager.PRAZoneConfig` | An operator creates a recovery plan in a workspace. |
| Editor | `/PRAZoneConfig-editor/<item-id>` | The organization hosts the web application over HTTPS. |
| Execution | A `RunNotebook` instance | Fabric schedules and runs Spark, independently of the browser. |

## What the package contains

Fabric reads a NuGet archive. The `BE` directory describes workload and item identity. The `FE` directory describes the user experience. These are manifest contracts, not two web servers.

| Source | Purpose |
| --- | --- |
| [WorkloadManifest.xml](../Workload/Manifest/WorkloadManifest.xml) | Hosting type `FERemote`, workload identity, version, Entra app and HTTPS endpoint. |
| [Product.json](../Workload/Manifest/Product.json) | Catalog description, creation card, learning materials, screenshots and help links. |
| [PRAZoneConfigItem.xml](../Workload/Manifest/items/PRAZoneConfig/PRAZoneConfigItem.xml) | Fully qualified item type and category. |
| [PRAZoneConfigItem.json](../Workload/Manifest/items/PRAZoneConfig/PRAZoneConfigItem.json) | Editor route, creation callbacks and tab lifecycle actions. |

The installation ZIP includes the compiled web app in `site` and scripts that bind the manifest templates to your own hostname and client ID. Upload the **generated `.nupkg`** to Fabric. Publish the **contents of `site`** to your web host. Do not swap them.

## From New item to an open editor

1. The operator chooses **Create** or **Workspace > New item**, then **PRA recovery plan**. The host owns the naming dialog and item creation. Cancelling leaves the workspace unchanged.
2. The host sends `item.onCreationSuccess` with the new object ID. The [workload worker](https://github.com/fredgis/FabricPRA/blob/v0.5/Workload/Frontend/src/index.worker.ts) opens the editor route once. A failure produces a notification instead of submitting a second create request.
3. The portal embeds the [hosted application](https://github.com/fredgis/FabricPRA/blob/v0.5/Workload/Frontend/src/main.tsx) in an iframe. The [UI entry point](https://github.com/fredgis/FabricPRA/blob/v0.5/Workload/Frontend/src/index.ui.tsx) receives the theme and handles navigation and tab events. The surrounding header, search box and global navigation belong to Fabric.
4. The [Fabric adapter](https://github.com/fredgis/FabricPRA/blob/v0.5/Workload/Frontend/src/clients/FabricGateway.ts) checks the requested item, its workspace and permissions, then reads the definition. A new item with no `fabricpra.json` starts with an empty plan. A failed read is **not** an empty plan.
5. **Save** replaces only the plan part and verifies the revision. A different item opens with a fresh editor state. The host can ask whether a dirty tab may be destroyed before closing it.

## Why the browser can close during a backup

**Deploy** creates a native notebook. **Execute** requests one instance; **Schedules** configures native triggers. Fabric continues running those jobs even after the editor closes. Reopening the plan reads the job history, matches notebook and instance IDs, and checks returned receipts. A request from one notebook does not serialize execution of the others.

The browser worker handles host actions. It is not a background Spark runtime or a monitoring service. A separate optional process can persist history and evaluate alerts. See [Architecture](ARCHITECTURE.md) for the data path and trust boundaries.

## Identity and publication

The SDK requests delegated Entra access for Fabric and Storage separately. The browser never embeds account keys. The Spark run identity still needs the actual data permissions and network path. Giving a user permission to see a plan does not make its backing storage reachable.

Hosting changes can reach existing items on reload. Catalog or manifest changes require a higher package version and an admin upload. Reuse the same workload and item type so existing items keep their identity. The standalone `/demo` uses only in-memory data and does not test authentication or tenant activation.

## Continue

[Installation](INSTALLATION.md) · [First backup](QUICKSTART.md) · [Architecture](ARCHITECTURE.md) · [Microsoft Fabric Extensibility Toolkit](https://learn.microsoft.com/fabric/extensibility-toolkit/extensibility-toolkit-overview) · [Item manifest](https://learn.microsoft.com/fabric/extensibility-toolkit/manifest-item)
