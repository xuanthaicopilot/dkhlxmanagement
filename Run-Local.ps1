param([switch]$Bootstrap, [switch]$LiveSandbox)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) { throw 'Install .NET 10 SDK from https://dotnet.microsoft.com/download/dotnet/10.0 first.' }
if (-not ((& dotnet --list-sdks) -match '^10\.')) { throw '.NET 10 SDK is required.' }
$env:DOTNET_ENVIRONMENT = 'Development'
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://127.0.0.1:5085'
$env:DataDir = Join-Path $PSScriptRoot 'local-data'
$env:Bootstrap__Username = 'admin'
if ($LiveSandbox) {
  $env:ASPNETCORE_URLS = 'http://127.0.0.1:5089'
  $env:DataDir = Join-Path $PSScriptRoot 'local-data/live-qa'
  $env:Live__Mode = 'Sandbox'
  $env:Live__OwnerUsername = 'admin'
  $env:Intake__Token = ''
  $env:GoogleCalendar__ClientId = ''
  $env:GoogleCalendar__ClientSecret = ''
  $env:GoogleCalendar__RefreshToken = ''
  $env:GoogleCalendar__CalendarId = ''
  $env:GoogleCalendar__InstanceId = ''
}
$project = Join-Path $PSScriptRoot 'src/DKHLX.Web/DKHLX.Web.csproj'
# Matches StartupExitCode in BootstrapPasswordRequiredException.
$bootstrapRequiredExitCode = 23

function Read-BootstrapPassword {
  $secure = Read-Host 'Create admin password (12+ chars, upper/lower/digit/symbol)' -AsSecureString
  $ptr = [IntPtr]::Zero
  try {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $env:Bootstrap__Password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  } finally {
    if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    $secure.Dispose()
  }
}

try {
  $prompted = $Bootstrap -or -not (Test-Path -LiteralPath (Join-Path $env:DataDir 'dkhlx.db'))
  if ($prompted) { Read-BootstrapPassword }
  Write-Host ('Local only: ' + $env:ASPNETCORE_URLS + ' . Keep this window open. Ctrl+C to stop.')
  & dotnet run --project $project --no-launch-profile
  if ($LASTEXITCODE -eq $bootstrapRequiredExitCode -and -not $prompted) {
    Read-BootstrapPassword
    & dotnet run --project $project --no-launch-profile --no-build
  }
  if ($LASTEXITCODE -ne 0) { throw 'Build/start failed; review console output.' }
} finally {
  Remove-Item Env:Bootstrap__Password -ErrorAction SilentlyContinue
}
