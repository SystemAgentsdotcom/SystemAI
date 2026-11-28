# Builds a clean ZIP of the project to share with colleagues.
# Only files committed to Git are included: no videos, uploads, AI models, node_modules or settings.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')

$dirty = git status --porcelain
if ($dirty) { Write-Host 'Note: uncommitted changes are NOT included in the ZIP:' -ForegroundColor Yellow; $dirty | Write-Host }

$stamp = Get-Date -Format 'yyyy-MM-dd'
$out = Join-Path $root "ai-video-generator-$stamp.zip"
git archive --format=zip --prefix=ai-video-generator/ -o $out HEAD
$size = [math]::Round((Get-Item $out).Length / 1KB)
Write-Host "Created $out ($size KB)" -ForegroundColor Green
