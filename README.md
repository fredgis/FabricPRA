# Backup for PRA Zone Manager for Microsoft Fabric

> **📘 Sample Project** — This repository is a reference sample built with the [Microsoft Fabric Extensibility Toolkit](https://learn.microsoft.com/en-us/fabric/extensibility-toolkit/extensibility-toolkit-overview) (the modern evolution of the Workload Development Kit). It is designed to help you get familiar with end-to-end development of a **Microsoft Fabric Workload** in a **production-ready approach** — without relying on the local development gateway. The frontend is hosted on Azure Static Web Apps, the backend on Azure App Service with CosmosDB, and the workload is packaged as a NuGet and uploaded to the Fabric Admin Portal, the same workflow you would follow for real-world industrialization.

**Version 0.5.0** | Author: [@fredgis](https://github.com/fredgis)

A Microsoft Fabric workload for zone-based disaster recovery (PRA) of OneLake data to Azure Storage.

📖 **[View Full Documentation](https://fredgis.github.io/FabricPRA/)** - Interactive dashboard with architecture diagrams

## 🎯 Overview

Backup for PRA Zone Manager enables organizations to implement disaster recovery strategies by:
- Browsing OneLake workspaces, lakehouses, files and tables through an intuitive tree interface
- Selecting data to backup with multi-selection support (Files and Delta Tables)
- Generating PySpark notebooks for OneLake to Azure Storage copy operations
- Deploying notebooks directly to Fabric workspaces
- **Scheduling notebooks via the native Fabric Job Scheduler API** (Fabric schedule created only when assigned to a notebook)
- Managing standalone application-level schedules and assigning them to notebooks later
- Auto-cleanup of notebooks deleted from Fabric (stale entries removed automatically)
- Managing deployed notebooks and triggering on-demand execution
- Tracking execution history with status monitoring and notebook names

### Screenshots

#### 1. Configuration — OneLake Browser, Selection & Notebook Preview
Browse OneLake workspaces and lakehouses, select files and Delta Tables, configure Azure Storage destination, and preview the auto-generated PySpark notebook before deploying.
![Configuration Tab](images/01-configuration-tab.png)

#### 2. Deploy & Schedule Dialog
After deploying a notebook, create a new Fabric schedule or assign an existing one directly from the dialog.
![Deploy & Schedule Dialog](images/02-deploy-schedule-dialog.png)

#### 3. Schedules Tab — Application-Level Schedules
Manage standalone schedules (local CRUD) with description, cron expression, linked notebook indicator, and active/paused status.
![Schedules Tab](images/03-schedules-tab.png)

#### 4. Notebooks Tab — Deployed Notebooks & Fabric Schedules
View all deployed PRA notebooks with their Fabric-native schedules. Run notebooks on-demand, add/edit/toggle/delete schedules, and auto-cleanup stale entries.
![Notebooks Tab](images/04-notebooks-tab.png)

#### 5. Execution Detail — Timeline & Logs
Click any execution to open a detail drawer showing timeline (start → end), duration, job/workspace IDs, and callback logs from the notebook.
![Execution Detail](images/05-execution-detail.png)

#### 6. Azure Storage — Backed Up Data
Delta Table data (Parquet files, metadata, delta log) successfully copied from OneLake to Azure Blob Storage via the auto-generated notebook.
![Azure Storage Backup](images/06-azure-storage-backup.png)

#### 7. Fabric Native Schedule
The schedule created from the workload appears natively in Fabric's notebook Schedule panel — fully integrated with Fabric's Job Scheduler.
![Fabric Native Schedule](images/07-fabric-native-schedule.png)

#### 8. Executions Dashboard — KPIs & History
Real-time dashboard with KPI cards (last backup, success rate, active executions), filterable execution history table with status badges, and enriched notebook names.
![Executions Dashboard](images/08-executions-dashboard.png)

---

## 📦 Part 1: Installation

### Prerequisites

- **PowerShell 7+** (pwsh)
- **Node.js 18+** and npm
- **Azure subscription** with permissions to create resources
- **Microsoft Fabric workspace** with Admin access
- **Custom domain** verified in Microsoft Entra ID (required for Fabric workloads)
- **NuGet CLI** for building workload packages (included as `nuget.exe` in the repo root)

### Step 1: Clone and Build

```powershell
# Clone repository
git clone https://github.com/fredgis/FabricPRA.git
cd FabricPRA

# Install and build frontend
cd Workload/Frontend
npm install
npm run build

# Install and build backend
cd ../Backend
npm install
npm run build
```

### Step 2: Create Azure Resources

```powershell
# Create resource group
az group create --name pra-zone-manager-rg --location westeurope

# Create Static Web App for Frontend (served via iframe in Fabric)
az staticwebapp create `
  --name pra-zone-frontend `
  --resource-group pra-zone-manager-rg `
  --location westeurope

# Create App Service for Backend (Node.js Express)
az appservice plan create `
  --name pra-zone-backend-plan `
  --resource-group pra-zone-manager-rg `
  --sku B1 --is-linux

az webapp create `
  --name pra-zone-backend `
  --resource-group pra-zone-manager-rg `
  --plan pra-zone-backend-plan `
  --runtime "NODE:20-lts"

# Create CosmosDB account (NoSQL API)
az cosmosdb create `
  --name pra-zone-cosmos `
  --resource-group pra-zone-manager-rg `
  --kind GlobalDocumentDB `
  --locations regionName=westeurope failoverPriority=0

# Get CosmosDB endpoint
az cosmosdb show --name pra-zone-cosmos --resource-group pra-zone-manager-rg --query documentEndpoint -o tsv

# Enable Managed Identity on the backend App Service
az webapp identity assign --name pra-zone-backend --resource-group pra-zone-manager-rg

# Get the principal ID and CosmosDB account ID
$PRINCIPAL_ID = az webapp identity show --name pra-zone-backend --resource-group pra-zone-manager-rg --query principalId -o tsv
$COSMOS_ID = az cosmosdb show --name pra-zone-cosmos --resource-group pra-zone-manager-rg --query id -o tsv

# Assign CosmosDB Data Contributor role (data read/write)
az cosmosdb sql role assignment create `
  --account-name pra-zone-cosmos `
  --resource-group pra-zone-manager-rg `
  --role-definition-name "Cosmos DB Built-in Data Contributor" `
  --principal-id $PRINCIPAL_ID `
  --scope $COSMOS_ID

# Create database and containers
az cosmosdb sql database create --account-name pra-zone-cosmos --resource-group pra-zone-manager-rg --name pra-workload

az cosmosdb sql container create --account-name pra-zone-cosmos --resource-group pra-zone-manager-rg `
  --database-name pra-workload --name jobs --partition-key-path "/workspaceId"

az cosmosdb sql container create --account-name pra-zone-cosmos --resource-group pra-zone-manager-rg `
  --database-name pra-workload --name schedules --partition-key-path "/workspaceId"

az cosmosdb sql container create --account-name pra-zone-cosmos --resource-group pra-zone-manager-rg `
  --database-name pra-workload --name executions --partition-key-path "/jobId" --ttl 7776000

az cosmosdb sql container create --account-name pra-zone-cosmos --resource-group pra-zone-manager-rg `
  --database-name pra-workload --name audit-log --partition-key-path "/workspaceId"
```

> 💡 **Note**: The backend uses `DefaultAzureCredential` (Managed Identity) — no CosmosDB key needed.

#### Storage Account for Backup Destination

The generated notebooks use `abfss://` (ADLS Gen2) to copy data from OneLake to Azure Storage. **Hierarchical Namespace (HNS) must be enabled** on the storage account:

```powershell
# Create Storage Account with HNS enabled (required for abfss://)
az storage account create `
  --name <storage-account-name> `
  --resource-group pra-zone-manager-rg `
  --location eastus `
  --sku Standard_LRS `
  --enable-hierarchical-namespace true

# Create the backup container
az storage container create --name backup-zone --account-name <storage-account-name> --auth-mode login

# Assign Storage Blob Data Contributor to the Fabric workspace managed identity
az role assignment create `
  --assignee <fabric-workspace-managed-identity-id> `
  --role "Storage Blob Data Contributor" `
  --scope /subscriptions/<subscription-id>/resourceGroups/pra-zone-manager-rg/providers/Microsoft.Storage/storageAccounts/<storage-account-name>
```

> ⚠️ **Important**: Without HNS, the `abfss://` protocol used by Fabric notebooks will fail with `UnknownHostException`.
> You can find the Fabric workspace managed identity in the Fabric portal → Workspace Settings → Identity.
> RBAC role propagation can take up to 10 minutes after assignment.

### Step 3: Configure Microsoft Entra ID Application

1. **Register Application**
   - Go to Azure Portal → Microsoft Entra ID → App registrations → New registration
   - Name: `Backup for PRA Zone Manager`
   - Supported account types: **Multitenant**
   - Note the **Application (client) ID**

2. **Configure Authentication (SPA Platform)**
   - Go to Authentication → Add a platform → **Single-page application**
   - Add Redirect URIs:
     ```
     http://localhost:60006/close
     https://app.powerbi.com/workloadSignIn/{TENANT-ID}/FredGis.PRAZoneManager
     https://app.fabric.microsoft.com/workloadSignIn/{TENANT-ID}/FredGis.PRAZoneManager
     https://your-custom-domain.com/close
     ```
   - Enable: ✅ Access tokens, ✅ ID tokens
   - Allow public client flows: **Yes**

3. **Configure API Permissions**
   - Add Power BI Service delegated permissions:
     - `Workspace.Read.All`
     - `Item.Read.All`
     - `Item.ReadWrite.All`
     - `Item.Execute.All`
   - Grant admin consent

   ```powershell
   # Add permissions via CLI (replace YOUR-APP-CLIENT-ID)
   $APP_ID = "YOUR-APP-CLIENT-ID"
   $PBI_API = "00000009-0000-0000-c000-000000000000"

   # Get permission IDs from Power BI Service
   $PERMS = az ad sp list --filter "displayName eq 'Power BI Service'" --query "[0].oauth2PermissionScopes" -o json | ConvertFrom-Json
   $WS_READ = ($PERMS | Where-Object { $_.value -eq 'Workspace.Read.All' }).id
   $ITEM_READ = ($PERMS | Where-Object { $_.value -eq 'Item.Read.All' }).id
   $ITEM_RW = ($PERMS | Where-Object { $_.value -eq 'Item.ReadWrite.All' }).id
   $ITEM_EXEC = ($PERMS | Where-Object { $_.value -eq 'Item.Execute.All' }).id

   az ad app permission add --id $APP_ID --api $PBI_API --api-permissions "$WS_READ=Scope" "$ITEM_READ=Scope" "$ITEM_RW=Scope" "$ITEM_EXEC=Scope"
   az ad app permission admin-consent --id $APP_ID
   ```

### Step 4: Configure Custom Domain

> ⚠️ **Required**: Fabric workloads require a verified custom domain for the frontend endpoint. Azure default URLs won't work.

1. **Verify domain in Entra ID**
   - Go to entra.microsoft.com → Identity → Settings → Domain names → Add custom domain
   - Add TXT record to your DNS

2. **Configure on Static Web App**
   - Azure Portal → Static Web App → Custom domains → Add
   - Add CNAME record: `pra.yourdomain.com` → `<app>.azurestaticapps.net`
   - This URL is referenced in the `WorkloadManifest.xml` as the `Frontend` endpoint

### Step 5: Update Workload Manifest

Edit `Workload/Manifest/WorkloadManifest.xml`:

```xml
<?xml version='1.0' encoding='utf-8'?>
<WorkloadManifestConfiguration SchemaVersion="2.0.0">
  <Workload WorkloadName="FredGis.PRAZoneManager" HostingType="FERemote">
    <Version>1.0.0</Version>
    <RemoteServiceConfiguration>
      <CloudServiceConfiguration>
        <Cloud>Public</Cloud>
        <AADFEApp>
          <AppId>YOUR-ENTRA-APP-ID</AppId>
        </AADFEApp>
        <EnableSandboxRelaxation>false</EnableSandboxRelaxation>
        <Endpoints>
          <ServiceEndpoint>
            <Name>Frontend</Name>
            <Url>https://pra.yourdomain.com</Url>
            <IsEndpointResolutionService>false</IsEndpointResolutionService>
          </ServiceEndpoint>
        </Endpoints>
      </CloudServiceConfiguration>
    </RemoteServiceConfiguration>
  </Workload>
</WorkloadManifestConfiguration>
```

### Step 6: Configure and Deploy Backend

**Backend Environment Variables:**

| Variable | Required | Description |
|----------|----------|-------------|
| `NODE_ENV` | ✅ | `production` |
| `PORT` | ✅ | `8080` (App Service default) |
| `COSMOS_ENDPOINT` | ✅ | CosmosDB account endpoint |
| `COSMOS_DATABASE_NAME` | ❌ | Database name (default: `pra-workload`) |
| `CALLBACK_AUTH_TOKEN` | ❌ | Global auth token for notebook callbacks |
| `FABRIC_TENANT_ID` | ❌ | Azure AD tenant — only needed for backend-side scheduling via Service Principal |
| `FABRIC_CLIENT_ID` | ❌ | Service Principal client ID — only needed for backend-side scheduling |
| `FABRIC_CLIENT_SECRET` | ❌ | Service Principal client secret — only needed for backend-side scheduling |

```powershell
# Install backend dependencies
cd Workload/Backend
npm install

# Configure environment variables on App Service
az webapp config appsettings set --name pra-zone-backend --resource-group pra-zone-manager-rg --settings `
  NODE_ENV=production `
  PORT=8080 `
  COSMOS_ENDPOINT="https://pra-zone-cosmos.documents.azure.com:443/" `
  CALLBACK_AUTH_TOKEN="<generate-a-strong-token>"

# Optional: Fabric REST API scheduling (requires a Service Principal)
az webapp config appsettings set --name pra-zone-backend --resource-group pra-zone-manager-rg --settings `
  FABRIC_TENANT_ID="<your-tenant-id>" `
  FABRIC_CLIENT_ID="<your-sp-client-id>" `
  FABRIC_CLIENT_SECRET="<your-sp-client-secret>"

# Build and deploy backend
npm run build
Compress-Archive -Path .\dist, .\package.json, .\package-lock.json, .\node_modules -DestinationPath backend.zip -Force
az webapp deploy --name pra-zone-backend --resource-group pra-zone-manager-rg --src-path backend.zip --type zip
```

### Step 7: Deploy Frontend to Static Web App

The frontend is hosted on an Azure Static Web App. Fabric loads it via an iframe (the URL is configured in `WorkloadManifest.xml`).

```powershell
# Build frontend with backend URL
cd Workload/Frontend
echo "VITE_API_URL=https://pra-zone-backend.azurewebsites.net/api" > .env.production
npm run build

# Create zip and upload to Azure Cloud Shell (click Upload icon in Cloud Shell toolbar)
Compress-Archive -Path .\dist\* -DestinationPath frontend-dist.zip -Force

# Then in Cloud Shell (PowerShell):
cd ~
rm -rf frontend-dist
unzip frontend-dist.zip -d frontend-dist
$TOKEN = az staticwebapp secrets list --name pra-zone-frontend --resource-group pra-zone-manager-rg --query "properties.apiKey" -o tsv
npx @azure/static-web-apps-cli deploy ./frontend-dist --deployment-token $TOKEN --env production
```

### Step 8: Build and Upload Workload Package (NuGet)

The NuGet package contains the workload manifest, item definitions, and assets. It tells Fabric where to load the frontend iframe from.

```powershell
# Build NuGet package (nuget.exe is included in the repo root)
cd build/package
..\..\nuget.exe pack FredGis.PRAZoneManager.nuspec -OutputDirectory ..

# Upload the generated .nupkg to Fabric Admin Portal
# Go to admin.fabric.microsoft.com → Workload Publishing → Upload
# File: build/Org.PRAZoneManager.x.x.x.nupkg
```

> 💡 **Version**: Increment the `<version>` in `FredGis.PRAZoneManager.nuspec` before each upload (e.g., `1.0.1` → `1.0.2`).
> 💡 **Frontend updates**: To redeploy the frontend only, repeat Step 7. The NuGet only needs re-upload if the manifest or item definitions change.

### Step 9: Enable Workload in Fabric

1. Go to **Fabric Admin Portal** → **Tenant Settings**
2. Enable **"Additional workloads"** or **"Capacity admins can add additional workloads"**
3. In your **Capacity Settings**, enable the workload
4. Refresh Fabric portal - workload should appear in Create menu

---

## 🏗️ Part 2: Architecture

### High-Level Architecture

```mermaid
graph TB
    subgraph "Microsoft Fabric Portal"
        FabricUI[Fabric UI Shell]
        OneLake[(OneLake Storage)]
        FabricAPI[Fabric REST API]
        Notebook[PySpark Notebook<br/>Auto-generated]
    end
    
    subgraph "Backup for PRA Zone Manager Workload"
        Frontend[React Frontend<br/>Azure Static Web App<br/>Fluent UI v9]
        Backend[Node.js Express Backend<br/>Azure App Service]
    end
    
    subgraph "Azure"
        Storage[(Azure Storage<br/>Blob/ADLS Gen2<br/>Backup Destination)]
        CosmosDB[(Azure CosmosDB<br/>Jobs, Schedules<br/>Executions, Audit)]
        EntraID[Microsoft Entra ID<br/>Authentication]
    end
    
    FabricUI -->|iframe| Frontend
    Frontend -->|Workload SDK| FabricUI
    Frontend -->|Browse, Deploy, List & Run| FabricAPI
    Frontend -->|DFS API| OneLake
    Frontend -->|Jobs, Schedules, Dashboard| Backend
    Frontend -.->|Token| EntraID
    
    Backend -->|Create/Update Schedules| FabricAPI
    Backend -->|Poll Job Instances| FabricAPI
    Backend -->|Persistence| CosmosDB
    
    Notebook -->|Read source data| OneLake
    Notebook -->|Write backup| Storage
    Notebook -->|Callback: start/end/error| Backend
    
    FabricAPI -->|Trigger on schedule| Notebook
```

### Component Responsibilities

| Component | Technology | Role |
|-----------|------------|------|
| **Frontend** | React + Fluent UI v9 + TypeScript | UI, OneLake browsing, notebook generation, deployment, on-demand execution, notebook listing with auto-cleanup of deleted items, standalone schedule management (local CRUD) with Fabric sync on notebook assignment/deletion, dashboard. Hosted on Azure Static Web App, loaded via iframe by Fabric. |
| **Backend** | Node.js Express + TypeScript | API: jobs, schedules, executions, callbacks, dashboard stats, notebook enrichment, Fabric API scheduling |
| **CosmosDB** | Azure CosmosDB NoSQL | Persistent storage: jobs, schedules, executions, audit log |
| **OneLake** | Microsoft Fabric | Source data storage |
| **Azure Storage** | Blob/ADLS Gen2 | Backup destination |
| **Entra ID** | OAuth 2.0 | Authentication & authorization |

### Frontend Architecture

```
Frontend/
├── src/
│   ├── main.tsx              # Fabric bootstrap entry point
│   ├── index.ui.tsx          # UI initialization with WorkloadProvider
│   ├── index.worker.ts       # Background worker for Fabric events
│   ├── App.tsx               # Main application component (tabs: Configure, Executions, Schedules, Notebooks)
│   ├── components/
│   │   ├── OneLakeTreeBrowser.tsx  # Tree navigation component
│   │   ├── JobList.tsx             # Execution history with polling, filters, toasts
│   │   ├── KpiCards.tsx            # Dashboard KPIs (success rate, last backup, etc.)
│   │   ├── ExecutionFilters.tsx    # Filter bar (status, workspace, date range)
│   │   ├── ExecutionDetail.tsx     # Slide-in drawer with logs and timeline
│   │   ├── NotebookList.tsx        # Deployed notebooks with auto-cleanup (verifies existence via Fabric API, removes stale entries)
│   │   └── ScheduleForm.tsx       # Schedule CRUD (local-only); Fabric schedule created on notebook assignment, deleted on schedule removal
│   ├── clients/
│   │   ├── FabricClient.ts   # Base Fabric API client
│   │   ├── WorkspaceClient.ts # Workspace/Item operations + Fabric Job Scheduler (create/delete schedules)
│   │   └── OneLakeClient.ts  # OneLake DFS API client
│   ├── services/
│   │   └── api.ts            # Backend API service (jobs, executions, schedules, stats)
│   └── context/
│       └── WorkloadContext.tsx # React context for workloadClient
```

### Backend Architecture

```
Backend/
├── src/
│   ├── index.ts              # Express app entry point
│   ├── middleware/
│   │   └── auth.ts           # Callback authentication (global + per-job token)
│   ├── routes/
│   │   ├── job.routes.ts     # POST/GET/PATCH /api/jobs
│   │   ├── schedule.routes.ts # CRUD /api/schedules
│   │   ├── callback.routes.ts # POST /api/callbacks/execution-{start,end,error}
│   │   ├── execution.routes.ts # GET /api/executions (enriched with notebook names)
│   │   ├── notebook.routes.ts  # GET /api/notebooks (from CosmosDB jobs)
│   │   └── dashboard.routes.ts # GET /api/dashboard/stats
│   ├── services/
│   │   ├── cosmos.service.ts  # CosmosDB CRUD operations
│   │   ├── job.service.ts     # Job lifecycle management
│   │   ├── schedule.service.ts # Schedule management + Fabric API sync
│   │   ├── execution.service.ts # Execution tracking + dashboard stats
│   │   ├── fabric-api.service.ts # Fabric REST API (schedules, triggers, polling)
│   │   ├── sync.service.ts    # Background polling for status reconciliation
│   │   ├── storage.service.ts # Azure Blob Storage uploads
│   │   └── logger.ts         # Winston structured logging
│   └── types/
│       └── index.ts          # TypeScript interfaces
└── __tests__/                # Jest tests (routes, sync, fabric-api)
```

### Data Flow

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Backend
    participant FabricAPI
    participant OneLake
    participant Notebook
    participant Storage
    
    User->>Frontend: Open Backup for PRA Zone Manager
    Frontend->>FabricAPI: List Workspaces (with token)
    FabricAPI-->>Frontend: Workspaces list
    
    User->>Frontend: Browse OneLake tree
    Frontend->>OneLake: List path (DFS API)
    OneLake-->>Frontend: Files and folders
    
    User->>Frontend: Select items + Configure destination + Deploy
    Frontend->>Backend: POST /api/jobs (create job)
    Backend->>Backend: Store job in CosmosDB
    Backend-->>Frontend: Job created (with callbackToken)
    Frontend->>Frontend: Generate notebook code (with callback URL + token)
    Frontend->>FabricAPI: POST /workspaces/{id}/items (deploy notebook)
    FabricAPI-->>Frontend: Notebook created (202 → poll → ID)
    Frontend->>Backend: PATCH /api/jobs/{id} (store notebookItemId + name)
    
    User->>Frontend: Execute (deploy + run immediately)
    Frontend->>FabricAPI: POST /workspaces/{id}/items/{notebookId}/jobs/instances
    FabricAPI-->>Frontend: 202 Accepted (run triggered)
    
    User->>Frontend: Create Schedule (Schedules tab)
    Frontend->>Backend: POST /api/schedules (persist locally)
    Backend->>Backend: Store schedule in CosmosDB
    Backend-->>Frontend: Schedule saved (application-level only)
    
    User->>Frontend: Assign Schedule to Notebook (deploy dialog)
    Frontend->>Backend: PATCH /api/schedules/{id} (link notebookId)
    Frontend->>FabricAPI: POST /items/{id}/jobs/RunNotebook/schedules
    FabricAPI-->>Frontend: 201 Created (Fabric-native schedule)
    
    User->>Frontend: Delete Schedule (Schedules tab)
    Frontend->>Frontend: If notebook linked → confirmation dialog
    alt Notebook linked with Fabric schedule
      Frontend->>FabricAPI: DELETE /items/{id}/jobs/RunNotebook/schedules/{fabricId}
      FabricAPI-->>Frontend: 200 OK (or 404 already gone)
    end
    Frontend->>Backend: DELETE /api/schedules/{id}
    Backend-->>Frontend: Schedule removed
    
    User->>Frontend: View Notebooks tab
    Frontend->>Backend: GET /api/notebooks (list from CosmosDB jobs)
    Backend-->>Frontend: Notebook list
    Frontend->>FabricAPI: GET /items/{id} (verify each notebook exists)
    Note over Frontend: Auto-remove stale notebooks (404)
    
    Note over FabricAPI,Notebook: Notebook runs (manual or scheduled)
    FabricAPI->>Notebook: Trigger notebook execution
    Notebook->>Backend: POST /api/callbacks/execution-start
    Notebook->>OneLake: Read source data
    Notebook->>Storage: Write to Azure Storage
    Notebook->>Backend: POST /api/callbacks/execution-end (or error)
    
    User->>Frontend: View Executions tab
    Frontend->>Backend: GET /api/executions (polling every 30s)
    Backend-->>Frontend: Execution list (enriched with notebook names)
    
    User->>Frontend: View Dashboard KPIs
    Frontend->>Backend: GET /api/dashboard/stats
    Backend-->>Frontend: Success rate, last backup, next schedule
```

### Authentication Flow

The workload uses the Fabric Workload SDK for authentication:

```typescript
// Get token for Fabric API (includes Item.Execute.All, Item.ReadWrite.All)
const token = await workloadClient.auth.acquireFrontendAccessToken({
  scopes: ['https://api.fabric.microsoft.com/.default']
});

// Get token for OneLake (Azure Storage)
const storageToken = await workloadClient.auth.acquireFrontendAccessToken({
  scopes: ['https://storage.azure.com/.default']
});
```

### Backend Role

The backend provides:

1. **Job Management**: Create, track, and update copy jobs with per-workspace isolation
2. **Notebook Enrichment**: Stores notebook metadata (ID, name) via `PATCH /api/jobs/:id`; enriches execution listings with notebook names. Frontend lists notebooks directly from Fabric API and uses backend data for linked jobs and schedules.
3. **Notebook Callbacks**: Notebooks report execution status (start/end/error) to the backend via authenticated HTTP callbacks
4. **Scheduling (Backend)**: Persists schedule metadata in CosmosDB. Schedules are application-level and do not require a notebook to be deployed. The backend can also manage Fabric schedules via Service Principal for automated workflows.
5. **Scheduling (Frontend)**: Schedules are created and edited locally (CosmosDB only). The [Fabric Job Scheduler API](https://learn.microsoft.com/en-us/rest/api/fabric/core/job-scheduler/create-item-schedule) is called only when a schedule is **assigned to a notebook** (creating a native Fabric schedule) or when a schedule **with a linked notebook is deleted** (removing the Fabric schedule with confirmation). Endpoint: `POST /workspaces/{id}/items/{id}/jobs/RunNotebook/schedules`.
6. **Notebook Lifecycle**: The Notebooks tab verifies each notebook still exists in Fabric via `GET /items/{id}`. Stale notebooks (deleted from Fabric) are automatically cleaned up from the backend.
7. **Execution Dashboard**: Real-time KPIs, paginated history enriched with notebook names, workspace-scoped filtering
6. **Status Reconciliation**: Background polling (SyncService) reconciles execution statuses with the Fabric API as a safety net
7. **Audit Log**: Tracks all operations per workspace

### Key Technologies

| Technology | Purpose |
|------------|---------|
| `@ms-fabric/workload-client` | Fabric Workload SDK for authentication and events |
| `@fluentui/react-components` | Fluent UI v9 components |
| `@azure/cosmos` | CosmosDB NoSQL SDK |
| `@azure/identity` | Azure Managed Identity / Service Principal auth |
| `express` | Backend HTTP framework |
| `jest` + `supertest` | Backend testing |
| `vite` | Frontend build tooling |
| `TypeScript` | Type safety (frontend + backend) |

---

## ⚠️ Production Hardening Checklist

> This repository is a **sample/reference project**. The items below are the most important changes to address before running this workload in a production environment.

| Priority | Area | Issue | What to do |
|----------|------|-------|------------|
| 🔴 Critical | **Authentication** | Backend API routes (`/api/jobs`, `/api/schedules`, `/api/executions`, etc.) have no authentication. Anyone who knows the URL can read/write data. | Add Azure AD / Easy Auth middleware on all routes. Validate the caller's token and check workspace-level authorization. |
| 🔴 Critical | **CORS** | `cors()` is called with no origin restriction — all origins are allowed. | Restrict to the known Fabric frontend origin: `cors({ origin: process.env.CORS_ORIGIN })`. |
| 🔴 Critical | **Secrets in notebooks** | The callback token and backend URL are embedded as plaintext in the generated notebook source code, visible to anyone with workspace access. | Use `mssparkutils.credentials.getSecret()` with Azure Key Vault, or generate short-lived tokens per execution. |
| 🟠 High | **Singleton services** | Every route/service file creates its own `CosmosDbService` instance, resulting in multiple CosmosDB client connections and repeated `createIfNotExists` calls on cold start. | Instantiate `CosmosDbService` once at startup and inject it into all services. |
| 🟠 High | **Race condition in job execution** | `job.service.ts` — the completion block writes a stale `job` object, overwriting progress updates made by the callback. | Re-read the job from CosmosDB immediately before writing the completion status (like the error handler already does). |
| 🟠 High | **Rate limiting** | No rate limiter on any endpoint. The schedule trigger endpoint proxies directly to Fabric API. | Add `express-rate-limit` middleware, at minimum on write and trigger endpoints. |
| 🟠 High | **Callback token security** | Tokens are UUIDs stored and compared in plaintext, with no expiration. | Hash tokens before storage, compare hashes, add a TTL. |
| 🟡 Medium | **Cross-partition queries** | `getJobById`, `getScheduleById`, `getJobByCallbackToken` do not supply a partition key, causing fan-out queries across all CosmosDB partitions. | Require callers to pass the partition key, or maintain a secondary lookup structure. |
| 🟡 Medium | **`fetchAll()` on large collections** | Most CosmosDB queries use `.fetchAll()` which loads the entire result set into memory. | Use pagination with continuation tokens or `OFFSET/LIMIT`. |
| ✅ Fixed | ~~**Type divergence**~~ | ~~Frontend `RecurrenceType` includes `'once'`, backend does not. Frontend `CopyJob` type is missing fields.~~ | Backend now supports `'once'` recurrence type. Frontend `CopyJob` aligned with backend fields (`workspaceId`, `notebookItemId`, `notebookName`). |
| ✅ Fixed | ~~**Dead API client methods**~~ | ~~`apiService` has methods calling backend endpoints that do not exist.~~ | Backend notebook routes now implement `POST/PATCH/DELETE` for `/api/notebooks/:wsId/:nbId/schedules`. Unused `triggerNotebook` removed from frontend. |
| ✅ Fixed | ~~**Mock services in production path**~~ | ~~`OneLakeService` and `StorageService.copyFiles` return mock data without environment checks.~~ | Both now throw an error when `NODE_ENV=production`, preventing accidental use of mock data. |
| 🟢 Low | **Reproducible builds** | `package-lock.json` is in `.gitignore`, so `npm ci` fails and dependency versions are not locked. | Track `package-lock.json` in git. |
| 🟢 Low | **Linting** | No eslint config exists; the lint CI job was removed. | Add an `.eslintrc` and re-enable the lint step. |
| 🟢 Low | **Debug logging in frontend** | `console.log` statements with token metadata and full API payloads are left in production code. | Remove or gate behind a `DEBUG` flag. |

---

## 📝 License

MIT License - See [LICENSE](LICENSE) file.

---

## 🤝 Contributing

Contributions welcome! Please open an issue or pull request.

---

## 📧 Contact

- Author: [@fredgis](https://github.com/fredgis)
- Issues: [GitHub Issues](https://github.com/fredgis/FabricPRA/issues)
