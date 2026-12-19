#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][guid]$AppId,
    [Parameter(Mandatory)][string]$Hostname,
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\out')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$manifest = Join-Path $root 'Workload\Manifest'
$versions = Get-Content (Join-Path $root 'build\versions.json') -Raw | ConvertFrom-Json
$name = 'Org.PRAZoneManager'
$type = 'PRAZoneConfig'
if ($AppId -eq [guid]::Empty) { throw 'Enter the application (client) ID, not a placeholder.' }
if ($Hostname -notmatch '^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$' -or
    $Hostname -match '\.(azurestaticapps\.net|azurewebsites\.net|onmicrosoft\.com)$') {
    throw 'Expected a custom hostname one level below a verified Entra domain, without scheme or path.'
}
$workloadXml = Get-Content (Join-Path $manifest 'WorkloadManifest.xml') -Raw
[xml]$workload = $workloadXml
$w = $workload.WorkloadManifestConfiguration.Workload
if ($w.Version -ne $versions.fabric -or $workload.WorkloadManifestConfiguration.SchemaVersion -ne $versions.manifestSchema) { throw 'Workload version and build/versions.json disagree.' }
if (!$Version) { $Version = $versions.fabric }
if ([version]$Version -lt [version]$versions.fabric) { throw 'Fabric package downgrade refused.' }
$w.Version = $Version
$cloud = $w.RemoteServiceConfiguration.CloudServiceConfiguration
$cloud.AADFEApp.AppId = $AppId.ToString()
$cloud.Endpoints.ServiceEndpoint.Url = "https://$($Hostname.ToLowerInvariant())"
$tag = 'v' + ([version]$versions.product).ToString(2)
$json = (Get-Content (Join-Path $manifest 'Product.json') -Raw).Replace('{releaseTag}', $tag)
$product = $json | ConvertFrom-Json
$itemJson = Get-Content (Join-Path $manifest "items\$type\${type}Item.json") -Raw
$item = $itemJson | ConvertFrom-Json
$itemXml = Get-Content (Join-Path $manifest "items\$type\${type}Item.xml") -Raw
$be = ([xml]$itemXml).ItemManifestConfiguration.Item
if ($w.WorkloadName -cne $name -or $w.HostingType -cne 'FERemote' -or $be.Workload.WorkloadName -cne $name -or
    $be.TypeName -cne "$name.$type" -or $item.name -cne $type -or $item.editor.path -cne '/PRAZoneConfig-editor' -or
    $product.createExperience.cards[0].itemType -cne $type -or $product.version -ne $item.version -or
    $item.version -ne $versions.uxContract -or ([xml]$itemXml).ItemManifestConfiguration.SchemaVersion -ne $versions.manifestSchema -or
    $item.icon.name -ne $item.activeIcon.name -or $item.createItemDialogConfig.onCreationSuccess.action -ne 'item.onCreationSuccess' -or
    $item.createItemDialogConfig.onCreationFailure.action -ne 'item.onCreationFailure') {
    throw 'Workload, item, editor and creation card must agree.'
}
$entries = [ordered]@{
    'BE/WorkloadManifest.xml' = $workload.OuterXml
    "BE/${type}Item.xml" = $itemXml
    'FE/Product.json' = $json
    "FE/${type}Item.json" = $itemJson
    "$name.nuspec" = @"
<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">
  <metadata>
    <id>$name</id><version>$Version</version><authors>FredGis</authors>
    <description>FabricPRA: OneLake backup and recovery for Microsoft Fabric.</description>
    <license type="expression">MIT</license><requireLicenseAcceptance>false</requireLicenseAcceptance>
    <projectUrl>https://github.com/fredgis/FabricPRA</projectUrl>
  </metadata>
</package>
"@
    '[Content_Types].xml' = @'
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="xml" ContentType="application/xml" />
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="png" ContentType="image/png" />
  <Default Extension="nuspec" ContentType="application/octet" />
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
</Types>
'@
    '_rels/.rels' = @"
<?xml version="1.0" encoding="utf-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Type="http://schemas.microsoft.com/packaging/2010/07/manifest" Target="/$name.nuspec" Id="R1" />
</Relationships>
"@
}
foreach ($match in [regex]::Matches(($json + $itemJson), '"assets/([A-Za-z0-9_-]+\.png)"')) {
    $file = $match.Groups[1].Value
    $asset = Join-Path $manifest "assets\$file"
    if (!(Test-Path -LiteralPath $asset)) { $asset = Join-Path $root "docs\images\$file" }
    $bytes = [IO.File]::ReadAllBytes($asset)
    if ($bytes.Length -gt 1500000 -or $bytes.Length -lt 24 -or [BitConverter]::ToString($bytes, 0, 8) -ne '89-50-4E-47-0D-0A-1A-0A') {
        throw "Invalid or oversized PNG: $file"
    }
    $entries["FE/Assets/$file"] = $bytes
}
$out = [IO.Directory]::CreateDirectory($OutputDirectory).FullName
$target = Join-Path $out "$name.$Version.nupkg"
$stream = [IO.MemoryStream]::new()
try {
    $zip = [IO.Compression.ZipArchive]::new($stream, 'Create', $true)
    try {
        foreach ($key in $entries.Keys) {
            $entry = $zip.CreateEntry($key)
            $entry.LastWriteTime = [DateTimeOffset]::Parse('2000-01-01T00:00:00Z')
            $data = $entries[$key]
            if ($data -is [string]) { $data = [Text.Encoding]::UTF8.GetBytes($data) }
            $part = $entry.Open()
            try { $part.Write($data, 0, $data.Length) } finally { $part.Dispose() }
        }
    } finally { $zip.Dispose() }
    [IO.File]::WriteAllBytes($target, $stream.ToArray())
} finally { $stream.Dispose() }
$checksum = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
"$checksum  $([IO.Path]::GetFileName($target))" | Set-Content -LiteralPath "$target.sha256" -Encoding ascii
Write-Output $target
