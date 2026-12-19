# Install FabricPRA in one tenant

This guide installs the workload for one organization. To explore the UI without Azure, use the [standalone demo](https://pra.asmdb.cloud/demo). For the component model, see [How a workload works](WORKLOAD.md). For existing installations, go to [Upgrade](#upgrade).

**What you will deploy:** one dedicated HTTPS site, one secretless Entra registration and one Fabric catalog package. Your workspaces supply the notebooks, Spark and OneLake. A private ADLS Gen2 container stores backup points. There is no public API server to install.

## Before you start

| Requirement | What to prepare |
| --- | --- |
| Fabric | A supported active capacity, a source workspace with a lakehouse, and a Fabric admin who can publish additional workloads. For restore tests, use another workspace with its own test lakehouse. |
| Microsoft Entra | A verified custom domain and permission to register an application, create its service principal and review delegated permissions. |
| Hosting | A dedicated HTTPS hostname **one label** below that verified domain, for example `pra.example.org` under `example.org`. Default cloud hostnames and `onmicrosoft.com` are not substitutes. |
| Storage | An ADLS Gen2 account with hierarchical namespace enabled, a private container and an existing folder. Select the region and redundancy for your recovery policy. |
| Tools | PowerShell 7 and Azure CLI. The prebuilt kit does not require Node.js for packaging. A local build uses Node.js 22.12+, Python 3 and Chromium. |

### Prepare the workspaces and storage

1. In the Fabric admin portal, confirm additional workloads are allowed for your pilot users. Assign an active Spark-capable capacity to the source workspace. Create or choose a source lakehouse with a small test file and a simple Delta table. Prepare a **separate** workspace and lakehouse for recovery tests.
2. In Azure, create or select a storage account with **hierarchical namespace** enabled. Create a private container (for example `backups`) and a directory (for example `pra`). Choose redundancy and region deliberately: the storage account is where the independent recovery points will live.
3. Under **Access control (IAM)**, grant the run identity source read and backup read/write, for example **Storage Blob Data Contributor** scoped to a dedicated container. When using ACLs, allow directory traversal. The test identity also needs target notebook creation, target lakehouse write, backup read and permission to write a separate receipt. Avoid broad account keys and do not place secrets in notebooks.
4. For private storage, create the managed endpoints listed below in both workspaces, approve the requests under **Storage account > Networking > Private endpoint connections**, then verify both clients. A working operator browser does not prove Spark connectivity.

### Network paths

Spark and your browser are separate clients. Test both. Neither the public demo nor the static host needs a storage role.

| Client | Required path |
| --- | --- |
| Source and recovery Spark workspaces | OneLake and the storage account. On a private account, create and approve Fabric managed private endpoints for **dfs** and **blob** in each workspace. Check that each endpoint is `Succeeded` and `Approved`. |
| Operator browser | Fabric APIs, OneLake, the ADLS **dfs** endpoint and, for report archiving, the **blob** endpoint. For private storage use an approved network path and private DNS on the operator's device. A managed endpoint in Fabric does not give the browser access. |

For browser access, set Blob service CORS to the exact frontend origin, such as `https://pra.example.org`. Allow `GET`, `HEAD`, `OPTIONS`, request headers `authorization`, `content-type`, `range`, `if-none-match`, `x-ms-*`, and expose `ETag`, `Content-Length`, `x-ms-request-id`, `x-ms-continuation`. CORS does not grant access. Keep anonymous blob access off. If a browser cannot read the manifest, simulation must stop. Do not open the storage firewall to work around this.

For **Archive in ADLS** or **Share incident state in ADLS**, allow `PUT` and the request header `if-match` from that exact origin and expose `x-ms-expiry-time`. Archives use create-only writes and expiry. The shared inbox uses conditional ETag updates. Cleanup only targets separately authorized OneLake test files. Do not add `DELETE` to the backup account's CORS rule for cleanup.

For **Azure portal > Storage browser**, select **Microsoft Entra user account**. The operator needs both a management-plane Reader role (or equivalent) and data access. On a dedicated account, Storage Blob Data Reader at account scope lets them list containers and blobs. If your organization uses an [enforced network security perimeter](https://learn.microsoft.com/azure/storage/common/storage-network-security-perimeter), the operator's egress address must also be authorized. Otherwise use the private route. A change of network or VPN can change that address.

## 1. Host the frontend

Download `FabricPRA-v0.5.zip` and its `.sha256` file from the [release](https://github.com/fredgis/FabricPRA/releases/tag/v0.5). Verify the archive before extracting it:

```powershell
$zip = 'FabricPRA-v0.5.zip'
$expected = ((Get-Content "$zip.sha256" -Raw) -split '\s+')[0]
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $expected) { throw 'Checksum mismatch' }
Expand-Archive $zip -DestinationPath FabricPRA
Set-Location FabricPRA
```

Publish **only the contents of `site`** at the root of a dedicated host. For Azure Static Web Apps, create an empty app, map a CNAME to its default hostname and add the custom domain in Azure. Wait for the managed certificate. Use your normal deployment process or the [official SWA CLI](https://learn.microsoft.com/azure/static-web-apps/static-web-apps-cli-deploy). If your environment supplies `SWA_CLI_DEPLOYMENT_TOKEN` through an approved secret store, an example is:

```powershell
npm exec --yes --package=@azure/static-web-apps-cli@2.1.0 -- swa deploy .\site --env production --no-use-keychain
```

The included `staticwebapp.config.json` routes the editor and `/close` to `index.html`. For other hosts, supply equivalent SPA routing, retain the Fabric frame allowlist and do not set a conflicting `X-Frame-Options: DENY` or `SAMEORIGIN`. Check these routes on your custom hostname:

| Path | Expected outside Fabric |
| --- | --- |
| `/demo` | The four tabs and a **Demo** label. |
| `/PRAZoneConfig-editor/<guid>` | A prompt to open the item in Fabric, never an automatic demo fallback. |
| `/close` | A short message or a closed sign-in popup. |

## 2. Register and package

Run the following in the extracted directory, using your own tenant ID and hostname. To avoid changing a different Azure CLI profile, set `AZURE_CONFIG_DIR` to a dedicated directory first.

```powershell
$tenant = Read-Host 'Entra tenant ID'
$hostname = 'pra.example.org'
$env:AZURE_CONFIG_DIR = Join-Path $HOME '.azure-fabricpra'
az login --tenant $tenant --use-device-code --allow-no-subscriptions
$appId = .\build\scripts\Register.ps1 -TenantId $tenant -Hostname $hostname
.\build\scripts\Package.ps1 -AppId $appId -Hostname $hostname
```

`Register.ps1` verifies the parent domain and provisions a secretless SPA registration named `FabricPRA (Org.PRAZoneManager)`. It exposes `FabricWorkloadControl` and preauthorizes the Fabric host clients. It does **not** grant organization-wide consent. Review the delegated permissions before use:

| Resource | Delegated permissions |
| --- | --- |
| Power BI / Fabric | `Fabric.Extend`, `Workspace.Read.All`, `Item.ReadWrite.All`, `Item.Execute.All`, `OneLake.Read.All` (requested separately when listing target shortcuts) |
| Azure Storage | `user_impersonation` for OneLake and ADLS, subject to the user's storage permissions |

The SDK requests separate tokens for Fabric and Storage. These delegated scopes can cover other items accessible to that user. Follow your organization's consent policy. A user may be prompted at first use. Admin consent is a separate decision, not a packaging prerequisite.

For `pra.example.org`, the application ID URI is `https://example.org/fe/be/Org.PRAZoneManager/1`. The SPA redirects include `https://pra.example.org/close` and the Fabric and Power BI `workloadSignIn` routes for this tenant. On reuse, verify these settings and the requested permissions in Entra. Do not reuse another workload's registration.

`Package.ps1` binds the client ID and HTTPS host **in the archive**, without editing the templates. The `.nupkg` contains `BE` and `FE` manifests, catalog artwork and NuGet metadata. Do not upload the installation ZIP or the site files to Fabric. Keep your bound package private.

### Who can do what

The hosted editor uses the signed-in user's delegated access. Fabric, OneLake and Storage enforce the request at the service. UI checks do not grant rights. **Recheck permissions** preserves edits. If permission to read the item disappears, the editor hides the plan. Failure to confirm workspace write access disables job actions without hiding an otherwise readable item.

| Operation | Required access and identity |
| --- | --- |
| View plan, checks, history or schedules | Read the Fabric item and the relevant workspace, lakehouses, notebooks and scheduler records. Denied job data is not counted. |
| Configure, import or change objectives | Read/write the plan. Rebind sources in the item's own workspace. Import changes a draft only. |
| Check access | The operator reads the selected paths and requests a directory access check on ADLS. It never creates a test blob or guarantees Spark write access. |
| Deploy, run or retry | Plan write and workspace write, plus Fabric notebook creation or execution permissions. The Spark run identity needs source read and destination read/write. Verify that identity separately for a scheduled run. |
| Change a schedule | A draft needs plan write. A native trigger also needs workspace write and scheduler access on the linked notebook. Fabric controls who can manage a trigger. |
| Simulate or resume | In addition to the plan and execution rights, write on the isolated workspace, read/write on its target lakehouse, shortcut visibility and the ADLS paths for evidence. Simulation performs reads only. |
| Run restore or clean test files | The target Spark identity must read the backup, write a separate receipt and create new test objects. Cleanup uses the operator's OneLake data rights, the exercise journal and conditional `If-Match` on each recorded file. No recursive deletion. |
| Export or archive | Readable plans can export local templates and reports. Archiving also needs plan write, Blob create/read and an available verified point. |

**Configuration > Session activity** lists the last 40 editor operations with time, a shortened actor identifier, result and correlation reference. This memory-only list is not a durable audit service. The [optional history worker](ARCHITECTURE.md#optional-cosmos-history-worker) uses its own Entra identity. Never expose the legacy development API to the internet.

## 3. Activate in Fabric

1. Sign in as Fabric admin. Open **OneLake catalog > Govern > Configurations > Workloads > Publish**.
2. Choose **Upload workload** and select `build\out\Org.PRAZoneManager.1.4.0.nupkg`. On the first upload, confirm the workload name `Org.PRAZoneManager`.
3. Select the uploaded version, choose **Add**, then check for **Active in tenant**. Disconnect any development gateway that overrides the workload. In the workspace, choose **New item > PRA recovery plan** and follow the [first backup guide](QUICKSTART.md).

Fabric requires a new package version for each upload. If `1.4.0` is already registered, choose a higher version, for example `-Version 1.4.1`. Check the generated package against its adjacent `.nupkg.sha256`. `build/versions.json` defines the product (`0.5.0`, tag `v0.5`), default Fabric package (`1.4.0`), manifest schema (`2.0.0`) and UX contract (`1.100`). CI produces a separate reference package with a fictitious identity. **Never install that reference package.** CI does not deploy.

## 4. Confirm the installation

1. Open the workload in the source workspace. Create a recovery plan. Close and reopen it. The workspace should be correct and the **Demo** label absent. **Help > Open documentation** should open the bundled guides inside the editor.
2. Select the disposable file and table. Enter the **account name only**, the container and the relative folder. Choose **Check access**, then **Save** and **Deploy**. Skip the schedule for now. Verify that one notebook exists and no transfer started.
3. Choose **Execute**. Refresh on **Executions** until the job finishes. Verify the manifest in storage and confirm the file and table counts in **Details**. A completed job without evidence is not a successful backup.
4. Follow [Rehearse recovery](QUICKSTART.md#rehearse-recovery) in the separate workspace. Read the file and Delta rows back. Only enable schedules after this exercise succeeds.

## Upgrade

Keep the hostname, registration, workload, item type and storage account. Publish the new site and reopen the item. For restore simulation, review `OneLake.Read.All` on the existing registration. Rerunning `Register.ps1` for the same hostname declares this scope without granting tenant consent. The catalog upgrade is separate: upload `1.4.0` as a new version of the same workload. Do not uninstall or recreate items. Existing schema-2 plans, notebook IDs, schedules and prior receipts remain in place. Use [Edit existing](QUICKSTART.md#edit-an-existing-notebook) only when you want to change the code that future runs execute. Close older editor tabs before making changes.

## Optional background alerts

For browser-only alerts, set the owner in **Executions > Manage alerts**. For monitoring across sessions, select **Share incident state in ADLS** and save. Grant the owner read/write on the inbox path. The optional private worker needs read access to the Fabric plan definition and notebook histories, including any recovery workspace, and read/write access to the same inbox. Keep that identity separate from the site. It does not require Cosmos DB.

From the **source checkout** on a private runner with Node 22.12+ and a configured Entra identity:

```powershell
Set-Location Workload\Backend
npm ci
$env:PRA_ALERT_WORKSPACE = Read-Host 'Source workspace GUID'
$env:PRA_ALERT_PLAN = Read-Host 'Plan item GUID'
$env:PRA_ALERT_OWNER = Read-Host 'Approved owner object ID'
$env:PRA_ALERT_DESTINATION = 'myaccount/backups/pra'
npm run alerts:once
```

Schedule that command in your approved job runner at a cadence shorter than the RPO. Supply its environment on every run. It uses `DefaultAzureCredential`, checks the configured owner and destination, and advances a shared incident record. A new breach and a return to target are separate events. The owner receives an in-product notification when the editor is available. An acknowledgement on one device applies to the others on refresh.

To also deliver mail while the editor is closed, first authorize a dedicated sender for [Microsoft Graph Mail.Send](https://learn.microsoft.com/graph/api/user-sendmail). Restrict it to the approved sender mailbox. Set `PRA_ALERT_MAIL=enabled`, `PRA_ALERT_SENDER` (sender object ID), `PRA_ALERT_RECIPIENT` (the approved owner's address) and `PRA_ALERT_URL` (the HTTPS Fabric or Power BI plan link containing the item ID). No tenant-wide consent, sender or scheduled service is configured by the installation scripts. A delivery is claimed before sending. If Graph does not confirm it, investigate rather than blindly duplicating a message.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The editor is blank | Verify SPA fallback, HTTPS, frame policy, the editor path and the app ID in your package. A standalone demo is not proof of tenant activation. |
| No item or a read-only plan | Confirm the active workload version, capacity and plan permissions. Fabric and Storage enforce permissions on each operation. |
| A run is pending | Refresh the history. Other notebooks can run in parallel. Clear only the matching request after reviewing that specific job in Fabric. |
| Completed but unverified | Inspect the notebook output. FabricPRA needs the matching receipt, including the manifest digest. A missing exit value or an inaccessible job cannot prove protection. |
| A schedule is missing or unlinked | Inspect the actual Fabric schedule and its owner before retrying. Repair stale links before enabling a replacement. |
| Storage rejects a request | Check the operator's route, CORS, data role and ACLs separately from the Spark identity and private endpoints. |

## Scope

FabricPRA is a pilot, not a certified Microsoft workload or a managed backup service. Validate recovery on your own data before relying on it. Each run consumes Spark capacity and creates a full copy. SHA-256 file inventories and bidirectional Delta comparisons add reads, compute and possible cross-region transfer fees. Start small. Empty folders, unsupported Delta data types and concurrent file changes can prevent verification.

The editor uses Fabric job history and a per-run ADLS manifest. Notebook `exitValue` retrieval uses a beta endpoint with a generic job detail fallback. History may expire. Archive reports separately and configure backup retention and immutability on the storage account. Report expiry is not a backup deletion policy. Background alerts require a separately scheduled worker. There is no automatic failover or in-place restore. Restoring data does not rebuild the rest of a Fabric solution.

## Privacy

The demo uses memory-only samples. In Fabric, the plan stores paths, item links, schedules, objectives and an optional owner object ID. The editor can keep incident and acknowledgement timestamps under a hashed owner/plan key in local browser storage. Generated notebook code contains paths and configuration, not an access token. Manifests, object journals and exported reports may contain paths, object identifiers, counts, versions, checksums and status. Limit access to the site deployment, workspace, backup container and downloaded reports. Your hosting provider and Microsoft services can retain operational logs under their own policies.

## References

[Microsoft publishing requirements](https://learn.microsoft.com/fabric/extensibility-toolkit/publishing-requirements-general) · [Upload and activate a workload](https://learn.microsoft.com/fabric/extensibility-toolkit/tutorial-publish-workload) · [Fabric managed private endpoints](https://learn.microsoft.com/rest/api/fabric/core/managed-private-endpoints) · [Notebook APIs and exit values](https://learn.microsoft.com/fabric/data-engineering/notebook-public-api)
