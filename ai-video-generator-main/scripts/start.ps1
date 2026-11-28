# Starts AI Video Generator on this computer.
#   (default)  website at http://localhost:8000, only on this computer
#   -Online    also creates a free public link (Cloudflare quick tunnel) to share with others
#   -Test      print the address and exit, leaving everything running (for automated checks)
param([switch]$Online, [switch]$Test)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$python = Join-Path $root 'backend\.venv\Scripts\python.exe'
$logs = Join-Path $root 'storage\logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$port = 8000

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }

Say ''
Say '  AI Video Generator - starting...' Cyan
Say ''

if (-not (Test-Path $python)) { Say '  Setup has not been run yet. Double-click "Windows - 1 Setup (first time only).bat" first.' Red; exit 1 }
if (-not (Test-Path (Join-Path $root 'frontend\out\index.html'))) {
    Say '  Building the website (first time only, 1-2 minutes)...'
    Push-Location (Join-Path $root 'frontend'); npm.cmd run build | Out-Null; Pop-Location
}

# Stop anything left over from a previous run.
Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'uvicorn app\.main:app' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 500
if ($Online) { Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue }

# 0. Local AI (Ollama) that plans the scenes. Without it, a simpler rule-based planner is used.
$ollamaUp = $false
try { Invoke-RestMethod 'http://127.0.0.1:11434/api/version' -TimeoutSec 2 | Out-Null; $ollamaUp = $true } catch {}
if (-not $ollamaUp -and (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden
    for ($i = 0; $i -lt 20 -and -not $ollamaUp; $i++) {
        Start-Sleep -Seconds 1
        try { Invoke-RestMethod 'http://127.0.0.1:11434/api/version' -TimeoutSec 2 | Out-Null; $ollamaUp = $true } catch {}
    }
}
if ($ollamaUp) { Say '  [ok] Local AI (Ollama) is running' Green } else { Say '  [!] Local AI is not running: scenes will be planned with simple rules' Yellow }

# Runs a program hidden with its output going straight into log files. (Start-Process -Redirect* pipes
# the output through this script; once this window closed, the program would freeze on its next log line.)
function Start-Logged($exe, $arguments, $workdir, $outLog, $errLog) {
    $cmdline = "`"`"$exe`" $arguments 1>`"$outLog`" 2>`"$errLog`"`""
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/s', '/c', $cmdline -WorkingDirectory $workdir -WindowStyle Hidden | Out-Null
}

function Stop-Server {
    Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'uvicorn app\.main:app' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

# 1. Server (API + website + video rendering).
Start-Logged $python "-m uvicorn app.main:app --port $port" (Join-Path $root 'backend') (Join-Path $logs 'server.out.log') (Join-Path $logs 'server.log')
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try { Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 2 | Out-Null; $ok = $true; break } catch {}
}
if (-not $ok) { Say '  The server did not start. See storage\logs\server.log' Red; exit 1 }
Say '  [ok] Server is running' Green
$url = "http://localhost:$port"

# 2. Optional free public link.
if ($Online) {
    $cf = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $cf) {
        Say '  Cloudflare Tunnel is not installed. Run setup again and answer "y" to the Cloudflare question.' Red
        Stop-Server; exit 1
    }
    $tunnelLog = Join-Path $logs 'tunnel.log'
    Remove-Item $tunnelLog -ErrorAction SilentlyContinue
    Start-Logged $cf.Source "tunnel --no-autoupdate --url http://localhost:$port" $root (Join-Path $logs 'tunnel.out.log') $tunnelLog
    $public = $null
    for ($i = 0; $i -lt 90 -and -not $public; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Path $tunnelLog) {
            $m = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($m) { $public = $m.Matches[0].Value }
        }
    }
    if (-not $public) { Say '  The online link could not be created. Check the internet connection and try again.' Red; Stop-Server; exit 1 }
    # Wait until the new link exists in DNS. Ask Cloudflare's resolver directly: asking Windows too
    # early makes it cache "not found" and the link would not open on this computer for a while.
    $hostName = ([Uri]$public).Host
    for ($i = 0; $i -lt 30; $i++) {
        try { Resolve-DnsName $hostName -Server 1.1.1.1 -Type A -DnsOnly -ErrorAction Stop | Out-Null; break } catch { Start-Sleep -Seconds 2 }
    }
    Start-Sleep -Seconds 3
    $url = $public
    Set-Content -Path (Join-Path $root 'LINK-WEBSITE.txt') -Value $url -Encoding utf8
}

$pw = (Get-Content (Join-Path $root 'backend\.env') -ErrorAction SilentlyContinue | Where-Object { $_ -match '^APP_PASSWORD=' }) -replace '^APP_PASSWORD=', ''
try { Set-Clipboard -Value $url } catch {}

Say ''
Say '  ============================================================' Cyan
Say "   WEBSITE:   $url" Yellow
if ($pw) { Say "   Password:  $pw" Yellow } else { Say '   Password:  (none)' Yellow }
Say '  ============================================================' Cyan
if ($Online) {
    Say '   Share this link with others. It changes every time you restart.'
    Say '   Tip: set a password in backend\.env before sharing a link publicly.'
} else {
    Say '   Only this computer can open it. Use "Windows - 3 Start Website (online link).bat" to share it.'
}
Say '   The address was copied to the clipboard.'
Say ''

if ($Test) { "$url"; exit 0 }

Start-Process $url
Say '  Keep this window open while the website is in use.' White
Read-Host '  Press Enter to STOP the website'
if ($Online) { Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue }
Stop-Server
Remove-Item (Join-Path $root 'LINK-WEBSITE.txt') -ErrorAction SilentlyContinue
Say '  Website stopped.' Green
