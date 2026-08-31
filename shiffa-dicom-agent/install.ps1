<#
.SYNOPSIS
    Shiffa DICOM Agent Installer for Windows.

.DESCRIPTION
    Installs or updates the Shiffa DICOM Agent on this gateway PC.
    Requires Docker Desktop to already be installed and running.
    Run as Administrator in PowerShell (NOT cmd.exe).
#>

$ErrorActionPreference = "Continue"
$InstallDir = "C:\shiffa\dicom-agent"
$TaskName   = "ShiffaDicomAgent"
$ApiBase    = "{{API_BASE}}"

# ─── Banner ───────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "  Shiffa DICOM Agent Installer (Windows)  " -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host ""

# ─── 1. Pre-flight: Docker ────────────────────────────────────────────────────
Write-Host "[1/6] Checking Docker..." -ForegroundColor Yellow
if (-not (Get-Command "docker" -ErrorAction SilentlyContinue)) {
    Write-Host ""
    Write-Host "  [ERROR] Docker Desktop is not installed or not in PATH." -ForegroundColor Red
    Write-Host "  Please install Docker Desktop, restart your PC, then re-run this script." -ForegroundColor Red
    Write-Host "  Download: https://www.docker.com/products/docker-desktop/" -ForegroundColor Yellow
    Write-Host ""
    exit 1
}

# Use $null assignment to discard all output (including harmless WSL2/blkio warnings).
# Only the exit code matters to determine if Docker daemon is actually responsive.
$null = docker info 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "  [ERROR] Docker is installed but not running." -ForegroundColor Red
    Write-Host "  Please start Docker Desktop, wait for it to finish loading, then re-run." -ForegroundColor Yellow
    Write-Host ""
    exit 1
}
Write-Host "  Docker is running." -ForegroundColor Green

# ─── 2. Detect existing install (idempotency) ────────────────────────────────
$IsUpdate = Test-Path "$InstallDir\docker-compose.yml"
if ($IsUpdate) {
    Write-Host ""
    Write-Host "[INFO] Existing installation detected - running update." -ForegroundColor Cyan
    Push-Location $InstallDir
    docker-compose down
    Pop-Location
}

# ─── 3. Activation Code ──────────────────────────────────────────────────────
Write-Host ""
Write-Host "[2/6] Activation Code" -ForegroundColor Yellow
if ($IsUpdate) {
    Write-Host "  Updating an existing install - no new activation code needed." -ForegroundColor Green
    $ActivationCode = $null
} else {
    $ActivationCode = Read-Host "  Enter your Shiffa Activation Code (from the Shiffa Settings page)"
    if ([string]::IsNullOrWhiteSpace($ActivationCode)) {
        Write-Host "  [ERROR] Activation code cannot be empty." -ForegroundColor Red
        exit 1
    }
}

# ─── 4. Create directory ─────────────────────────────────────────────────────
Write-Host ""
Write-Host "[3/6] Creating installation directory at $InstallDir..." -ForegroundColor Yellow
if (-not (Test-Path $InstallDir)) {
    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
}
Write-Host "  Done." -ForegroundColor Green

# ─── 5. Download agent files ─────────────────────────────────────────────────
Write-Host ""
Write-Host "[4/6] Downloading agent files from $ApiBase..." -ForegroundColor Yellow

function Get-AgentFile {
    param([string]$FileName)
    $url  = "$ApiBase/dicom-agent/assets/$FileName"
    $dest = Join-Path $InstallDir $FileName
    Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing
    Write-Host "  Downloaded $FileName" -ForegroundColor Green
}

Get-AgentFile "docker-compose.yml"
Get-AgentFile "agent.js"
Get-AgentFile "orthanc.json"
Get-AgentFile "package.json"

# Write .env only on fresh install to preserve existing secrets on update
if (-not $IsUpdate -and $ActivationCode) {
    $envContent = "ACTIVATION_CODE=$ActivationCode"
    Set-Content -Path "$InstallDir\.env" -Value $envContent -Encoding UTF8
    Write-Host "  Wrote .env with activation code." -ForegroundColor Green
}

# ─── 6. Task Scheduler auto-start ────────────────────────────────────────────
Write-Host ""
Write-Host "[5/6] Configuring auto-start on boot via Task Scheduler..." -ForegroundColor Yellow

$BatPath    = "$InstallDir\start-agent.bat"
$BatContent = "@echo off`r`ncd /d `"$InstallDir`"`r`ndocker-compose up -d"
Set-Content -Path $BatPath -Value $BatContent -Encoding Ascii

# Remove existing task silently before recreating (safe on first install)
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

$Action    = New-ScheduledTaskAction  -Execute $BatPath
$Trigger   = New-ScheduledTaskTrigger -AtStartup
$Settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Force | Out-Null
Write-Host "  Task '$TaskName' registered - agent will start automatically on every reboot." -ForegroundColor Green

# ─── 7. Start containers ─────────────────────────────────────────────────────
Write-Host ""
Write-Host "[6/6] Starting Shiffa Agent containers..." -ForegroundColor Yellow
Push-Location $InstallDir
docker-compose up -d
Pop-Location

# ─── Done ────────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "===========================================" -ForegroundColor Green
Write-Host "  Installation Complete!                  " -ForegroundColor Green
Write-Host "===========================================" -ForegroundColor Green
Write-Host ""
Write-Host "  The Shiffa DICOM Agent is now running." -ForegroundColor White
Write-Host "  It will restart automatically if this PC reboots." -ForegroundColor White
Write-Host ""
Write-Host "  Next step: configure your MRI/CT scanner console." -ForegroundColor Cyan
Write-Host "  See the Settings page in Shiffa for the values to enter." -ForegroundColor Cyan
Write-Host ""
