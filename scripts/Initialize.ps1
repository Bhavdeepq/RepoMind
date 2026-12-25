#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$path = Join-Path $root '.env'
if (Test-Path -LiteralPath $path) {
    Write-Host 'Keeping existing .env'
    return
}
function New-RepoMindPassword {
    [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
}
$key = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).Replace('/', '_').Replace('+', '-')
$template = Get-Content -Raw -LiteralPath (Join-Path $root '.env.example')
foreach ($name in 'POSTGRES_PASSWORD','APP_PASSWORD','GRAPH_PASSWORD') {
    $template = $template.Replace("$name=", "$name=$(New-RepoMindPassword)")
}
Set-Content -LiteralPath $path -Value $template.Replace('SESSION_KEY=', "SESSION_KEY=$key") -Encoding utf8NoBOM
Write-Host 'Generated .env with independent local credentials.'
