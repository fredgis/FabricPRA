#Requires -Version 7.0
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$out = [IO.Directory]::CreateDirectory((Join-Path $root 'build\out')).FullName
$version = [version](Get-Content (Join-Path $root 'build\versions.json') -Raw | ConvertFrom-Json).product
$filename = "FabricPRA-v$($version.ToString(2)).zip"
$target = Join-Path $out $filename
$site = Join-Path $root 'Workload\Frontend\dist'
if (!(Test-Path (Join-Path $site 'index.html'))) { throw 'Build the frontend first.' }
$stream = [IO.File]::Open($target, 'Create', 'Write')
try {
    $zip = [IO.Compression.ZipArchive]::new($stream, 'Create')
    function Include-File([string]$Path, [string]$Entry) {
        $file = $zip.CreateEntry($Entry.Replace('\','/'))
        $file.LastWriteTime = [DateTimeOffset]::Parse('2000-01-01T00:00:00Z')
        $inputFile = [IO.File]::OpenRead($Path)
        try {
            $outputFile = $file.Open()
            try { $inputFile.CopyTo($outputFile) } finally { $outputFile.Dispose() }
        } finally { $inputFile.Dispose() }
    }
    foreach ($path in @('LICENSE','README.md','CONTRIBUTING.md','THIRD-PARTY-NOTICES.txt','docs\INSTALLATION.md','docs\QUICKSTART.md','docs\ARCHITECTURE.md','docs\WORKLOAD.md',
        'docs\diagrams\fabricpra.svg','docs\diagrams\fabricpra.html','docs\diagrams\fabricpra.architecture.json',
        'build\scripts\Package.ps1','build\scripts\Register.ps1','build\versions.json','Workload\Manifest\WorkloadManifest.xml',
        'Workload\Manifest\Product.json','Workload\Manifest\assets\pra.png','Workload\Manifest\assets\banner.png','Workload\Manifest\assets\get-started.png',
        'Workload\Manifest\items\PRAZoneConfig\PRAZoneConfigItem.json','Workload\Manifest\items\PRAZoneConfig\PRAZoneConfigItem.xml')) {
        Include-File (Join-Path $root $path) $path
    }
    foreach ($screen in 'insights','configuration','executions','backup-map','table-map','restore','schedules','notebooks') {
        $path = "Workload\Manifest\assets\gallery-$screen.png"
        Include-File (Join-Path $root $path) $path
    }
    foreach ($screen in 'banner','configuration','new-notebook','edit-notebook','deploying','executions','executions-dark','trends','schedules','notebooks','restore','details','journal-error','objectives','overlays','requests','about','opening','insights','insights-tables','backup-map','table-map') {
        Include-File (Join-Path $root "docs\images\$screen.png") "docs/images/$screen.png"
    }
    foreach ($screen in 'opening','configuration','executions','backup-map','schedules','insights','table-map','about') {
        Include-File (Join-Path $root "docs\images\readme\$screen.png") "docs/images/readme/$screen.png"
    }
    foreach ($file in (Get-ChildItem $site -Recurse -File | Sort-Object FullName)) {
        $relative = [IO.Path]::GetRelativePath($site, $file.FullName).Replace('\','/')
        if ($relative -notmatch '^(index\.html|pra\.png|licenses\.txt|staticwebapp\.config\.json|assets/[a-z0-9_.-]+\.(css|js|png|svg))$') {
            throw "Unexpected file in site: $relative"
        }
        Include-File $file.FullName "site/$relative"
    }
} finally {
    if ($zip) { $zip.Dispose() }
    $stream.Dispose()
}
$sum = (Get-FileHash $target -Algorithm SHA256).Hash.ToLowerInvariant()
"$sum  $filename" | Set-Content -LiteralPath "$target.sha256" -Encoding ascii
Write-Output $target
