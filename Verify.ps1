#Requires -Version 7.0
[CmdletBinding()]
param([switch]$SkipInstall, [switch]$Browser,[switch]$KeepReferencePackage)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$versions = Get-Content (Join-Path $PSScriptRoot 'build\versions.json') -Raw | ConvertFrom-Json
foreach ($area in 'Frontend','Backend') {
    foreach ($manifest in 'package.json','package-lock.json') {
        if ((Get-Content (Join-Path $PSScriptRoot "Workload\$area\$manifest") -Raw | ConvertFrom-Json -AsHashtable).version -ne $versions.product) {
            throw "$area/$manifest does not match build/versions.json."
        }
    }
}
if ($env:GITHUB_REF -like 'refs/tags/v*' -and $env:GITHUB_REF -ne "refs/tags/v$(([version]$versions.product).ToString(2))") { throw 'Tag and product version disagree.' }
& (Join-Path $PSScriptRoot 'build\scripts\Build.ps1') -SkipInstall:$SkipInstall -Browser:$Browser
$testId = [guid]'00000000-0000-4000-8000-000000000001'
$file = & (Join-Path $PSScriptRoot 'build\scripts\Package.ps1') -AppId $testId -Hostname 'pra.example.test' -OutputDirectory (Join-Path $PSScriptRoot 'build\check')
$zip = [IO.Compression.ZipFile]::OpenRead($file)
try {
    foreach ($key in 'BE/PRAZoneConfigItem.xml','FE/Product.json','FE/PRAZoneConfigItem.json','FE/Assets/pra.png','[Content_Types].xml','_rels/.rels','Org.PRAZoneManager.nuspec') {
        if (!$zip.GetEntry($key)) { throw "Missing $key" }
    }
    if ($zip.Entries.FullName -match '\.(js|map|env)$') { throw 'The package must contain manifests and assets only.' }
    function Assert-CatalogImage([string]$Source, [switch]$Header) {
        $key = $Source -creplace '^assets/', 'FE/Assets/'
        $entry = $zip.GetEntry($key)
        if (!$entry) { throw "Missing $key" }
        $reader = [IO.BinaryReader]::new($entry.Open())
        try {
            # PNG stores the width and height in big-endian order at byte offset 16.
            $null = $reader.ReadBytes(16)
            $width = [Net.IPAddress]::NetworkToHostOrder($reader.ReadInt32())
            $height = [Net.IPAddress]::NetworkToHostOrder($reader.ReadInt32())
        } finally { $reader.Dispose() }
        if ($Header) {
            if ($width -ne 1920 -or $height -ne 240) { throw "Expected $key to be 1920x240, got ${width}x$height." }
        } elseif ($height -le 0 -or $width * 9 -ne $height * 16) { throw "Expected $key to be 16:9, got ${width}x$height." }
    }
    $reader = [IO.StreamReader]::new($zip.GetEntry('FE/Product.json').Open())
    try { $product = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    Assert-CatalogImage $product.productDetail.image.source -Header
    foreach ($card in $product.homePage.learningMaterials) { Assert-CatalogImage $card.image }
    foreach ($slide in $product.productDetail.slideMedia) {
        if ($slide.mediaType -eq 0) { Assert-CatalogImage $slide.source }
    }
    $reader = [IO.StreamReader]::new($zip.GetEntry('BE/WorkloadManifest.xml').Open())
    try { [xml]$manifest = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $cloud = $manifest.WorkloadManifestConfiguration.Workload.RemoteServiceConfiguration.CloudServiceConfiguration
    if ($cloud.AADFEApp.AppId -ne $testId -or $cloud.Endpoints.ServiceEndpoint.Url -ne 'https://pra.example.test') { throw 'Deployment inputs were not applied.' }
    if ($manifest.WorkloadManifestConfiguration.Workload.Version -ne $versions.fabric) { throw 'Unexpected package version.' }
    if ((Get-FileHash -LiteralPath $file).Hash -ne (Get-Content -LiteralPath "$file.sha256" -Raw).Split(' ')[0]) { throw 'Package digest mismatch.' }
} finally {
    $zip.Dispose()
    if (!$KeepReferencePackage) { Remove-Item -LiteralPath $file,"$file.sha256" }
}
& (Join-Path $PSScriptRoot 'build\scripts\Bundle.ps1')
