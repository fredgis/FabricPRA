# PRA Zone Manager for Microsoft Fabric

A production-ready Microsoft Fabric workload for zone-based disaster recovery (PRA) of OneLake data to Azure Storage.

## 🎯 Overview

PRA Zone Manager enables organizations to implement disaster recovery strategies by:
- Selecting OneLake directories through an intuitive tree browser
- Configuring Azure Storage destinations (Blob/ADLS Gen2)
- Triggering and monitoring copy/backup jobs
- Tracking progress with detailed logs
- Retrying failed operations

## 🏗️ Architecture

### High-Level Architecture

```mermaid
graph TB
    subgraph "Microsoft Fabric"
        UI[Fabric UI]
        OneLake[(OneLake)]
    end
    
    subgraph "PRA Zone Manager Workload"
        Frontend[React Frontend<br/>Fluent UI]
        Backend[Node.js Backend<br/>Express API]
    end
    
    subgraph "Azure"
        Storage[(Azure Storage<br/>Blob/ADLS Gen2)]
        EntraID[Microsoft Entra ID<br/>Managed Identity]
        KeyVault[Azure Key Vault]
    end
    
    UI -->|User Actions| Frontend
    Frontend -->|API Calls| Backend
    Backend -->|Enumerate| OneLake
    Backend -->|Copy Files| Storage
    Backend -.->|Authentication| EntraID
    Backend -.->|Secrets| KeyVault
    EntraID -->|Authorize| Storage
```

### Copy Job Flow

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Backend
    participant OneLake
    participant Storage
    
    User->>Frontend: Select directories & configure destination
    User->>Frontend: Click "Start Backup Job"
    Frontend->>Backend: POST /api/jobs
    Backend->>Backend: Create job (status: queued)
    Backend-->>Frontend: Return job ID
    Backend->>Backend: Start async execution
    Backend->>OneLake: Enumerate files in selected paths
    OneLake-->>Backend: Return file list
    Backend->>Backend: Update progress (total files/bytes)
    
    loop For each file
        Backend->>Storage: Upload file
        Storage-->>Backend: Upload complete
        Backend->>Backend: Update progress (copied files/bytes)
    end
    
    Backend->>Backend: Mark job as completed
    
    loop Every 5 seconds
        Frontend->>Backend: GET /api/jobs
        Backend-->>Frontend: Return updated job list
        Frontend->>Frontend: Update UI with progress
    end
```

## 📋 Prerequisites

- **PowerShell 7+** (pwsh) - [Install PowerShell](https://aka.ms/powershell)
- Node.js 18+ and npm
- Azure subscription
- Microsoft Fabric workspace with Admin access
- Microsoft Entra ID app registration (configured as SPA with multitenant support)
- Custom domain verified in Microsoft Entra ID (for Fabric workload deployment)
- NuGet CLI for building workload packages

## 🚀 Quick Start

### Local Development

1. **Clone the repository**
   ```powershell
   git clone https://github.com/fredgis/FabricPRA.git
   cd FabricPRA
   ```

2. **Install dependencies**
   ```powershell
   # Frontend
   cd Workload/Frontend
   npm install
   
   # Backend
   cd ../Backend
   npm install
   cd ../..
   ```

3. **Run locally**
   ```powershell
   # Terminal 1 - Backend
   cd Workload/Backend
   npm run dev
   
   # Terminal 2 - Frontend
   cd Workload/Frontend
   npm run dev
   ```

4. **Access the application**
   - Frontend: http://localhost:3000
   - Backend API: http://localhost:5000

## 🔨 Build Process

### Build the Workload

```powershell
# Run the build script
pwsh ./build/scripts/Build.ps1
```

This will:
1. Install dependencies for frontend and backend
2. Build TypeScript frontend to production bundle
3. Build TypeScript backend to JavaScript

### Generate Fabric Workload Package

```powershell
# Run the package script
pwsh ./build/scripts/Package.ps1
```

This creates:
- `build/package/` - Complete workload package
- `build/FredGis.PRAZoneManager.1.0.0.nupkg` - NuGet package (if NuGet CLI available)

**Package Contents:**
- `WorkloadManifest.xml` - Workload definition
- `Product.json` - Workload metadata
- `items/PRAZoneConfig/` - Custom item type definition
- `Frontend/` - Built React application
- `Backend/` - Built Node.js service

## 📦 Deployment to Microsoft Fabric

### 1. Prepare Azure Resources

**Required Azure Resources:**
- Azure Storage Account (for backup destination)
- App Service or Azure Functions (for hosting backend)
- Static Web App or App Service (for hosting frontend)
- Microsoft Entra ID App Registration

**Example using Azure CLI:**
```powershell
# Create resource group
az group create --name pra-zone-manager-rg --location eastus

