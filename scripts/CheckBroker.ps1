#Requires -Version 7.3
# Run Redis and a solo Celery test worker without installing a service.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path $PSScriptRoot
Set-Location $root
$release = 'Redis-8.12.2-Windows-x64-msys2'
$tools = Join-Path $root '.local'
New-Item -ItemType Directory -Force -Path $tools | Out-Null
$archive = "$tools\redis.zip"
if (-not (Test-Path $archive)) {
    Invoke-WebRequest "https://github.com/redis-windows/redis-windows/releases/download/8.12.2/$release.zip" -OutFile $archive
}
if ((Get-FileHash $archive).Hash -ne '885bbe7c561448d65b7330a74b173a215a9003ef6299eaf765d6e0f9f775c16a') {
    throw 'Unexpected Redis archive digest'
}
$probe = New-Item -ItemType Directory -Path "$tools\redis-$([guid]::NewGuid())"
Expand-Archive -LiteralPath $archive -DestinationPath $probe.FullName
$key = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$port = Get-Random -Minimum 30000 -Maximum 48000
@("bind 127.0.0.1","port $port","requirepass $key",'appendonly no','save ""','protected-mode yes') |
    Set-Content -Encoding ascii -LiteralPath "$probe\probe.conf"
$process = Start-Process -FilePath "$probe\$release\redis-server.exe" -ArgumentList 'probe.conf' -WindowStyle Hidden -WorkingDirectory $probe.FullName -PassThru -RedirectStandardOutput "$probe\broker.log" -RedirectStandardError "$probe\error.log"
try {
    $env:REDIS_BROKER_URL = "redis://:${key}@127.0.0.1:$port/0"
    $env:PYTHONPATH = "$root\apps\backend\src"
    Start-Sleep -Seconds 2
    if ($process.HasExited) { Get-Content "$probe\error.log"; throw 'Redis did not start' }
    $password = (Get-Content "$tools\app.pw").Trim()
    $env:DATABASE_URL = "postgresql+psycopg://repomind_app:${password}@127.0.0.1:55432/repomind_verify"
    & apps/backend/.venv/Scripts/python.exe apps/backend/check_broker.py
} finally {
    if (-not $process.HasExited) { Stop-Process -InputObject $process }
    Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:REDIS_BROKER_URL -ErrorAction SilentlyContinue
    Set-Content -LiteralPath "$probe\probe.conf" -Value '# probe complete'
}
