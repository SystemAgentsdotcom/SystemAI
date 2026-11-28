# AI Video Generator - first-time setup for Windows 10/11.
# Run it with "Windows - 1 Setup (first time only).bat". Safe to run again: finished steps are skipped/refreshed.
param(
    [switch]$NoVision,    # skip the optional 3.3 GB vision model (reference styles)
    [switch]$Unattended   # no questions: vision model yes (unless -NoVision), Cloudflare Tunnel no
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Step($text) { Say ''; Say "== $text" Cyan }
function RefreshPath { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Fail($text) { Say ''; Say "SETUP STOPPED: $text" Red; Say 'Fix the problem above, then run the setup again.' Yellow; exit 1 }

function Test-Tool($name, $check) {
    RefreshPath
    try { $out = & $check 2>$null; return [bool]$out } catch { return $false }
}

function Install-Tool($label, $wingetId, $check) {
    if (Test-Tool $label $check) { Say "  [ok] $label is installed" Green; return }
    Say "  Installing $label (a Windows permission prompt may appear)..." Yellow
    winget install --id $wingetId -e --source winget --accept-package-agreements --accept-source-agreements --silent --disable-interactivity | Out-Host
    if (-not (Test-Tool $label $check)) { Fail "$label could not be installed automatically. Install it manually (see the guide), then run setup again." }
    Say "  [ok] $label installed" Green
}

Say ''
Say '  AI Video Generator - setup' Cyan
Say '  This installs the free tools the app needs. It takes 15-40 minutes depending on your internet.' Gray

Step 'Checking Windows'
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Fail "winget (App Installer) is missing. Install 'App Installer' from the Microsoft Store, then run setup again."
}
$freeGb = [math]::Round((Get-PSDrive ($root.Substring(0, 1))).Free / 1GB, 1)
Say "  Free disk space: $freeGb GB (about 12 GB is needed)"
if ($freeGb -lt 10) { Fail 'Not enough free disk space.' }

Step '1/6 Tools (Node.js, Python, FFmpeg, Ollama)'
Install-Tool 'Node.js' 'OpenJS.NodeJS.LTS' { (Get-Command node -ErrorAction SilentlyContinue) -and (node --version) }
# The Microsoft Store "python" shortcut is not a real Python: check that it actually runs.
Install-Tool 'Python 3.12' 'Python.Python.3.12' { (python --version) -match 'Python 3\.(1[0-9])' }
Install-Tool 'FFmpeg' 'Gyan.FFmpeg' { (Get-Command ffmpeg -ErrorAction SilentlyContinue) -and (Get-Command ffprobe -ErrorAction SilentlyContinue) }
Install-Tool 'Ollama (local AI)' 'Ollama.Ollama' { Get-Command ollama -ErrorAction SilentlyContinue }
RefreshPath

Step '2/6 Python packages (backend)'
if (-not (Test-Path 'backend\.venv\Scripts\python.exe')) { python -m venv backend\.venv }
$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
# Always "python -m pip": Windows Smart App Control blocks pip.exe on some PCs.
& $py -m pip install --upgrade pip --quiet
& $py -m pip install -r backend\requirements.txt --quiet
if ($LASTEXITCODE -ne 0) { Fail 'Installing the Python packages failed.' }
Say '  [ok] Python packages' Green

Step '3/6 Video renderer (Remotion) and website'
Push-Location renderer; npm.cmd ci --no-audit --no-fund; $r = $LASTEXITCODE; Pop-Location
if ($r -ne 0) { Fail 'Installing the renderer packages failed.' }
Push-Location renderer; node -e "import('@remotion/renderer').then(m => m.ensureBrowser()).then(() => console.log('  [ok] headless browser ready'))"; Pop-Location
Push-Location frontend; npm.cmd ci --no-audit --no-fund; $r = $LASTEXITCODE
if ($r -eq 0) { npm.cmd run build; $r = $LASTEXITCODE }
Pop-Location
if ($r -ne 0) { Fail 'Building the website failed.' }
Say '  [ok] Renderer and website' Green

Step '4/6 Speech-to-text model (Whisper, about 500 MB)'
New-Item -ItemType Directory -Force 'storage\models' | Out-Null
& $py -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root=r'$root\storage\models'); print('  [ok] Whisper model ready')"
if ($LASTEXITCODE -ne 0) { Fail 'Downloading the Whisper model failed.' }

Step '5/6 Local AI models (Ollama)'
try { Invoke-RestMethod 'http://127.0.0.1:11434/api/version' -TimeoutSec 2 | Out-Null } catch {
    Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden
    Start-Sleep -Seconds 5
}
Say '  Scene planner model qwen3:4b (2.5 GB)...'
ollama pull qwen3:4b
if ($LASTEXITCODE -ne 0) { Fail 'Downloading the scene planner model failed.' }
if (-not $NoVision) {
    $answer = if ($Unattended) { 'y' } else { Read-Host '  Also install the vision model for "Style from a reference video"? 3.3 GB (Y/n)' }
    if ($answer -notmatch '^[nN]') {
        ollama pull qwen3-vl:4b
        if ($LASTEXITCODE -ne 0) { Say '  [!] Vision model download failed; reference styles will use colours and pacing only.' Yellow }
    }
}
Say '  [ok] AI models' Green

Step '6/6 Settings'
if (-not (Test-Path 'backend\.env')) {
    Copy-Item 'backend\.env.example' 'backend\.env'
    Say '  Created backend\.env (no password by default).'
}
$cloud = if ($Unattended) { 'n' } else { Read-Host '  Install Cloudflare Tunnel so you can share an online link later? (y/N)' }
if ($cloud -match '^[yY]') { Install-Tool 'Cloudflare Tunnel' 'Cloudflare.cloudflared' { Get-Command cloudflared -ErrorAction SilentlyContinue } }

Say ''
Say '  ============================================================' Green
Say '   SETUP COMPLETE' Green
Say '   Next: double-click "Windows - 2 Start Website.bat"' Green
Say '  ============================================================' Green
