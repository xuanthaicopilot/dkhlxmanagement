param([switch]$Bootstrap)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) { throw 'Install .NET 10 SDK from https://dotnet.microsoft.com/download/dotnet/10.0 first.' }
if (-not ((& dotnet --list-sdks) -match '^10\.')) { throw '.NET 10 SDK is required.' }
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://127.0.0.1:5085'
$env:DataDir = Join-Path $PSScriptRoot 'local-data'
$env:Bootstrap__Username = 'admin'
if (-not (Test-Path (Join-Path $env:DataDir 'dkhlx.db')) -or $Bootstrap) {
  $secure = Read-Host 'Create admin password (12+ chars, upper/lower/digit/symbol)' -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $env:Bootstrap__Password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
Write-Host 'Local only: http://127.0.0.1:5085 . Keep this window open. Ctrl+C to stop.'
try { & dotnet run --project "$PSScriptRoot/src/DKHLX.Web/DKHLX.Web.csproj" --no-launch-profile; if ($LASTEXITCODE -ne 0) { throw 'Build/start failed; review console output.' } } finally { Remove-Item Env:Bootstrap__Password -ErrorAction SilentlyContinue }