# Create storage account for backups
az storage account create `
  --name prazonebackups `
  --resource-group pra-zone-manager-rg `
  --location eastus `
  --sku Standard_LRS

# Create App Service Plan
az appservice plan create `
  --name pra-zone-plan `
  --resource-group pra-zone-manager-rg `
  --sku B1 `
  --is-linux

# Create Web App for Backend
az webapp create `
  --name pra-zone-backend `
  --resource-group pra-zone-manager-rg `
  --plan pra-zone-plan `
  --runtime "NODE:20-lts"

# Create Static Web App for Frontend
az staticwebapp create `
  --name pra-zone-frontend `
  --resource-group pra-zone-manager-rg `
  --location eastus
```

### 2. Configure Microsoft Entra ID Application

> ⚠️ **Critical**: The Entra ID app configuration is essential for the workload to function. Follow these steps exactly.

#### Step 1: Register Application

1. Go to **Azure Portal** → **Microsoft Entra ID** → **App registrations**
2. Click **"+ New registration"**
3. Configure:
   - **Name**: `PRA Zone Manager` (or your workload name)
   - **Supported account types**: **"Accounts in any organizational directory (Any Microsoft Entra ID tenant - Multitenant)"**
   - Click **Register**

4. Note the **Application (client) ID** - you'll need this for the manifest

#### Step 2: Configure Authentication (SPA Platform)

> ⚠️ **Important**: You MUST use **Single-page application (SPA)** platform, NOT Web platform.

1. Go to **Authentication** → **+ Add a platform** → **Single-page application**
2. Add these **Redirect URIs**:
   ```
   http://localhost:60006/close
   https://app.powerbi.com/workloadSignIn/{YOUR-TENANT-ID}/Org.YourWorkloadName
   https://app.fabric.microsoft.com/workloadSignIn/{YOUR-TENANT-ID}/Org.YourWorkloadName
   https://your-frontend-domain.com/close
   ```
   Replace `{YOUR-TENANT-ID}` with your Fabric tenant ID and update the workload name.

3. In **Implicit grant and hybrid flows**, check:
   - ✅ **Access tokens**
   - ✅ **ID tokens**

4. Set **Allow public client flows** → **Yes**

5. Click **Save**

#### Step 3: Configure API Permissions

1. Go to **API permissions** → **+ Add a permission**
2. Click **APIs my organization uses** tab
3. Search for **"Power BI Service"** and select it
4. Select **Delegated permissions**
5. Add these permissions:
   - `Workspace.Read.All`
   - `Item.Read.All`
   - `Item.ReadWrite.All`
   - `Item.Execute.All`
   - `Item.Reshare.All`
   - (Add any other permissions shown)

6. Click **Add permissions**
7. Click **"Grant admin consent for [tenant]"** button
8. Confirm the consent

#### Step 4: Expose an API (Optional but Recommended)

1. Go to **Expose an API**
2. Click **+ Add** next to "Application ID URI"
3. Accept the default value (e.g., `api://your-app-id`)
4. Click **Save**

#### Step 5: Verify Configuration

