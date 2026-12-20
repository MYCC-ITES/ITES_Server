$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    docker compose build test
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    docker compose --profile test run --rm test
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}
finally {
    Pop-Location
}
