#Requires -Version 7.0
[CmdletBinding()]
param([switch]$SkipInstall, [switch]$Browser)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'build\scripts\Build.ps1') -SkipInstall:$SkipInstall -Browser:$Browser
$testId = [guid]::NewGuid()
$file = & (Join-Path $PSScriptRoot 'build\scripts\Package.ps1') -AppId $testId -Hostname 'pra.example.test' -OutputDirectory (Join-Path $PSScriptRoot 'build\check')
$zip = [IO.Compression.ZipFile]::OpenRead($file)
try {
    foreach ($key in 'BE/PRAZoneConfigItem.xml','FE/Product.json','FE/PRAZoneConfigItem.json','FE/Assets/pra.png','[Content_Types].xml','_rels/.rels','Org.PRAZoneManager.nuspec') {
        if (!$zip.GetEntry($key)) { throw "Missing $key" }
    }
    if ($zip.Entries.FullName -match '\.(js|map|env)$') { throw 'The package must contain manifests and assets only.' }
    $reader = [IO.StreamReader]::new($zip.GetEntry('BE/WorkloadManifest.xml').Open())
    try { [xml]$manifest = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $cloud = $manifest.WorkloadManifestConfiguration.Workload.RemoteServiceConfiguration.CloudServiceConfiguration
    if ($cloud.AADFEApp.AppId -ne $testId -or $cloud.Endpoints.ServiceEndpoint.Url -ne 'https://pra.example.test') { throw 'Deployment inputs were not applied.' }
} finally { $zip.Dispose(); Remove-Item -LiteralPath $file }
& (Join-Path $PSScriptRoot 'build\scripts\Bundle.ps1')