Your app should have:
- ✅ Multitenant support enabled
- ✅ SPA redirect URIs (not Web)
- ✅ Access tokens and ID tokens enabled
- ✅ Public client flows allowed
- ✅ Power BI Service permissions with admin consent

### 3. Configure Custom Domain (Required for Fabric)

> ⚠️ **Important**: Microsoft Fabric requires your frontend URL to be a subdomain of a verified domain in your Microsoft Entra tenant. Azure Static Web Apps default URLs (`*.azurestaticapps.net`) will **NOT** work.

**Step 1: Purchase/Configure a Domain**

You need a custom domain. Options:
- **Cloudflare Registrar** - Price at cost (~8€/year for .com)
- **Namecheap** - Cheap exotic TLDs (~1-2€/year for .xyz)
- **Porkbun** - Good value
- **Azure App Service Domains** - Integrated with Azure (~12€/year)

**Step 2: Verify Domain in Microsoft Entra**

1. Go to https://entra.microsoft.com
2. Navigate to **Identity → Settings → Domain names → + Add custom domain**
3. Enter your domain (e.g., `yourdomain.com`)
4. Add the TXT record shown to your DNS zone
5. Click **Verify**

**Step 3: Configure Custom Domain on Static Web App**

1. Go to Azure Portal → your Static Web App
2. **Custom domains → + Add**
3. Enter subdomain (e.g., `pra.yourdomain.com`)
4. Azure will provide a CNAME target
5. Add CNAME record in your DNS:
   - Type: `CNAME`
   - Host: `pra`
   - Value: `<your-static-app>.azurestaticapps.net`
6. Wait for validation (5-15 minutes for SSL certificate)

### 4. Update Workload Manifest Files

The Fabric workload package requires specific file formats. Here are the correct templates:

#### WorkloadManifest.xml

> ⚠️ **Critical Format Rules:**
> - Root element MUST be `<WorkloadManifestConfiguration>` with `SchemaVersion="2.0.0"`
> - WorkloadName MUST start with `Org.` prefix
> - Only `Frontend` endpoint is allowed (not `Backend`)
> - `IsEndpointResolutionService` should be `false`

```xml
<?xml version='1.0' encoding='utf-8'?>
<WorkloadManifestConfiguration SchemaVersion="2.0.0">
  <Workload WorkloadName="Org.YourWorkloadName" HostingType="FERemote">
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

#### Product.json

> ⚠️ **Required Fields:**
> - `learningMaterials` must have at least 1 item
> - `productDetail` must include `image`, `slideMedia`
> - `supportLink` must include `certification`, `license`, `terms`, `privacy`, `help`, `documentation`
> - `icon` must be an object with `name` property, not a string

```json
{
  "name": "Product",
  "version": "1.100",
  "displayName": "Your Workload Name",
  "fullDisplayName": "Your Workload Full Name",
  "description": "Description of your workload",
  "favicon": "assets/icon.png",
  "icon": {
    "name": "assets/icon.png"
  },
  "homePage": {
    "learningMaterials": [
      {
        "title": "Getting Started",
        "introduction": "Learn how to use this workload",
        "description": "Step by step guide",
        "image": "assets/icon.png",
        "link": "https://github.com/your/repo"
      }
    ],
    "newSection": {
      "customActions": [],
      "recommendedItemTypes": ["YourItemType"]
    }
  },
  "createExperience": {
    "description": "Create items description",
    "cards": [
      {
        "title": "Your Item",
        "description": "Item description",
        "icon": { "name": "assets/icon.png" },
        "icon_small": { "name": "assets/icon.png" },
        "availableIn": ["home", "create-hub", "workspace-plus-new"],
        "itemType": "YourItemType",
        "createItemDialogConfig": {
          "onCreationFailure": { "action": "item.onCreationFailure" },
          "onCreationSuccess": { "action": "item.onCreationSuccess" }
        }
      }
    ]
  },
  "productDetail": {
    "publisher": "Your Name",
    "slogan": "Your slogan",
    "description": "Detailed description",
    "image": {
      "mediaType": 0,
      "source": "assets/icon.png"
    },
    "slideMedia": [
      {
        "mediaType": 0,
        "source": "assets/icon.png"
      }
    ],
    "supportLink": {
      "documentation": {"url": "https://github.com/your/repo"},
      "certification": {"url": "https://github.com/your/repo"},
      "help": {"url": "https://github.com/your/repo/issues"},
      "privacy": {"url": "https://github.com/your/repo"},
      "terms": {"url": "https://github.com/your/repo"},
      "license": {"url": "https://github.com/your/repo/blob/main/LICENSE"}
    }
  }
}
```

#### Item Manifest (e.g., PRAZoneConfigItem.xml)

> ⚠️ **Critical Format Rules:**
> - Root element MUST be `<ItemManifestConfiguration>` with `SchemaVersion="2.0.0"`
> - TypeName format: `{WorkloadName}.{ItemType}` (e.g., `Org.PRAZoneManager.PRAZoneConfig`)

```xml
<?xml version="1.0" encoding="utf-8"?>
<ItemManifestConfiguration SchemaVersion="2.0.0">
  <Item TypeName="Org.YourWorkloadName.YourItemType" Category="Data">
    <Workload WorkloadName="Org.YourWorkloadName" />
  </Item>
