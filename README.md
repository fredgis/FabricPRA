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

### 3. Update Workload Manifest

Edit `Workload/Manifest/WorkloadManifest.xml`:

```xml
<AADFEApp>
  <AppId>YOUR-ENTRA-APP-ID-HERE</AppId>
</AADFEApp>
<Endpoints>
  <ServiceEndpoint>
    <Name>Frontend</Name>
    <Url>https://your-frontend.azurestaticapps.net</Url>
    <IsEndpointResolutionService>true</IsEndpointResolutionService>
  </ServiceEndpoint>
  <ServiceEndpoint>
    <Name>Backend</Name>
    <Url>https://pra-zone-backend.azurewebsites.net</Url>
    <IsEndpointResolutionService>false</IsEndpointResolutionService>
  </ServiceEndpoint>
</Endpoints>
```

### 4. Deploy Services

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
1. Build locally:

   cd Workload/Frontend
   npm run build

   1. Zip the dist folder:

   Compress-Archive -Path dist\* -DestinationPath frontend.zip -Force

   1. Upload to Cloud Shell:
    - In Cloud Shell, click Upload/Download (📁 icon)
    - Upload frontend.zip
   2. In Cloud Shell, deploy:

   # Unzip
   unzip frontend.zip -d frontend-dist

   # Get deployment token
   TOKEN=$(az staticwebapp secrets list --name pra-zone-frontend --resource-group pra-zone-manager-rg --query "properties.apiKey" -o
  tsv)

   # Install SWA CLI and deploy
   npm install -g @azure/static-web-apps-cli
   swa deploy ./frontend-dist --deployment-token $TOKEN --env production
```

### 5. Register Workload in Fabric

1. **Generate the package:**
   ```powershell
   pwsh ./build/scripts/Package.ps1
   ```

2. **Upload to Fabric:**
   - Navigate to your Fabric Admin Portal
   - Go to Workload Management
   - Click "Upload workload"
   - Select `build/FredGis.PRAZoneManager.1.0.0.nupkg`
   - Complete the registration wizard

3. **Validate:**
   - Workload should appear in your Fabric workspace
   - Create a new "PRA Zone Configuration" item
   - Test the UI and functionality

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
