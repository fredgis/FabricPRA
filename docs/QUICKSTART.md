# Backup for PRA Zone Manager - Quick Start Guide

This guide will help you get the Backup for PRA Zone Manager workload up and running quickly.

## Prerequisites Checklist

- [ ] Node.js 18 or higher installed
- [ ] npm installed
- [ ] Azure subscription (for deployment)
- [ ] Microsoft Fabric workspace access

## Local Development in 5 Minutes

### 1. Clone and Install (2 minutes)

```bash
# Clone repository
git clone https://github.com/fredgis/FabricPRA.git
cd FabricPRA

# Install frontend dependencies
cd Workload/Frontend
npm install

# Install backend dependencies
cd ../Backend
npm install
cd ../..
```

### 2. Start Development Servers (1 minute)

**Terminal 1 - Backend:**
```bash
cd Workload/Backend
npm run dev
```

Backend will start on `http://localhost:5000`

**Terminal 2 - Frontend:**
```bash
cd Workload/Frontend
npm run dev
```

Frontend will start on `http://localhost:3000`

### 3. Test the Application (2 minutes)

1. Open browser to `http://localhost:3000`
2. You should see the Backup for PRA Zone Manager UI
3. Switch between "Configuration" and "Executions" tabs
4. Try selecting OneLake directories (mock data)
5. Configure a destination (any values for testing)
6. Click "Start Backup Job"

## What You'll See

### Configuration Tab
- **OneLake Directory Tree**: Mock directory structure with workspaces and lakehouses
- **Azure Storage Destination**: Form to configure storage account and container
- **Start Backup Job**: Button to trigger a copy operation

### Executions Tab
- **Job List**: Table showing all backup jobs with status
- **Real-time Updates**: Jobs update every 5 seconds
- **Retry**: Retry button for failed jobs

## API Endpoints Available

All endpoints available at `http://localhost:5000/api`:

- `GET /health` - Health check
- `GET /onelake/directories?path=/` - List OneLake directories (mock)
- `POST /jobs` - Create copy job
- `GET /jobs` - List all jobs
- `GET /jobs/:id` - Get job details
- `POST /jobs/:id/retry` - Retry failed job

## Test API with curl

```bash
# Health check
curl http://localhost:5000/health

# Get OneLake directories
curl http://localhost:5000/api/onelake/directories

# Create a job
curl -X POST http://localhost:5000/api/jobs \
  -H "Content-Type: application/json" \
  -d '{
    "sourcePaths": ["/workspace1/lakehouse1/Files/sample.csv"],
    "destination": {
      "accountName": "testaccount",
      "containerName": "testcontainer",
      "path": "backups",
      "useManagedIdentity": true
    }
  }'

# List jobs
curl http://localhost:5000/api/jobs
```

## Next Steps

1. **For Local Testing**: Current setup works with mock data - perfect for UI development
2. **For Azure Deployment**: See [README.md](../README.md) deployment section
3. **For Production**: Replace mock OneLake service with real API integration

## Common Issues

### Port Already in Use
```bash
# Kill process on port 5000 (backend)
kill $(lsof -ti:5000)

# Kill process on port 3000 (frontend)
kill $(lsof -ti:3000)
```

### Dependencies Installation Failed
```bash
# Clear npm cache
npm cache clean --force

# Remove node_modules and reinstall
rm -rf node_modules package-lock.json
npm install
```

### Build Errors
```bash
# Ensure TypeScript is properly installed
npm install -D typescript

# Check Node version (must be 18+)
node --version
```

## Development Tips

1. **Hot Reload**: Both frontend and backend support hot reload
2. **TypeScript**: All code is TypeScript - check types before running
3. **Logs**: Backend logs appear in Terminal 1
4. **React DevTools**: Install for better frontend debugging

## Project Structure Reference

```
FabricPRA/
├── Workload/
│   ├── Frontend/          ← React UI (port 3000)
│   │   └── src/
│   │       ├── components/
│   │       ├── services/
│   │       └── App.tsx
│   ├── Backend/           ← Express API (port 5000)
│   │   └── src/
│   │       ├── routes/
│   │       ├── services/
│   │       └── index.ts
│   └── Manifest/          ← Workload definition
└── build/
    └── scripts/           ← Build scripts
```

## Ready to Deploy?

See the main [README.md](../README.md) for:
- Azure deployment instructions
- Fabric workload packaging
- Production configuration
- Security setup

---

**Need Help?** Check the [README.md](../README.md) or open an issue on GitHub.