</ItemManifestConfiguration>
```

#### Item JSON (e.g., PRAZoneConfigItem.json)

> ⚠️ **Required Fields:**
> - `displayNamePlural` is required
> - `icon` must be an object, not a string
> - `version` format is `"1.100"` not `"1.0.0"`

```json
{
  "name": "YourItemType",
  "version": "1.100",
  "displayName": "Your Item Display Name",
  "displayNamePlural": "Your Items Display Name Plural",
  "editor": {
    "path": "/YourItemType-editor"
  },
  "icon": { "name": "assets/icon.png" },
  "activeIcon": { "name": "assets/icon.png" },
  "contextMenuItems": [],
  "quickActionItems": [],
  "supportedInMonitoringHub": true,
  "supportedInDatahubL1": true,
  "itemJobActionConfig": {},
  "itemSettings": {
    "getItemSettings": { "action": "getItemSettings" }
  },
  "editorTab": {
    "onDeactivate": "item.tab.onDeactivate",
    "canDeactivate": "item.tab.canDeactivate",
    "canDestroy": "item.tab.canDestroy",
    "onDestroy": "item.tab.onDestroy",
    "onDelete": "item.tab.onDelete"
  },
  "createItemDialogConfig": {
    "onCreationFailure": { "action": "item.onCreationFailure" },
    "onCreationSuccess": { "action": "item.onCreationSuccess" }
  }
}
```

### 5. Integrate Fabric Workload SDK in Frontend

> ⚠️ **Critical**: Your frontend MUST use the `@ms-fabric/workload-client` SDK to communicate with Fabric. A standard React app will NOT work.

#### Install SDK

```powershell
cd Workload/Frontend
npm install @ms-fabric/workload-client history
```

#### Entry Point (main.tsx)

Replace your standard React entry point with the Fabric bootstrap:

```typescript
import { bootstrap } from '@ms-fabric/workload-client';

// Handle authentication redirect
const redirectUriPath = '/close';
const url = new URL(window.location.href);
if (url.pathname?.startsWith(redirectUriPath)) {
  if (url?.hash?.includes("error")) {
    console.error('Authentication error:', url.hash);
  }
  window.close();
}

// Check if running inside Fabric iframe or standalone
const isInFabric = window.parent !== window;

