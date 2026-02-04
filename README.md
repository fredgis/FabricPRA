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
- Microsoft Fabric workspace
- Microsoft Entra ID app registration (for production)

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

### 2. Configure Microsoft Entra ID

1. **Register Application:**
   - Go to Azure Portal > Microsoft Entra ID > App registrations
   - Click "New registration"
   - Name: "PRA Zone Manager"
   - Supported account types: Single tenant
   - Redirect URI: Add your frontend URL

2. **Configure API Permissions:**
   - Add Microsoft Graph permissions if needed for OneLake access
   - Add Storage permissions for Azure Storage

3. **Enable Managed Identity:**
   ```powershell
   # Enable system-assigned identity for backend
   az webapp identity assign `
     --name pra-zone-backend `
     --resource-group pra-zone-manager-rg
   
   # Get the principal ID
   $principalId = az webapp identity show `
     --name pra-zone-backend `
     --resource-group pra-zone-manager-rg `
     --query principalId -o tsv
   
   # Grant Storage Blob Data Contributor role
   az role assignment create `
     --assignee $principalId `
     --role "Storage Blob Data Contributor" `
     --scope "/subscriptions/<subscription-id>/resourceGroups/pra-zone-manager-rg/providers/Microsoft.Storage/storageAccounts/prazonebackups"
   ```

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

### 5. Deploy Services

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
```powershell
cd Workload/Frontend
npm run build

# Deploy via SWA CLI
npm install -g @azure/static-web-apps-cli

# Get deployment token
$TOKEN = az staticwebapp secrets list --name pra-zone-frontend --resource-group pra-zone-manager-rg --query "properties.apiKey" -o tsv

# Deploy
swa deploy ./dist --deployment-token $TOKEN --env production
```

### 6. Create NuGet Package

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

### 7. Upload Workload to Fabric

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

### 8. Local Development with DevGateway (Optional)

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

## 📝 Common Issues

### Issue: Package validation fails

**Solution:** Ensure all URLs in `WorkloadManifest.xml` are:
- HTTPS only
- Subdomains of your verified Entra domain
- Return HTTP 200-399 status codes

### Issue: Authentication fails

**Solution:** 
- Verify Entra App ID is correct
- Check redirect URIs are properly configured
- Ensure managed identity has proper role assignments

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

### What Works Now:

1. **UI**: Full Fabric-native interface with Fluent UI
2. **Directory Browser**: Tree view for OneLake selection (using mock data)
3. **Job Creation**: Create and track copy jobs
4. **Storage Integration**: Azure Storage upload with Managed Identity
5. **Package**: Complete deployable workload package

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
