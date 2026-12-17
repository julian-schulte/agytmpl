# Windows Aufgabenplanung (täglich 02:00 Uhr) für AGY TEMPLATES (ryzone.de)
$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $PSScriptRoot
Set-Location $AppDir

$manifestFile = Join-Path $AppDir "public\catalog\manifest.json"
$beforeSha = if (Test-Path $manifestFile) { (Get-Content $manifestFile -Raw | ConvertFrom-Json).sourceCommitSha } else { "" }

node scripts/sync-from-github.mjs --if-changed

$afterSha = if (Test-Path $manifestFile) { (Get-Content $manifestFile -Raw | ConvertFrom-Json).sourceCommitSha } else { "" }

if (($beforeSha -ne $afterSha) -or (-not (Test-Path (Join-Path $AppDir "dist")))) {
  Write-Host "[cron] Update erkannt ($beforeSha -> $afterSha). Baue AGY TEMPLATES neu..." -ForegroundColor Green
  npm run build
} else {
  Write-Host "[cron] Keine neuen Commits im Fork ($afterSha). Kein Rebuild nötig."
}
