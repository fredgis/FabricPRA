#!/usr/bin/env pwsh
#Requires -Version 7.0  # Requires PowerShell 7.0 or higher

<#
.SYNOPSIS
    Builds the Backup for PRA Zone Manager Workload.

.DESCRIPTION
    Installs dependencies and builds both the frontend and backend components
    of the Backup for PRA Zone Manager workload.

.EXAMPLE
    pwsh ./build/scripts/Build.ps1
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Write-Host "🔨 Building Backup for PRA Zone Manager Workload..." -ForegroundColor Cyan

# Build Frontend
Write-Host "`n📦 Building Frontend..." -ForegroundColor Yellow
Push-Location Workload/Frontend
try {
    npm install
    if ($LASTEXITCODE -ne 0) {
        throw "Frontend npm install failed with exit code $LASTEXITCODE"
    }
    
    npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "Frontend build failed with exit code $LASTEXITCODE"
    }
}
finally {
    Pop-Location
}

# Build Backend
Write-Host "`n🔧 Building Backend..." -ForegroundColor Yellow
Push-Location Workload/Backend
try {
    npm install
    if ($LASTEXITCODE -ne 0) {
        throw "Backend npm install failed with exit code $LASTEXITCODE"
    }
    
    npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "Backend build failed with exit code $LASTEXITCODE"
    }
}
finally {
    Pop-Location
}

Write-Host "`n✅ Build completed successfully!" -ForegroundColor Green
