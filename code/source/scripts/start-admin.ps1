param([switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dataRoot = Join-Path $projectRoot 'user-data'
$configPath = Join-Path $dataRoot 'admin-config.json'
if (-not (Test-Path -LiteralPath $configPath)) { throw 'Run npm run admin:setup first.' }
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$serviceOrigin = [Uri]$config.origin
if (-not $serviceOrigin.IsLoopback -or $serviceOrigin.Scheme -ne 'http') { throw 'This launcher is for localhost acceptance only.' }
$nodePath = if ($env:JX_NODE) { $env:JX_NODE } else { (Get-Command node -ErrorAction Stop).Source }
$healthUrl = $config.origin + '/api/support/config'
$ready = $false
try { $ready = (Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2).service -eq 'jx-tools-support-v1' } catch { $ready = $false }
if (-not $ready) {
  $serviceProcess = Start-Process -FilePath $nodePath -ArgumentList 'server/start.ts' -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $dataRoot 'server-output.log') -RedirectStandardError (Join-Path $dataRoot 'server-error.log')
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Milliseconds 300
    if ($serviceProcess.HasExited) { throw 'Service failed to start. See user-data/server-error.log.' }
    try { $ready = (Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2).service -eq 'jx-tools-support-v1' } catch { $ready = $false }
    if ($ready) { break }
  }
  if (-not $ready) { throw 'Service did not become ready. Check user-data logs.' }
  $serviceProcess.Id | Set-Content -LiteralPath (Join-Path $dataRoot 'service.pid')
}
if (-not $NoOpen) { Start-Process ($config.origin + '/#/admin') }
