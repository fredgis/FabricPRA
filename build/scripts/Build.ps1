#Requires -Version 7.0
[CmdletBinding()]
param([switch]$SkipInstall, [switch]$Browser)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

function Invoke-Npm {
    $arguments = [string[]]$args
    & npm @arguments
    if ($LASTEXITCODE) { throw "npm $arguments failed ($LASTEXITCODE)" }
}

Push-Location (Join-Path $root 'Workload\Frontend')
try {
    if (!$SkipInstall) { Invoke-Npm ci --prefer-online --no-audit --no-fund }
    Invoke-Npm run lint
    Invoke-Npm test
    Invoke-Npm run build
    if ($Browser) { Invoke-Npm run test:ui }
} finally { Pop-Location }