if (isInFabric) {
  bootstrap({
    initializeWorker: (params) => {
      return import('./index.worker').then(({ initialize }) => initialize(params));
    },
    initializeUI: (params) => {
      return import('./index.ui').then(({ initialize }) => initialize(params));
    },
  });
} else {
  // Standalone mode for testing outside Fabric
  import('./index.standalone').then(({ initialize }) => initialize());
}
```

#### UI Initializer (index.ui.tsx)

```typescript
import { createBrowserHistory } from 'history';
import { createRoot } from 'react-dom/client';
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { createWorkloadClient, InitParams } from '@ms-fabric/workload-client';
import App from './App';

export async function initialize(params: InitParams) {
  const workloadClient = createWorkloadClient();
  const history = createBrowserHistory();

  // Handle navigation events from Fabric
  workloadClient.navigation.onNavigate((route) => {
    history.replace(route.targetUrl);
  });

  // Handle tab actions from Fabric
  workloadClient.action.onAction(async function ({ action, data }) {
    switch (action) {
      case 'item.tab.onInit':
        return { title: 'Your Item Title' };
      case 'item.tab.canDeactivate':
        return { canDeactivate: true };
      case 'item.tab.onDeactivate':
      case 'item.tab.canDestroy':
      case 'item.tab.onDestroy':
      case 'item.tab.onDelete':
        return {};
      default:
        return {};
    }
  });

  const root = createRoot(document.getElementById('root')!);
  root.render(
    <FluentProvider theme={webLightTheme}>
      <App />
    </FluentProvider>
  );
}
```

#### Worker Initializer (index.worker.ts)

```typescript
import { createWorkloadClient, InitParams, NotificationType } from '@ms-fabric/workload-client';

export async function initialize(params: InitParams) {
  const workloadClient = createWorkloadClient();

  workloadClient.action.onAction(async function ({ action, data }) {
    switch (action) {
      case 'item.onCreationSuccess': {
        const itemData = data as { item: { objectId: string; itemType: string } };
        await workloadClient.page.open({
          workloadName: 'Org.YourWorkloadName',
          route: `/YourItemType-editor/${itemData.item.objectId}` as any,
        });
        return { succeeded: true };
      }
      case 'item.onCreationFailure': {
        const failureData = data as { errorCode?: string };
        await workloadClient.notification.open({
          title: 'Error creating item',
          notificationType: NotificationType.Error,
          message: `Failed to create item. Error: ${failureData.errorCode || 'Unknown'}`,
        });
        return;
      }
      default:
        return {};
    }
  });
}
```

### 6. Deploy Services

**Backend:**
```powershell
cd Workload/Backend
npm run build

Compress-Archive -Path dist, node_modules, package.json, package-lock.json -DestinationPath backend.zip -Force

# Deploy to App Service
az webapp deployment source config-zip `
  --name pra-zone-backend `
  --resource-group pra-zone-manager-rg `
  --src backend.zip
```

**Frontend:**

> 💡 **Note**: The frontend uses `VITE_API_URL` environment variable for the backend URL. The default is `https://pra-zone-backend.azurewebsites.net/api`. Set this during build if using a different backend.

```powershell
cd Workload/Frontend

# Set backend URL if different from default
$env:VITE_API_URL = "https://your-backend.azurewebsites.net/api"

npm run build

# Deploy via SWA CLI
npm install -g @azure/static-web-apps-cli

# Get deployment token
$TOKEN = az staticwebapp secrets list --name pra-zone-frontend --resource-group pra-zone-manager-rg --query "properties.apiKey" -o tsv

# Deploy
swa deploy ./dist --deployment-token $TOKEN --env production
```

### 7. Create NuGet Package

#### Package Structure

The Fabric workload package is a NuGet package with specific structure:

```
YourWorkload.nupkg
├── BE/                    # Backend files (XML manifests)
│   ├── WorkloadManifest.xml
│   └── YourItemType.xml
├── FE/                    # Frontend files (JSON + assets)
│   ├── Product.json
│   ├── YourItemType.json
│   └── assets/
│       └── icon.png
└── [NuGet metadata files]
```

#### NuSpec File

