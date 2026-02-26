# Deployment Architecture

This document outlines the deployment architecture for the Backup for PRA Zone Manager workload.

## Hosting Options

### Option 1: Azure App Service (Recommended for MVP)

**Benefits:**
- Easy deployment and management
- Built-in scaling
- Integrated with Azure ecosystem
- Cost-effective for low-medium traffic

**Architecture:**
```
├── Azure App Service (Backend)
│   ├── Runtime: Node.js 18 LTS
│   ├── Managed Identity: Enabled
│   └── Application Insights: Enabled
│
├── Azure Static Web Apps (Frontend)
│   ├── Framework: React
│   └── CDN: Integrated
│
└── Azure Storage Account
    └── Backup destination
```

### Option 2: Azure Functions

**Benefits:**
- Serverless, pay-per-execution
- Automatic scaling
- Good for sporadic workloads

**Use when:**
- Backup jobs are infrequent
- Cost optimization is priority

### Option 3: Azure Container Apps

**Benefits:**
- Microservices architecture
- Better isolation
- Kubernetes-based

**Use when:**
- Need advanced orchestration
- Planning to scale to multiple services
- Require container-based deployment

## Infrastructure as Code

### Bicep Example

```bicep
// Resource Group
resource rg 'Microsoft.Resources/resourceGroups@2021-04-01' = {
  name: 'pra-zone-manager-rg'
  location: 'eastus'
}

// App Service Plan
resource appServicePlan 'Microsoft.Web/serverfarms@2022-03-01' = {
  name: 'pra-zone-plan'
  location: rg.location
  sku: {
    name: 'B1'
    tier: 'Basic'
  }
  properties: {
    reserved: true // Linux
  }
}

// Backend App Service
resource backendApp 'Microsoft.Web/sites@2022-03-01' = {
  name: 'pra-zone-backend'
  location: rg.location
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: appServicePlan.id
    siteConfig: {
      linuxFxVersion: 'NODE|18-lts'
      appSettings: [
        {
          name: 'NODE_ENV'
          value: 'production'
        }
      ]
    }
  }
}

// Storage Account
resource storageAccount 'Microsoft.Storage/storageAccounts@2022-09-01' = {
  name: 'prazonebackups'
  location: rg.location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
}

// Role Assignment
resource roleAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storageAccount.id, backendApp.id)
  scope: storageAccount
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe') // Storage Blob Data Contributor
    principalId: backendApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}
```

## Network Architecture

```
Internet
    ↓
Azure Front Door / CDN
    ↓
┌─────────────────────────────────────┐
│         Azure Static Web Apps        │
│            (Frontend)                │
└─────────────────────────────────────┘
    ↓ HTTPS
┌─────────────────────────────────────┐
│         Azure App Service            │
│            (Backend API)             │
│    - Managed Identity Enabled        │
│    - HTTPS Only                      │
└─────────────────────────────────────┘
    ↓                      ↓
Microsoft Fabric      Azure Storage
(OneLake)             (Backup Dest)
```

## Security Considerations

1. **Network Security:**
   - All traffic over HTTPS
   - Consider Azure Private Link for sensitive data
   - Use Azure WAF for additional protection

2. **Identity:**
   - System-assigned managed identity for backend
   - Entra ID authentication for users

3. **Data:**
   - Encryption at rest (Azure Storage default)
   - Encryption in transit (TLS 1.2+)

## Monitoring

- Application Insights for telemetry
- Log Analytics for structured logs
- Azure Monitor for alerts

## Cost Estimation (Monthly)

**Small deployment:**
- App Service B1: ~$13
- Static Web App: Free tier
- Storage: ~$1-5 (depending on usage)
**Total: ~$15-20/month**

**Medium deployment:**
- App Service S1: ~$70
- Static Web App: Standard tier ~$9
- Storage: ~$10-50
**Total: ~$90-130/month**
