# Intune / GPO for a browser extension installed through an approved channel.
# This script only writes this extension's managed configuration, never credentials.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidateSet("Chrome","Edge")][string]$Browser,
    [Parameter(Mandatory)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
    [Parameter(Mandatory)][ValidatePattern('^https://[a-z0-9][a-z0-9-]*\.(services\.ai|openai)\.azure\.com/?$')][string]$Endpoint,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_.-]{1,128}$')][string]$Deployment,
    [ValidateSet('entra','token','key')][string]$Authentication = 'entra',
    [guid]$TenantId,
    [guid]$ClientId
)
$ErrorActionPreference = 'Stop'
$Vendor = if ($Browser -eq 'Edge') { 'Microsoft\Edge' } else { 'Google\Chrome' }
$Path = "HKLM:\SOFTWARE\Policies\$Vendor\3rdparty\extensions\$ExtensionId\policy"
$Settings = [ordered]@{
    Endpoint = $Endpoint
    Deployment = $Deployment
    Authentication = $Authentication.ToLowerInvariant()
}
if ($Authentication -eq 'entra') {
    if (!$TenantId -or !$ClientId -or $TenantId -eq [guid]::Empty -or $ClientId -eq [guid]::Empty) {
        throw 'Entra sign-in requires TenantId and ClientId.'
    }
    $Settings.TenantId = $TenantId.ToString()
    $Settings.ClientId = $ClientId.ToString()
}
if ($PSCmdlet.ShouldProcess($Path, 'Configure Copilot Prompt Optimizer')) {
    if (!$IsWindows -and $PSVersionTable.PSVersion.Major -ge 6) { throw 'Windows is required.' }
    if (![Environment]::Is64BitProcess -and [Environment]::Is64BitOperatingSystem) {
        throw 'Run this script in 64-bit PowerShell.'
    }
    if (!(Test-Path -LiteralPath $Path)) { New-Item -Path $Path -Force | Out-Null }
    foreach ($Field in $Settings.Keys) {
        New-ItemProperty -LiteralPath $Path -Name $Field -Value $Settings[$Field] -PropertyType String -Force | Out-Null
    }
    foreach ($Field in @('TenantId','ClientId')) {
        if (!$Settings.Contains($Field) -and (Get-Item -LiteralPath $Path).GetValueNames() -contains $Field) {
            Remove-ItemProperty -LiteralPath $Path -Name $Field
        }
    }
}