> ⚠️ **Critical Rules:**
> - Use schema `http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd`
> - XML files go to `target="BE"`
> - JSON files go to `target="FE"`
> - Assets go to `target="FE\assets"`
> - ID must match WorkloadName (e.g., `Org.PRAZoneManager`)
> - No `.md` files allowed in assets folder

```xml
<?xml version="1.0"?>
<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">
  <metadata>
    <id>Org.YourWorkloadName</id>
    <version>1.0.0</version>
    <authors>Your Name</authors>
    <owners>Your Name</owners>
    <description>Your workload description</description>
    <requireLicenseAcceptance>false</requireLicenseAcceptance>
  </metadata>
  <files>
    <file src="WorkloadManifest.xml" target="BE" />
    <file src="Product.json" target="FE" />
    <file src="YourItemType.xml" target="BE" />
    <file src="YourItemType.json" target="FE" />
    <file src="assets\**" target="FE\assets" />
  </files>
</package>
```

#### Build Package

```powershell
# Download NuGet CLI if needed
Invoke-WebRequest -Uri "https://dist.nuget.org/win-x86-commandline/latest/nuget.exe" -OutFile "nuget.exe"

# Create package
.\nuget.exe pack YourWorkload.nuspec -OutputDirectory . -NoPackageAnalysis
```

### 8. Upload Workload to Fabric

1. **Enable Developer Mode (for testing):**
   - Go to Fabric Admin Portal → Tenant settings
   - Enable **"Workloads Developer mode"**

2. **Upload Package:**
   - Go to Fabric Admin Portal → Workload Management
   - Click **"Upload workload"**
   - Select your `.nupkg` file
   - Wait for validation

3. **Common Validation Errors:**

| Error | Solution |
|-------|----------|
| `Cannot deserialize XML: There is an error in XML document (2, 2)` | Check root element is `WorkloadManifestConfiguration` or `ItemManifestConfiguration` with `SchemaVersion="2.0.0"` |
| `WorkloadName must start with 'Org.' prefix` | Change WorkloadName to start with `Org.` |
| `Frontend Uri domain not in tenant domains list` | Configure custom domain verified in Entra (see step 3) |
| `The 'Name' element is invalid - Backend` | Only `Frontend` endpoint is allowed, remove Backend |
| `Items manifests are missing in package` | Ensure item XML/JSON files are at package root, not in subdirectories |
| `Invalid file types: README.md` | Remove any `.md` files from assets folder |
| `Required properties missing: displayNamePlural` | Add `displayNamePlural` to item JSON |
| `Invalid type. Expected Object but got String. Path 'icon'` | Change `"icon": "name.png"` to `"icon": {"name": "name.png"}` |

### 9. Local Development with DevGateway (Optional)

