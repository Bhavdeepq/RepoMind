#Requires -Version 7.3
# Windows x64 development only. Never point the verification command at a shared DB.
param([Parameter(Mandatory)][ValidateSet('Verify','Api','Web','Worker','Model','StopDatabase')][string]$Action, [switch]$SkipCompose)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path $PSScriptRoot
Set-Location $root
$tools = Join-Path $root '.local'
New-Item -ItemType Directory -Force -Path $tools | Out-Null
$runtime = "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies"
$env:PATH = "$tools\uv\bin;$env:PATH;$runtime\node\bin;$runtime\bin\fallback;$runtime\python"
$env:UV_CACHE_DIR = "$tools\uvcache"
$env:UV_SYSTEM_CERTS = "true"
$env:HF_HOME = "$tools\hf"
$env:HF_HUB_DISABLE_TELEMETRY = "1"
$env:HF_HUB_DISABLE_XET = "1"
$env:HF_HUB_DOWNLOAD_TIMEOUT = "120"
$env:NEXT_TELEMETRY_DISABLED = "1"
$pgBin = "$tools\pg\bin"
$data = "$tools\database"
if ($Action -eq 'StopDatabase') {
    if (Test-Path "$data\postmaster.pid") {
        & "$pgBin\pg_ctl.exe" -D $data -w stop
    }
    return
}
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    python -m pip install --target "$tools\uv" uv==0.14.0
}
$python = if (Test-Path "$runtime\python\python.exe") { "$runtime\python\python.exe" } else { '3.12' }
if ($Action -eq 'Model') {
    uv sync --locked --project services/inference --python $python
    & services/inference/.venv/Scripts/python.exe services/inference/smoke.py
    return
}
if ($Action -eq 'Web') {
    Set-Location apps/web
    $env:API_ORIGIN = 'http://127.0.0.1:8000'
    pnpm install --frozen-lockfile
    pnpm run dev --hostname 127.0.0.1 --port 3000
    return
}
& "$PSScriptRoot\Initialize.ps1"
if (-not (Test-Path "$pgBin\pg_ctl.exe")) {
    $url = 'https://repo.maven.apache.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-windows-amd64/17.12.0/embedded-postgres-binaries-windows-amd64-17.12.0.jar'
    Invoke-WebRequest $url -OutFile "$tools\pg.jar"
    if ((Get-FileHash "$tools\pg.jar").Hash -ne 'BEBADBE868ED53ADB1C12033A381E41005915205EA9FEDAA2349F5467FA7016B') {
        throw 'Unexpected PostgreSQL distribution checksum'
    }
    New-Item -ItemType Directory -Force "$tools\pg" | Out-Null
    tar -xf "$tools\pg.jar" -C $tools postgres-windows-x86_64.txz
    tar -xf "$tools\postgres-windows-x86_64.txz" -C "$tools\pg"
}
foreach ($name in 'admin','app') {
    if (-not (Test-Path "$tools\$name.pw")) {
        [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)) |
            Set-Content -Encoding ascii "$tools\$name.pw"
    }
}
if (-not (Test-Path "$data\PG_VERSION")) {
    & "$pgBin\initdb.exe" -D $data -U postgres -E UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$tools\admin.pw"
}
if (-not (Test-Path "$data\postmaster.pid")) {
    & "$pgBin\pg_ctl.exe" -D $data -l "$tools\pg.log" -o "-h 127.0.0.1 -p 55432" -w start
}
$admin = (Get-Content "$tools\admin.pw").Trim()
$password = (Get-Content "$tools\app.pw").Trim()
$database = if ($Action -eq 'Verify') { 'repomind_verify' } else { 'postgres' }
$env:MIGRATION_DATABASE_URL = "postgresql+psycopg://postgres:${admin}@127.0.0.1:55432/$database"
$env:DATABASE_URL = "postgresql+psycopg://repomind_app:${password}@127.0.0.1:55432/$database"
$env:PYTHONPATH = "$root\apps\backend\src"
Set-Location apps/backend
uv sync --locked --python $python
& .venv/Scripts/python.exe bootstrap.py
& .venv/Scripts/alembic.exe upgrade head
& .venv/Scripts/alembic.exe current
Remove-Item Env:MIGRATION_DATABASE_URL
if ($Action -eq 'Worker') {
    & .venv/Scripts/python.exe -m repomind.jobs.indexer
    return
}
if ($Action -eq 'Api') {
    $env:LOCAL_PUBLIC_INDEX = 'true'
    $env:INDEX_WORKER = 'true'
    $env:INDEX_VECTORS = '1'
    & .venv/Scripts/uvicorn.exe repomind.main:create_app --factory --env-file "$root\.env" --host 127.0.0.1 --port 8000 --no-access-log
    return
}
& .venv/Scripts/ruff.exe check . ../../evaluation ../../services/inference
& .venv/Scripts/python.exe -m pytest -q
& .venv/Scripts/python.exe ../../evaluation/verify.py
Remove-Item Env:DATABASE_URL
Set-Location ../web
$env:API_ORIGIN = 'http://127.0.0.1:8000'
pnpm install --frozen-lockfile
pnpm peers check
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
Set-Location $root
if ($SkipCompose) {
    Write-Host 'Compose validation deferred.'
} elseif (Test-Path "$tools\compose.exe") {
    & "$tools\compose.exe" --profile checks config --quiet
} elseif (Get-Command docker -ErrorAction SilentlyContinue) {
    docker compose --profile checks config --quiet
} else {
    Write-Warning 'Compose validation unavailable'
}
Write-Host 'Native checks passed. Run the Docker and live GitHub checks separately.'
