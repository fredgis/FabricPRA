#!/usr/bin/env pwsh
#Requires -Version 7.0  # Requires PowerShell 7.0 or higher

<#
.SYNOPSIS
    Creates the Fabric Workload Package for Backup for PRA Zone Manager.

.DESCRIPTION
    Builds the workload, copies all necessary files to the package directory,
    and optionally creates a NuGet package.

.EXAMPLE
    pwsh ./build/scripts/Package.ps1
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Write-Host "📦 Creating Fabric Workload Package..." -ForegroundColor Cyan

# Ensure build is complete
Write-Host "`n🔨 Running build..." -ForegroundColor Yellow
& "$PSScriptRoot/Build.ps1"
if ($LASTEXITCODE -ne 0) {
    throw "Build failed with exit code $LASTEXITCODE"
}

# Create package directory
$PackageDir = "build/package"
Write-Host "`n📂 Creating package directory..." -ForegroundColor Yellow
if (Test-Path $PackageDir) {
    Remove-Item -Recurse -Force $PackageDir
}
New-Item -ItemType Directory -Path $PackageDir | Out-Null

# Copy manifest files
Write-Host "📋 Copying manifest files..." -ForegroundColor Yellow
Copy-Item -Recurse "Workload/Manifest/*" $PackageDir

# Copy built frontend
Write-Host "🎨 Copying frontend assets..." -ForegroundColor Yellow
$FrontendDir = "$PackageDir/Frontend"
New-Item -ItemType Directory -Path $FrontendDir -Force | Out-Null
Copy-Item -Recurse "Workload/Frontend/dist/*" $FrontendDir

# Copy built backend
Write-Host "⚙️ Copying backend assets..." -ForegroundColor Yellow
$BackendDir = "$PackageDir/Backend"
New-Item -ItemType Directory -Path $BackendDir -Force | Out-Null
Copy-Item -Recurse "Workload/Backend/dist/*" $BackendDir
Copy-Item "Workload/Backend/package.json" $BackendDir

# Create NuGet package structure
Write-Host "`n📦 Creating NuGet package..." -ForegroundColor Yellow
$NuGetDir = "build/nuget"
if (Test-Path $NuGetDir) {
    Remove-Item -Recurse -Force $NuGetDir
}
New-Item -ItemType Directory -Path "$NuGetDir/content" -Force | Out-Null

# Copy everything to NuGet content
Copy-Item -Recurse "$PackageDir/*" "$NuGetDir/content/"

# Create nuspec file
$NuspecContent = @"
<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">
  <metadata>
    <id>FredGis.PRAZoneManager</id>
    <version>1.0.0</version>
    <authors>FredGis</authors>
    <description>Backup for PRA Zone Manager for Microsoft Fabric - Zone-based disaster recovery for OneLake</description>
    <requireLicenseAcceptance>false</requireLicenseAcceptance>
  </metadata>
</package>
"@

Set-Content -Path "$NuGetDir/FredGis.PRAZoneManager.nuspec" -Value $NuspecContent

# Package with NuGet (if available)
if (Get-Command nuget -ErrorAction SilentlyContinue) {
    Push-Location $NuGetDir
    try {
        nuget pack FredGis.PRAZoneManager.nuspec
        if ($LASTEXITCODE -eq 0) {
            Move-Item *.nupkg ../
            Write-Host "✅ NuGet package created: build/FredGis.PRAZoneManager.1.0.0.nupkg" -ForegroundColor Green
        }
        else {
            Write-Warning "NuGet pack failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        Pop-Location
    }
}
else {
    Write-Warning "⚠️ NuGet CLI not found. Manual packaging required."
    Write-Host "📦 Package contents available in: build/package/" -ForegroundColor Yellow
}

Write-Host "`n✅ Package creation completed!" -ForegroundColor Green
Write-Host "📍 Package location: build/package/" -ForegroundColor Cyan
