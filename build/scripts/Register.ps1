#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][guid]$TenantId,
    [Parameter(Mandatory)][string]$Hostname
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($Hostname -notmatch '^[a-z0-9-]+\.([a-z0-9.-]+\.[a-z]{2,})$' -or $Hostname -match '\.onmicrosoft\.') {
    throw 'Use one DNS label under your verified Entra domain, e.g. pra.example.org.'
}
$domain = $Matches[1]
$name = 'Org.PRAZoneManager'
$appName = "FabricPRA ($name)"
$uri = "https://$domain/fe/be/$name/1"
if ((az account show --query tenantId -o tsv --only-show-errors) -ne $TenantId.ToString()) { throw 'Select the expected tenant first.' }
if ((az rest --method get --url "https://graph.microsoft.com/v1.0/domains/$domain" --query isVerified -o tsv --only-show-errors) -ne 'true') { throw 'Unverified domain.' }

function Send-Graph([string]$Method, [string]$Path, [hashtable]$Body) {
    $file = New-TemporaryFile
    try {
        $Body | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $file -Encoding utf8NoBOM
        $response = az rest --method $Method --url "https://graph.microsoft.com/v1.0/$Path" --headers 'Content-Type=application/json' --body "@$file" -o json --only-show-errors
        if ($LASTEXITCODE -ne 0) { throw "Graph failed: $Method $Path" }
        if ($response) { $response | ConvertFrom-Json }
    } finally { Remove-Item -LiteralPath $file }
}

function Get-Api([string]$Resource, [string[]]$Scopes) {
    $available = az ad sp show --id $Resource --query 'oauth2PermissionScopes[].{id:id,value:value}' --only-show-errors -o json | ConvertFrom-Json
    if ($LASTEXITCODE) { throw "Resource $Resource not available in this tenant." }
    $access = foreach ($s in $Scopes) {
        $scope = @($available | Where-Object value -eq $s)
        if ($scope.Count -ne 1) { throw "Cannot resolve $s." }
        @{ id = $scope[0].id; type = 'Scope' }
    }
    @{ resourceAppId = $Resource; resourceAccess = @($access) }
}

$existing = @(az ad app list --display-name $appName --query '[].{id:id,appId:appId,identifierUris:identifierUris,spa:spa,api:api,requiredResourceAccess:requiredResourceAccess}' --only-show-errors -o json | ConvertFrom-Json | ForEach-Object { $_ })
if ($LASTEXITCODE -or $existing.Count -gt 1) { throw 'Cannot identify a unique registration.' }
$redirects = @("https://$Hostname/close", "https://app.fabric.microsoft.com/workloadSignIn/$TenantId/$name", "https://app.powerbi.com/workloadSignIn/$TenantId/$name")
$powerBi = '00000009-0000-0000-c000-000000000000'
if ($existing.Count) {
    $app = $existing[0]
    if ($uri -notin $app.identifierUris -or $redirects[0] -notin $app.spa.redirectUris) { throw 'An unrelated application has the same display name. No changes made.' }
    $scope = @($app.api.oauth2PermissionScopes | Where-Object value -eq 'FabricWorkloadControl')
    if ($scope.Count -ne 1) { throw 'Review the existing workload scope before continuing.' }
    $scopeId = $scope[0].id
    $readShortcuts = Get-Api $powerBi @('OneLake.Read.All')
    $resource = @($app.requiredResourceAccess | Where-Object resourceAppId -eq $powerBi)
    if ($resource.Count -ne 1) { throw 'Review the existing Fabric permissions before upgrading.' }
    if ($readShortcuts.resourceAccess[0].id -notin $resource[0].resourceAccess.id) {
        $resource[0].resourceAccess += $readShortcuts.resourceAccess[0]
        Send-Graph PATCH "applications/$($app.id)" @{requiredResourceAccess=$app.requiredResourceAccess} | Out-Null
    }
} else {
    $scopeId = [guid]::NewGuid().ToString()
    $app = Send-Graph POST applications @{
        displayName = $appName
        signInAudience = 'AzureADMultipleOrgs'
        spa = @{ redirectUris = $redirects }
        identifierUris = @($uri)
        requiredResourceAccess = @(
            Get-Api $powerBi @('Fabric.Extend','Workspace.Read.All','Item.ReadWrite.All','Item.Execute.All','OneLake.Read.All')
            Get-Api 'e406a681-f3d4-42a8-90b6-c2b029497af1' @('user_impersonation')
        )
        api = @{ requestedAccessTokenVersion = 2; oauth2PermissionScopes = @(@{
            id = $scopeId; value = 'FabricWorkloadControl'; type = 'User'; isEnabled = $true
            adminConsentDisplayName = 'Open FabricPRA items'
            adminConsentDescription = 'Allow Microsoft Fabric to open FabricPRA for the signed-in user.'
            userConsentDisplayName = 'Open FabricPRA items'
            userConsentDescription = 'Allow Microsoft Fabric to open FabricPRA on your behalf.'
        }) }
    }
}
$clients = @('871c010f-5e61-4fb1-83ac-98610a7e9110','d2450708-699c-41e3-8077-b0c8341509aa',$powerBi)
$grants = @($app.api.preAuthorizedApplications | Where-Object { $_ })
foreach ($client in $clients) {
    if (!($grants | Where-Object appId -eq $client)) { $grants += @{ appId=$client; delegatedPermissionIds=@($scopeId) } }
}
Send-Graph PATCH "applications/$($app.id)" @{api=@{preAuthorizedApplications=$grants}} | Out-Null
$sp = az ad sp list --filter "appId eq '$($app.appId)'" --query '[0].id' -o tsv --only-show-errors
if ($LASTEXITCODE) { throw 'Cannot read the application principal.' }
if (!$sp) { az ad sp create --id $app.appId -o none --only-show-errors; if ($LASTEXITCODE) { throw 'Cannot create the application principal.' } }
Write-Host 'Registration ready. Review consent separately; this script grants no tenant-wide consent.'
$app.appId