For local development without uploading to Fabric, use the DevGateway from the [Fabric Extensibility Toolkit](https://github.com/microsoft/Microsoft-Fabric-tools-workload):

```powershell
# Clone the sample repo
git clone https://github.com/microsoft/Microsoft-Fabric-tools-workload.git

# Create .env.dev file
Copy-Item Workload\.env.template Workload\.env.dev

# Edit .env.dev with your values
# WORKLOAD_NAME=Org.YourWorkload
# FRONTEND_URL=https://localhost:5001
# FRONTEND_APPID=your-app-id

# Run setup
.\scripts\Setup\SetupWorkload.ps1

# Start DevGateway (registers local workload with Fabric)
.\scripts\Run\StartDevGateway.ps1

# Start DevServer (serves your frontend)
.\scripts\Run\StartDevServer.ps1
```

The DevGateway allows testing your workload in Fabric without domain verification requirements.

## 🔐 Security

### Authentication & Authorization

- **Microsoft Entra ID**: All authentication via Entra ID
- **Managed Identity**: Backend uses system-assigned managed identity for Azure Storage access
- **No Secrets in Code**: All sensitive configuration stored in Azure Key Vault
- **RBAC**: Role-based access control for configuration and execution

### Required Permissions

**Fabric:**
- Workspace Admin or higher to create PRA Zone Config items
- Contributor to configure and execute jobs

**Azure Storage:**
- "Storage Blob Data Contributor" role on target container

**OneLake:**
- Read permissions on source workspaces/lakehouses

### Security Best Practices

✅ Use Managed Identity (enabled by default)  
✅ Store secrets in Azure Key Vault  
✅ Enable HTTPS only  
✅ Implement proper RBAC  
✅ Regular security audits  
❌ Never commit secrets to git  
❌ Never use connection strings in code  

## 🛠️ Development

### Project Structure

```
FabricPRA/
├── Workload/
│   ├── Frontend/              # React + TypeScript UI
│   │   ├── src/
│   │   │   ├── components/    # UI components
│   │   │   ├── services/      # API client
│   │   │   └── types/         # TypeScript types
│   │   └── package.json
│   ├── Backend/               # Node.js + Express API
│   │   ├── src/
│   │   │   ├── routes/        # API endpoints
│   │   │   ├── services/      # Business logic
│   │   │   └── types/         # TypeScript types
│   │   └── package.json
│   └── Manifest/              # Workload definition
│       ├── WorkloadManifest.xml
│       ├── Product.json
│       └── items/
│           └── PRAZoneConfig/
├── build/
│   └── scripts/               # Build & package scripts
└── docs/                      # Additional documentation
```

### API Endpoints

**OneLake:**
- `GET /api/onelake/directories?path=/` - List OneLake directories

**Jobs:**
- `POST /api/jobs` - Create copy job
- `GET /api/jobs` - List all jobs
- `GET /api/jobs/:id` - Get job details
- `POST /api/jobs/:id/retry` - Retry failed job

### Frontend Components

- **OneLakeTreeBrowser** - Tree view with lazy loading and multi-select
- **DestinationConfigForm** - Azure Storage configuration
- **JobList** - Job monitoring with real-time updates

## 🧪 Testing

```powershell
# Frontend tests (when implemented)
cd Workload/Frontend
npm test

# Backend tests (when implemented)
cd Workload/Backend
npm test
```

## 📝 Common Issues & Troubleshooting

### Issue: "Cannot deserialize XML: There is an error in XML document (2, 2)"

**Cause:** Incorrect root element in manifest XML files.

**Solution:** 
- WorkloadManifest.xml must have root `<WorkloadManifestConfiguration SchemaVersion="2.0.0">`
- Item XML files must have root `<ItemManifestConfiguration SchemaVersion="2.0.0">`

### Issue: "WorkloadName must start with 'Org.' prefix"

**Cause:** Fabric requires all workload names to use the `Org.` prefix.

**Solution:** Rename your workload to `Org.YourWorkloadName` in WorkloadManifest.xml.

### Issue: "Frontend Uri domain not in tenant domains list"

**Cause:** The frontend URL uses a domain not verified in your Entra tenant.

**Solution:**
1. Purchase a custom domain
2. Verify it in Microsoft Entra ID (Settings → Domain names → Add)
3. Configure it on your Static Web App
4. Update WorkloadManifest.xml with the new URL

### Issue: "The 'Name' element is invalid - Backend"

**Cause:** Fabric only accepts a `Frontend` endpoint, not `Backend`.

**Solution:** Remove any `<Endpoint Name="Backend">` from WorkloadManifest.xml.

### Issue: Authentication 400 Bad Request on token endpoint

**Cause:** Wrong redirect URI platform type in Entra app registration.

**Solution:**
1. Go to Entra App → Authentication
2. **Remove** any Web platform redirect URIs
3. Add redirect URIs under **Single-page application (SPA)** platform:
   - `https://app.powerbi.com/workloadSignIn/{tenant-id}/Org.YourWorkload`
   - `https://app.fabric.microsoft.com/workloadSignIn/{tenant-id}/Org.YourWorkload`
   - `https://your-frontend-domain.com/close`
4. Enable **Access tokens** and **ID tokens** checkboxes
5. Set **Allow public client flows** to **Yes**

### Issue: Workload shows blank page in Fabric

**Cause:** Frontend not using Fabric Workload SDK.

**Solution:**
1. Install `@ms-fabric/workload-client`
2. Replace ReactDOM.render with `bootstrap()` from the SDK
3. Create `index.ui.tsx` and `index.worker.ts` initialization files
4. See Section 5 for complete code examples

### Issue: "ERR_CONNECTION_REFUSED to localhost:5000"

**Cause:** Frontend API client pointing to localhost instead of deployed backend.

**Solution:** Update `src/services/api.ts` to use your deployed backend URL:
```typescript
const API_BASE_URL = 'https://your-backend.azurewebsites.net/api';
```

### Issue: Package validation fails

**Solution:** Ensure all URLs in `WorkloadManifest.xml` are:
- HTTPS only
- Subdomains of your verified Entra domain
- Return HTTP 200-399 status codes

### Issue: Item creation dialog doesn't open editor

**Cause:** Worker not handling `item.onCreationSuccess` action.

**Solution:** Implement the action handler in `index.worker.ts` to call `workloadClient.page.open()` with the correct route.

### Issue: Cannot connect to OneLake

**Solution:**
- Verify Fabric workspace permissions
- Check network connectivity
- Ensure proper API authentication tokens

### Issue: Storage upload fails

**Solution:**
- Verify managed identity has "Storage Blob Data Contributor" role
- Check storage account firewall rules
- Ensure container exists or service has permission to create it

## 🎓 First Milestone - "Hello PRA"

The current implementation achieves the first milestone:

✅ Workload scaffolded from Fabric Extensibility Toolkit patterns  
✅ OneLake directory selection UI implemented  
✅ Azure Storage destination configuration  
✅ Test file copy functionality (mock data for MVP)  
✅ Deployable Fabric workload package  
✅ Complete documentation  
✅ Workload loads and authenticates in Fabric  
✅ Item creation works in Fabric workspace  

### What Works Now:

1. **UI**: Full Fabric-native interface with Fluent UI running in Fabric iframe
2. **Directory Browser**: Tree view for OneLake selection (using mock data)
3. **Job Creation**: Create and track copy jobs
4. **Storage Integration**: Azure Storage upload with Managed Identity
5. **Package**: Complete deployable workload package
6. **Authentication**: Fully working Entra ID authentication via Fabric SDK
7. **Item Lifecycle**: Create items in Fabric workspace, open editor

### Known Limitations:

1. Backend calls localhost in browser console (update `api.ts` with Azure URL)
2. OneLake API not yet integrated (mock data only)
3. No actual file copy yet (UI only)

### Next Steps for Production:

1. Replace mock OneLake data with real OneLake API integration
2. Implement actual file enumeration and copying from OneLake
3. Add incremental backup support
4. Implement comprehensive error handling
5. Add unit and integration tests
6. Set up CI/CD pipeline
7. Implement logging to Application Insights
8. Add telemetry and monitoring

## 📚 Resources

- [Fabric Extensibility Toolkit](https://learn.microsoft.com/en-us/fabric/extensibility-toolkit/extensibility-toolkit-overview)
- [Fabric Workload Development](https://learn.microsoft.com/en-us/fabric/workload-development-kit/)
- [Microsoft Fabric Tools Workload](https://github.com/microsoft/Microsoft-Fabric-tools-workload/)
- [Azure Storage SDK](https://docs.microsoft.com/en-us/azure/storage/blobs/)
- [Fluent UI React](https://react.fluentui.dev/)

## 📄 License

MIT License - see LICENSE file for details

## 🤝 Contributing

Contributions welcome! Please read CONTRIBUTING.md first.

## 📧 Support

- Issues: https://github.com/fredgis/FabricPRA/issues
- Documentation: This README and `/docs` folder

---

**Built with ❤️ for Microsoft Fabric**
