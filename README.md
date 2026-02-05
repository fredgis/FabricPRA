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

# Create Function App for Backend (for future use)
az functionapp create `
  --name pra-zone-backend `
  --resource-group pra-zone-manager-rg `
  --consumption-plan-location westeurope `
  --runtime node `
  --runtime-version 20 `
  --functions-version 4 `
  --storage-account <storage-account-name>
```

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

### Step 6: Deploy Frontend

```powershell
# Build frontend
cd Workload/Frontend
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

### Step 7: Build and Upload Workload Package

```powershell
# Build NuGet package
cd build
nuget pack package.nuspec -OutputDirectory .

# Upload to Fabric Admin Portal
# Go to admin.fabric.microsoft.com → Workload Publishing → Upload
```

### Step 8: Enable Workload in Fabric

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
        Backend[Azure Functions Backend<br/>Node.js<br/>Reserved for future use]
    end
    
    subgraph "Azure"
        Storage[(Azure Storage<br/>Blob/ADLS Gen2<br/>Backup Destination)]
        EntraID[Microsoft Entra ID<br/>Authentication]
    end
    
    FabricUI -->|iframe| Frontend
    Frontend -->|Workload SDK| FabricUI
    Frontend -->|REST API| FabricAPI
    Frontend -->|DFS API| OneLake
    Frontend -.->|Token| EntraID
    
    Backend -.->|Future: Scheduled Jobs| OneLake
    Backend -.->|Future: Copy Operations| Storage
```

### Component Responsibilities

| Component | Technology | Current Role |
|-----------|------------|--------------|
| **Frontend** | React + Fluent UI v9 + TypeScript | Main UI, OneLake browsing, notebook generation, deployment |
| **Backend** | Azure Functions + Node.js | Reserved for future: scheduled jobs, execution history, async operations |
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
│   ├── App.tsx               # Main application component
│   ├── components/
│   │   └── OneLakeTreeBrowser.tsx  # Tree navigation component
│   ├── clients/
│   │   ├── FabricClient.ts   # Base Fabric API client
│   │   ├── WorkspaceClient.ts # Workspace/Item operations
│   │   └── OneLakeClient.ts  # OneLake DFS API client
│   └── context/
│       └── WorkloadContext.tsx # React context for workloadClient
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

### Backend Role (Future)

The backend Azure Functions app is currently deployed but **not actively used**. It's reserved for future features:

1. **Scheduled Backups**: Trigger backup jobs on a schedule
2. **Execution History**: Store job history in a database
3. **Async Operations**: Long-running copy operations with progress tracking
4. **Webhook Callbacks**: Handle Fabric event notifications
5. **Configuration Storage**: Store destination configurations centrally

Current implementation calls Fabric APIs directly from the frontend using the Workload SDK token.

### Key Technologies

| Technology | Purpose |
|------------|---------|
| `@ms-fabric/workload-client` | Fabric Workload SDK for authentication and events |
| `@fluentui/react-components` | Fluent UI v9 components |
| `history` | Browser history management |
| `vite` | Build tooling |
| `TypeScript` | Type safety |

---

## 🔧 Development

### Local Development

```powershell
cd Workload/Frontend
npm install
npm run dev
```

Note: Full functionality requires running inside Fabric iframe. Standalone mode provides limited testing.

### Build Commands

```powershell
# Build frontend
npm run build

# Type check
npm run typecheck

# Create deployment zip
Compress-Archive -Path .\dist\* -DestinationPath frontend-dist.zip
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
