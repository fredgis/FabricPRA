# PRA Zone Manager for Microsoft Fabric

**Version 0.1.0** | Author: [@fredgis](https://github.com/fredgis)

A Microsoft Fabric workload for zone-based disaster recovery (PRA) of OneLake data to Azure Storage.

📖 **[View Full Documentation](https://fredgis.github.io/FabricPRA/)** - Interactive dashboard with architecture diagrams

## 🎯 Overview

PRA Zone Manager enables organizations to implement disaster recovery strategies by:
- Browsing OneLake workspaces, lakehouses, files and tables through an intuitive tree interface
- Selecting data to backup with multi-selection support
- Generating PySpark notebooks for OneLake to Azure Storage copy operations
- Deploying notebooks directly to Fabric workspaces
- Tracking execution history with status monitoring

### Screenshots

#### OneLake Tree Browser & Main Interface
![OneLake Tree Browser & Main Interface](images/IMG1.png)

#### Execution History
![Execution History](images/IMG2.png)

#### Workload List
![Workload List](images/IMG3.png)

#### Item Creation
![Item Creation](images/IMG4.png)

#### Workload Admin Page
![Execution History](images/IMG5.png)

---

## 📦 Part 1: Installation

### Prerequisites

- **PowerShell 7+** (pwsh)
- **Node.js 18+** and npm
- **Azure subscription** with permissions to create resources
- **Microsoft Fabric workspace** with Admin access
- **Custom domain** verified in Microsoft Entra ID (required for Fabric workloads)
- **NuGet CLI** for building workload packages

### Step 1: Clone and Build

```powershell
# Clone repository
git clone https://github.com/fredgis/FabricPRA.git
cd FabricPRA

# Install frontend dependencies
cd Workload/Frontend
npm install

# Build frontend
npm run build
```

### Step 2: Create Azure Resources

```powershell
# Create resource group
az group create --name pra-zone-manager-rg --location westeurope

# Create Static Web App for Frontend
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

# Get CosmosDB endpoint and key
az cosmosdb show --name pra-zone-cosmos --resource-group pra-zone-manager-rg --query documentEndpoint -o tsv
az cosmosdb keys list --name pra-zone-cosmos --resource-group pra-zone-manager-rg --query primaryMasterKey -o tsv
```

> 💡 **Note**: The database `pra-workload` and containers (`jobs`, `schedules`, `executions`, `audit-log`) are created automatically on first startup via `createIfNotExists`.

### Step 3: Configure Microsoft Entra ID Application

1. **Register Application**
   - Go to Azure Portal → Microsoft Entra ID → App registrations → New registration
   - Name: `PRA Zone Manager`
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
   - Grant admin consent

### Step 4: Configure Custom Domain

> ⚠️ **Required**: Fabric workloads require a verified custom domain. Azure default URLs won't work.

1. **Verify domain in Entra ID**
   - Go to entra.microsoft.com → Identity → Settings → Domain names → Add custom domain
   - Add TXT record to your DNS

2. **Configure on Static Web App**
   - Azure Portal → Static Web App → Custom domains → Add
   - Add CNAME record: `pra.yourdomain.com` → `<app>.azurestaticapps.net`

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

```powershell
# Install backend dependencies
cd Workload/Backend
npm install

# Configure environment variables on App Service
az webapp config appsettings set --name pra-zone-backend --resource-group pra-zone-manager-rg --settings `
  NODE_ENV=production `
  PORT=8080 `
  COSMOS_ENDPOINT="https://pra-zone-cosmos.documents.azure.com:443/" `
  COSMOS_KEY="<your-cosmos-key>" `
  CORS_ORIGIN="https://pra.yourdomain.com" `
  CALLBACK_AUTH_TOKEN="<generate-a-strong-token>"

# Optional: Fabric REST API scheduling (requires a Service Principal)
az webapp config appsettings set --name pra-zone-backend --resource-group pra-zone-manager-rg --settings `
  FABRIC_TENANT_ID="<your-tenant-id>" `
  FABRIC_CLIENT_ID="<your-sp-client-id>" `
  FABRIC_CLIENT_SECRET="<your-sp-client-secret>"

# Build and deploy backend
npm run build
# Deploy via zip push, Azure CLI, or CI/CD
```

> 💡 **Managed Identity (recommended)**: Omit `COSMOS_KEY` and assign the CosmosDB Data Contributor role to the App Service managed identity instead.

### Step 7: Deploy Frontend

```powershell
# Set backend URL in frontend environment
cd Workload/Frontend
echo "VITE_API_URL=https://pra-zone-backend.azurewebsites.net/api" > .env.production

# Build frontend
npm run build

# Create zip and upload to Azure Cloud Shell
Compress-Archive -Path .\dist\* -DestinationPath frontend-dist.zip

# In Azure Cloud Shell:
cd ~
rm -rf frontend-dist
unzip frontend-dist.zip -d frontend-dist
$TOKEN = az staticwebapp secrets list --name pra-zone-frontend --resource-group pra-zone-manager-rg --query "properties.apiKey" -o tsv
npx @azure/static-web-apps-cli deploy ./frontend-dist --deployment-token $TOKEN --env production
```

### Step 8: Build and Upload Workload Package

```powershell
# Build NuGet package
cd build
nuget pack package.nuspec -OutputDirectory .

# Upload to Fabric Admin Portal
# Go to admin.fabric.microsoft.com → Workload Publishing → Upload
```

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
    end
    
    subgraph "PRA Zone Manager Workload"
        Frontend[React Frontend<br/>Azure Static Web App<br/>Fluent UI v9]
        Backend[Node.js Express Backend<br/>Azure App Service<br/>CosmosDB + Fabric API]
    end
    
    subgraph "Azure"
        Storage[(Azure Storage<br/>Blob/ADLS Gen2<br/>Backup Destination)]
        CosmosDB[(Azure CosmosDB<br/>Jobs, Schedules<br/>Executions, Audit)]
        EntraID[Microsoft Entra ID<br/>Authentication]
    end
    
    FabricUI -->|iframe| Frontend
    Frontend -->|Workload SDK| FabricUI
    Frontend -->|REST API| FabricAPI
    Frontend -->|DFS API| OneLake
    Frontend -->|REST API| Backend
    Frontend -.->|Token| EntraID
    
    Backend -->|Fabric REST API| FabricAPI
    Backend -->|Persistence| CosmosDB
    Notebook -->|Callback| Backend
```

### Component Responsibilities

| Component | Technology | Role |
|-----------|------------|------|
| **Frontend** | React + Fluent UI v9 + TypeScript | UI, OneLake browsing, notebook generation, deployment, scheduling, dashboard |
| **Backend** | Node.js Express + TypeScript | API: jobs, schedules, executions, callbacks, dashboard stats, Fabric API scheduling |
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
│   ├── App.tsx               # Main application component (tabs: Configure, Executions, Schedules)
│   ├── components/
│   │   ├── OneLakeTreeBrowser.tsx  # Tree navigation component
│   │   ├── JobList.tsx             # Execution history with polling, filters, toasts
│   │   ├── KpiCards.tsx            # Dashboard KPIs (success rate, last backup, etc.)
│   │   ├── ExecutionFilters.tsx    # Filter bar (status, workspace, date range)
│   │   ├── ExecutionDetail.tsx     # Slide-in drawer with logs and timeline
│   │   └── ScheduleForm.tsx       # Schedule CRUD (form + list + panel)
│   ├── clients/
│   │   ├── FabricClient.ts   # Base Fabric API client
│   │   ├── WorkspaceClient.ts # Workspace/Item operations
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
│   │   ├── job.routes.ts     # POST/GET /api/jobs
│   │   ├── schedule.routes.ts # CRUD /api/schedules
│   │   ├── callback.routes.ts # POST /api/callbacks/execution-{start,end,error}
│   │   ├── execution.routes.ts # GET /api/executions (paginated, filterable)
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
    participant FabricAPI
    participant OneLake
    participant Notebook
    
    User->>Frontend: Open PRA Zone Manager
    Frontend->>FabricAPI: List Workspaces (with token)
    FabricAPI-->>Frontend: Workspaces list
    
    User->>Frontend: Expand Workspace
    Frontend->>FabricAPI: List Lakehouses
    FabricAPI-->>Frontend: Lakehouses list
    
    User->>Frontend: Expand Lakehouse/Files
    Frontend->>OneLake: List path (DFS API)
    OneLake-->>Frontend: Files and folders
    
    User->>Frontend: Select items + Click Deploy
    Frontend->>Frontend: Generate notebook code
    Frontend->>FabricAPI: POST /workspaces/{id}/items
    FabricAPI-->>Frontend: Notebook created (202 Accepted)
    
    User->>Notebook: Open & Execute in Fabric
    Notebook->>OneLake: Read source data
    Notebook->>Storage: Write to Azure Storage
```

### Authentication Flow

The workload uses the Fabric Workload SDK for authentication:

```typescript
// Get token for Fabric API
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

1. **Job Management**: Create, track, and retry copy jobs with per-workspace isolation
2. **Notebook Callbacks**: Notebooks report execution status (start/end/error) to the backend via authenticated HTTP callbacks
3. **Scheduling**: Create/update/delete notebook schedules via the Fabric REST API
4. **Execution Dashboard**: Real-time KPIs, paginated history, workspace-scoped filtering
5. **Status Reconciliation**: Background polling (SyncService) reconciles execution statuses with the Fabric API as a safety net
6. **Audit Log**: Tracks all operations per workspace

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

## 🔧 Development

### Deployment & Testing (inside Fabric)

> ⚠️ Le frontend est un workload Fabric — il fonctionne uniquement dans l'iframe Fabric. Pas de mode standalone.

**Étapes pour déployer la v2 avec backend :**

```powershell
# 1. Créer le compte CosmosDB (si pas déjà fait — voir Step 2)
# Les containers (jobs, schedules, executions, audit-log) sont créés automatiquement au premier démarrage.

# 2. Déployer le backend sur l'App Service
cd Workload/Backend
npm install
npm run build
# Déployer via zip push ou Azure CLI (az webapp deploy)

# 3. Configurer les variables d'environnement du backend sur l'App Service
az webapp config appsettings set --name pra-zone-backend --resource-group pra-zone-manager-rg --settings `
  NODE_ENV=production `
  PORT=8080 `
  COSMOS_ENDPOINT="https://pra-zone-cosmos.documents.azure.com:443/" `
  COSMOS_KEY="<your-cosmos-key>" `
  CORS_ORIGIN="https://pra.yourdomain.com" `
  CALLBACK_AUTH_TOKEN="<generate-a-strong-token>"

# 4. Builder le frontend avec l'URL du backend
cd Workload/Frontend
echo "VITE_API_URL=https://pra-zone-backend.azurewebsites.net/api" > .env.production
npm install
npm run build

# 5. Déployer le frontend sur Static Web App
Compress-Archive -Path .\dist\* -DestinationPath frontend-dist.zip
# Uploader le zip dans Azure Cloud Shell puis :
$TOKEN = az staticwebapp secrets list --name pra-zone-frontend --resource-group pra-zone-manager-rg --query "properties.apiKey" -o tsv
npx @azure/static-web-apps-cli deploy ./frontend-dist --deployment-token $TOKEN --env production

# 6. Builder et uploader le package workload NuGet
cd build
nuget pack package.nuspec -OutputDirectory .
# Uploader via admin.fabric.microsoft.com → Workload Publishing
```

**Tester dans Fabric :**

1. Ouvrir le portail Fabric → Créer un nouvel item PRA Zone Manager
2. Parcourir l'arbre OneLake → sélectionner des fichiers/tables
3. Configurer la destination Azure Storage → Déployer le notebook
4. Vérifier le job dans l'onglet **Executions** (polling toutes les 30s)
5. Exécuter le notebook dans Fabric → le callback met à jour le statut automatiquement
6. Onglet **Schedules** : créer un schedule → vérifie qu'il apparaît dans Fabric
7. Dashboard **KPIs** : taux de succès, dernière sauvegarde, prochaine exécution

### Backend Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `COSMOS_ENDPOINT` | ✅ | CosmosDB account endpoint |
| `COSMOS_KEY` | ❌ | Account key (omit for Managed Identity) |
| `COSMOS_DATABASE_NAME` | ❌ | Database name (default: `pra-workload`) |
| `CALLBACK_AUTH_TOKEN` | ❌ | Global auth token for notebook callbacks (permissive if unset) |
| `FABRIC_TENANT_ID` | ❌ | Azure AD tenant for Fabric API scheduling |
| `FABRIC_CLIENT_ID` | ❌ | Service principal client ID |
| `FABRIC_CLIENT_SECRET` | ❌ | Service principal client secret |
| `SYNC_POLLING_ENABLED` | ❌ | Enable/disable status reconciliation polling (default: `true`) |
| `SYNC_POLLING_INTERVAL_MS` | ❌ | Polling interval in ms (default: `300000` = 5 min) |

### Backend Tests

```powershell
cd Workload/Backend
npm install
npm test     # 452+ tests (routes, sync, fabric-api — tous mockés, pas besoin de CosmosDB)
```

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
