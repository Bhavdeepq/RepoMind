#Requires -Version 7.3
# Run the production web bundle on loopback against the native API.
param([switch]$Smoke)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$env:PATH += ";$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"
$web = Join-Path $root 'apps\web'
$bundle = Join-Path $web '.next\standalone'
if (!(Test-Path "$bundle\server.js")) { throw 'Run Local.ps1 Verify -SkipCompose first' }
$env:HOSTNAME = '127.0.0.1'
$env:PORT = if ($Smoke) { '3198' } else { '3000' }
$env:NEXT_TELEMETRY_DISABLED = '1'
Copy-Item "$web\.next\static" "$bundle\.next" -Recurse -Force
Copy-Item "$web\public" "$bundle" -Recurse -Force
if (!$Smoke) {
    & node "$bundle\server.js"
    exit $LASTEXITCODE
}
$process = Start-Process -FilePath (Get-Command node).Source -WorkingDirectory $bundle -ArgumentList 'server.js' -PassThru -WindowStyle Hidden
try {
    $url="http://127.0.0.1:$env:PORT"
    for ($attempt=0;$attempt -lt 25;$attempt++) {
        if ($process.HasExited) {throw 'Preview did not start'}
        try {
            $health=Invoke-RestMethod "$url/api/v1/health/live" -TimeoutSec 2
            if ($health.status -eq 'ok') { break }
        } catch { Start-Sleep -Milliseconds 400 }
    }
    if ($health.status -ne 'ok') {throw 'Production proxy unavailable'}
    foreach ($path in '/','/explore','/workspace','/editor/source.js','/editor/worker.js') {
        $reply=Invoke-WebRequest "$url$path" -TimeoutSec 10
        if ($reply.StatusCode -ne 200 -or !$reply.RawContentLength) {throw "Invalid preview path $path"}
        Write-Host "$path OK"
    }
} finally {
    if (!$process.HasExited) { Stop-Process -InputObject $process }
}
