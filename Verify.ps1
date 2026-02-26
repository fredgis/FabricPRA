#!/usr/bin/env pwsh
#Requires -Version 7.0  # Requires PowerShell 7.0 or higher

<#
.SYNOPSIS
    Backup for PRA Zone Manager - Verification Script

.DESCRIPTION
    Verifies that the workload is correctly set up and ready to run.
    Checks Node.js, npm, project structure, dependencies, and build scripts.

.EXAMPLE
    pwsh ./Verify.ps1
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Write-Host "🔍 Backup for PRA Zone Manager - Installation Verification" -ForegroundColor Cyan
Write-Host "================================================" -ForegroundColor Cyan
Write-Host ""

$AllChecksPassed = $true

# Helper function for status output
function Write-Status {
    param(
        [string]$Message,
        [bool]$Success,
        [string]$Details = ""
    )
    
    $status = if ($Success) { "✓" } else { "✗" }
    $color = if ($Success) { "Green" } else { "Red" }
    
    Write-Host "  $status $Message" -ForegroundColor $color
    if ($Details) {
        Write-Host "    $Details" -ForegroundColor Yellow
    }
}

# Check Node.js
Write-Host "Checking Node.js version... " -NoNewline
try {
    $nodeVersion = node --version 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "✓ $nodeVersion" -ForegroundColor Green
    }
    else {
        Write-Host "✗ Node.js not found" -ForegroundColor Red
        $AllChecksPassed = $false
    }
}
catch {
    Write-Host "✗ Node.js not found" -ForegroundColor Red
    $AllChecksPassed = $false
}

# Check npm
Write-Host "Checking npm version... " -NoNewline
try {
    $npmVersion = npm --version 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "✓ $npmVersion" -ForegroundColor Green
    }
    else {
        Write-Host "✗ npm not found" -ForegroundColor Red
        $AllChecksPassed = $false
    }
}
catch {
    Write-Host "✗ npm not found" -ForegroundColor Red
    $AllChecksPassed = $false
}

# Check project structure
Write-Host "Checking project structure... " -NoNewline
$requiredDirs = @("Workload/Frontend", "Workload/Backend", "Workload/Manifest")
$structureValid = $true
foreach ($dir in $requiredDirs) {
    if (-not (Test-Path $dir)) {
        $structureValid = $false
        break
    }
}

if ($structureValid) {
    Write-Host "✓" -ForegroundColor Green
}
else {
    Write-Host "✗ Project structure incomplete" -ForegroundColor Red
    $AllChecksPassed = $false
}

# Check Frontend
Write-Host "`nFrontend Checks:" -ForegroundColor Cyan
Write-Host "----------------" -ForegroundColor Cyan

$frontendPackageJson = Test-Path "Workload/Frontend/package.json"
Write-Status "package.json exists" $frontendPackageJson
if (-not $frontendPackageJson) { $AllChecksPassed = $false }

$frontendNodeModules = Test-Path "Workload/Frontend/node_modules"
Write-Status "Dependencies installed" $frontendNodeModules $(if (-not $frontendNodeModules) { "Run: cd Workload/Frontend && npm install" })

$frontendTsConfig = Test-Path "Workload/Frontend/tsconfig.json"
Write-Status "TypeScript configured" $frontendTsConfig
if (-not $frontendTsConfig) { $AllChecksPassed = $false }

# Check Backend
Write-Host "`nBackend Checks:" -ForegroundColor Cyan
Write-Host "---------------" -ForegroundColor Cyan

$backendPackageJson = Test-Path "Workload/Backend/package.json"
Write-Status "package.json exists" $backendPackageJson
if (-not $backendPackageJson) { $AllChecksPassed = $false }

$backendNodeModules = Test-Path "Workload/Backend/node_modules"
Write-Status "Dependencies installed" $backendNodeModules $(if (-not $backendNodeModules) { "Run: cd Workload/Backend && npm install" })

$backendTsConfig = Test-Path "Workload/Backend/tsconfig.json"
Write-Status "TypeScript configured" $backendTsConfig
if (-not $backendTsConfig) { $AllChecksPassed = $false }

# Check Manifest
Write-Host "`nManifest Checks:" -ForegroundColor Cyan
Write-Host "----------------" -ForegroundColor Cyan

$manifestXml = Test-Path "Workload/Manifest/WorkloadManifest.xml"
Write-Status "WorkloadManifest.xml" $manifestXml
if (-not $manifestXml) { $AllChecksPassed = $false }

$productJson = Test-Path "Workload/Manifest/Product.json"
Write-Status "Product.json" $productJson
if (-not $productJson) { $AllChecksPassed = $false }

$praZoneConfig = Test-Path "Workload/Manifest/items/PRAZoneConfig/PRAZoneConfigItem.json"
Write-Status "PRAZoneConfig item" $praZoneConfig
if (-not $praZoneConfig) { $AllChecksPassed = $false }

# Check Build Scripts
Write-Host "`nBuild Scripts:" -ForegroundColor Cyan
Write-Host "--------------" -ForegroundColor Cyan

$buildScript = Test-Path "build/scripts/Build.ps1"
Write-Status "Build.ps1" $buildScript
if (-not $buildScript) { $AllChecksPassed = $false }

$packageScript = Test-Path "build/scripts/Package.ps1"
Write-Status "Package.ps1" $packageScript
if (-not $packageScript) { $AllChecksPassed = $false }

# Check Documentation
Write-Host "`nDocumentation:" -ForegroundColor Cyan
Write-Host "--------------" -ForegroundColor Cyan

$readme = Test-Path "README.md"
Write-Status "README.md" $readme
if (-not $readme) { $AllChecksPassed = $false }

$quickstart = Test-Path "docs/QUICKSTART.md"
Write-Status "QUICKSTART.md" $quickstart $(if (-not $quickstart) { "Optional" })

$deployment = Test-Path "docs/DEPLOYMENT.md"
Write-Status "DEPLOYMENT.md" $deployment $(if (-not $deployment) { "Optional" })

# Summary
Write-Host "`n================================================" -ForegroundColor Cyan
if ($AllChecksPassed) {
    Write-Host "✓ Verification Complete!" -ForegroundColor Green
    Write-Host ""
    Write-Host "Next Steps:" -ForegroundColor Cyan
    Write-Host "1. Install dependencies if not already done:" -ForegroundColor White
    Write-Host "   cd Workload/Frontend && npm install" -ForegroundColor Gray
    Write-Host "   cd ../Backend && npm install" -ForegroundColor Gray
    Write-Host ""
    Write-Host "2. Build the project:" -ForegroundColor White
    Write-Host "   pwsh ./build/scripts/Build.ps1" -ForegroundColor Gray
    Write-Host ""
    Write-Host "3. Run locally (see docs/QUICKSTART.md):" -ForegroundColor White
    Write-Host "   Terminal 1: cd Workload/Backend && npm run dev" -ForegroundColor Gray
    Write-Host "   Terminal 2: cd Workload/Frontend && npm run dev" -ForegroundColor Gray
    Write-Host ""
    Write-Host "4. Open http://localhost:3000 in your browser" -ForegroundColor White
    Write-Host ""
    Write-Host "For more information, see README.md" -ForegroundColor Cyan
    exit 0
}
else {
    Write-Host "✗ Verification Failed - Some checks did not pass" -ForegroundColor Red
    Write-Host "Please address the issues above and try again." -ForegroundColor Yellow
    exit 1
}
