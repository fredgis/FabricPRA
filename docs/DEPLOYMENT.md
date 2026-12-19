# Install FabricPRA in one tenant

This guide covers an internal Microsoft Fabric workload. The public [demo](https://pra.asmdb.cloud/demo) uses in-memory samples. Installing the workload connects your own frontend to your tenant through the Fabric host.

## Before you start

| Requirement | What to prepare |
| --- | --- |
| Fabric | A supported active capacity, a source workspace with a lakehouse, and a Fabric admin who can publish additional workloads. For restore tests, use another workspace with its own test lakehouse. |
| Microsoft Entra | A verified custom domain and permission to register an application, create its service principal and review delegated permissions. |
| Hosting | A dedicated HTTPS hostname **one label** below that verified domain, for example `pra.example.org` under `example.org`. Default cloud hostnames and `onmicrosoft.com` are not substitutes. |
| Storage | An ADLS Gen2 account with hierarchical namespace enabled, a private container and an existing folder. Select the region and redundancy for your recovery policy. |
| Tools | PowerShell 7 and Azure CLI. The prebuilt kit does not require Node.js for packaging. A local build uses Node.js 22.12+, Python 3 and Chromium. |

Give the run identity read access to the selected OneLake data and write/read access to the backup folder. For a dedicated container, **Storage Blob Data Contributor** scoped to that container is one option. Apply appropriate ACLs if you use directory-level permissions. The test identity also needs to create notebooks and write to the target lakehouse. Ensure that it can read the backup and write a separate receipt. Do not place secrets in the frontend or notebook.

### Network paths

Spark and your browser are separate clients. Test both. Neither the public demo nor the static host needs a storage role.

| Client | Required path |
| --- | --- |
| Source and recovery Spark workspaces | OneLake and the storage account. On a private account, create and approve Fabric managed private endpoints for **dfs** and **blob** in each workspace. Check that each endpoint is `Succeeded` and `Approved`. |
| Operator browser | Fabric APIs, OneLake and the ADLS **dfs** endpoint. For private storage use an approved network path and private DNS on the operator's device. A managed endpoint in Fabric does not give the browser access. |

For browser access, set Blob service CORS to the exact frontend origin, such as `https://pra.example.org`. Allow `GET`, `HEAD`, `OPTIONS`, request headers `authorization`, `content-type`, `range`, `if-none-match`, `x-ms-*`, and expose `ETag`, `Content-Length`, `x-ms-request-id`, `x-ms-continuation`. CORS does not grant access. Keep anonymous blob access off. If a browser cannot read the manifest, simulation must stop. Do not open the storage firewall to work around this.

For **Azure portal > Storage browser**, select **Microsoft Entra user account**. The operator needs both a management-plane Reader role (or equivalent) and data access. On a dedicated account, Storage Blob Data Reader at account scope lets them list containers and blobs. If your organization uses an [enforced network security perimeter](https://learn.microsoft.com/azure/storage/common/storage-network-security-perimeter), the operator's egress address must also be authorized. Otherwise use the private route. A change of network or VPN can change that address.

## 1. Host the frontend

Download `FabricPRA-v0.3.zip` and its `.sha256` file from the [release](https://github.com/fredgis/FabricPRA/releases/tag/v0.3). Verify the archive before extracting it:

```powershell
$zip = 'FabricPRA-v0.3.zip'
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
| Power BI / Fabric | `Fabric.Extend`, `Workspace.Read.All`, `Item.ReadWrite.All`, `Item.Execute.All` |
| Azure Storage | `user_impersonation` for OneLake and ADLS, subject to the user's storage permissions |

The SDK requests separate tokens for Fabric and Storage. These delegated scopes can cover other items accessible to that user. Follow your organization's consent policy. A user may be prompted at first use. Admin consent is a separate decision, not a packaging prerequisite.

For `pra.example.org`, the application ID URI is `https://example.org/fe/be/Org.PRAZoneManager/1`. The SPA redirects include `https://pra.example.org/close` and the Fabric and Power BI `workloadSignIn` routes for this tenant. On reuse, verify these settings and the requested permissions in Entra. Do not reuse another workload's registration.

`Package.ps1` binds the client ID and HTTPS host **in the archive**, without editing the templates. The `.nupkg` contains `BE` and `FE` manifests, catalog artwork and NuGet metadata. Do not upload the installation ZIP or the site files to Fabric. Keep your bound package private.

## 3. Activate in Fabric

1. Sign in as Fabric admin. Open **OneLake catalog > Govern > Configurations > Workloads > Publish**.
2. Choose **Upload workload** and select `build\out\Org.PRAZoneManager.1.2.0.nupkg`. On the first upload, confirm the workload name `Org.PRAZoneManager`.
3. Select the uploaded version, choose **Add**, then check for **Active in tenant**. Disconnect any development gateway that overrides the workload. In the workspace, choose **New item > PRA recovery plan** and follow the [first backup guide](QUICKSTART.md).

Fabric requires a new package version for each upload. If `1.2.0` is already registered, rerun `Package.ps1` with a higher version, for example `-Version 1.2.1`. The release version, package version and manifest schema version are independent.

### Upgrade from v0.2

Keep the same hostname, app registration, workload, item type and storage account. Deploy the new static site to the existing origin, then reopen the item. The editor works with the existing `1.1.0` registration. To update catalog metadata, upload `1.2.0` as a new version of the same workload. Do not remove the workload or recreate items. Existing plans retain schema 2, notebook IDs, schedules and prior receipts. Previously deployed notebook code does not change. [Switch a notebook to named backup paths](QUICKSTART.md#keep-existing-backups) only when ready.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The editor is blank | Verify SPA fallback, HTTPS, frame policy, the editor path and the app ID in your package. A standalone demo is not proof of tenant activation. |
| No item or a read-only plan | Confirm the active workload version, capacity and plan permissions. Fabric and Storage enforce permissions on each operation. |
| A run is pending | Check the exact notebook and instance in Fabric. Do not start a second copy because a request timed out. Clear only after reconciling the first request. |
| Completed but unverified | Inspect the notebook output. FabricPRA needs the matching receipt, including the manifest digest. A missing exit value or an inaccessible job cannot prove protection. |
| A schedule is missing or unlinked | Inspect the actual Fabric schedule and its owner before retrying. Repair stale links before enabling a replacement. |
| Storage rejects a request | Check the operator's route, CORS, data role and ACLs separately from the Spark identity and private endpoints. |

## Scope

FabricPRA is a pilot, not a certified Microsoft workload or a managed backup service. Validate recovery on your own data before relying on it. Each run consumes Spark capacity and creates a full copy. SHA-256 file inventories and bidirectional Delta comparisons add reads, compute and possible cross-region transfer fees. Start small. Empty folders, unsupported Delta data types and concurrent file changes can prevent verification.

This release uses the Fabric job history and a per-run ADLS manifest. Notebook `exitValue` retrieval uses a beta endpoint with a generic job detail fallback. History may expire. Set retention and immutability controls independently, export evidence, and plan for manual cleanup. There is no scheduled retention, failover, tenant-wide alerting or in-place restore. Restoring data does not rebuild the rest of a Fabric solution.

## Privacy

The demo uses session-only samples. In Fabric, the plan stores source and destination names and item IDs, linked notebooks, schedules and objectives. Generated notebook code includes paths and configuration, not an access token. Manifests and job receipts contain paths, object identifiers, counts, versions, checksums and status. Exported files can contain the same information. Limit access to the site deployment, workspace, backup container and downloaded reports. Your hosting provider and Microsoft services can retain operational logs under their own policies.

## References

[Microsoft publishing requirements](https://learn.microsoft.com/fabric/extensibility-toolkit/publishing-requirements-general) · [Upload and activate a workload](https://learn.microsoft.com/fabric/extensibility-toolkit/tutorial-publish-workload) · [Fabric managed private endpoints](https://learn.microsoft.com/rest/api/fabric/core/managed-private-endpoints) · [Notebook APIs and exit values](https://learn.microsoft.com/fabric/data-engineering/notebook-public-api)
