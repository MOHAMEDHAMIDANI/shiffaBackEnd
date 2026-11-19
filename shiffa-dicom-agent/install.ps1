<#
.SYNOPSIS
    Shiffa imaging gateway installer for Windows.

.DESCRIPTION
    Installs or updates the Shiffa imaging gateway (Orthanc + Shiffa agent)
    on this PC. Requires Docker Desktop installed and running.
    Run in PowerShell as Administrator:

        irm {{API_BASE}}/dicom-agent/install/latest.ps1 | iex
#>

$ErrorActionPreference = "Stop"
$InstallDir = "C:\shiffa\imaging-gateway"
$TaskName   = "ShiffaImagingGateway"
$ApiBase    = "{{API_BASE}}"

function Step($n, $text) { Write-Host ""; Write-Host "[$n/7] $text" -ForegroundColor Yellow }
function Ok($text)       { Write-Host "  $text" -ForegroundColor Green }
function Fail($text)     { Write-Host ""; Write-Host "  [ERROR] $text" -ForegroundColor Red; Write-Host ""; exit 1 }

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Shiffa imaging gateway installer" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

# ── 1. Administrator + Docker ────────────────────────────────────────────────
Step 1 "Checking prerequisites"
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Fail "Run PowerShell as Administrator (Win + X, then Terminal (Admin))."
}
if (-not (Get-Command "docker" -ErrorAction SilentlyContinue)) {
    Fail "Docker Desktop is not installed. Install it from https://www.docker.com/products/docker-desktop/ , restart, then run this again."
}
$null = docker info 2>&1
if ($LASTEXITCODE -ne 0) { Fail "Docker is installed but not running. Start Docker Desktop, wait until it is ready, then run this again." }
$null = docker compose version 2>&1
if ($LASTEXITCODE -ne 0) { Fail "Docker Compose v2 is missing. Update Docker Desktop." }
Ok "Docker is ready."

# ── 2. Existing install ──────────────────────────────────────────────────────
Step 2 "Looking for an existing installation"
$IsUpdate = Test-Path "$InstallDir\.env"
if ($IsUpdate) { Ok "Existing installation found: updating (credentials are kept)." } else { Ok "New installation." }

# ── 3. Activation code ───────────────────────────────────────────────────────
Step 3 "Activation"
$ActivationCode = $null
if (-not $IsUpdate) {
    $ActivationCode = (Read-Host "  Activation code (Shiffa > Settings > Imaging gateway)").Trim().ToUpper()
    if ([string]::IsNullOrWhiteSpace($ActivationCode)) { Fail "The activation code cannot be empty." }
}

# ── 4. Download + verify files ───────────────────────────────────────────────
Step 4 "Downloading the gateway from $ApiBase"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
try {
    $manifest = Invoke-RestMethod -Uri "$ApiBase/dicom-agent/assets/manifest.json" -UseBasicParsing
} catch { Fail "Cannot reach Shiffa at $ApiBase. Check the internet connection." }
foreach ($f in $manifest.files) {
    $dest = Join-Path $InstallDir $f.name
    Invoke-WebRequest -Uri "$ApiBase/dicom-agent/assets/$($f.name)" -OutFile $dest -UseBasicParsing
    $hash = (Get-FileHash -Algorithm SHA256 -Path $dest).Hash.ToLower()
    if ($hash -ne $f.sha256) { Fail "Checksum mismatch for $($f.name). Download refused." }
    Ok "$($f.name) (verified)"
}

# ── 5. Configuration (.env) ──────────────────────────────────────────────────
Step 5 "Writing configuration"
$lanIps = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" -and $_.InterfaceAlias -notmatch "vEthernet|WSL|Docker|Loopback" } |
    Select-Object -ExpandProperty IPAddress) -join ","

if ($IsUpdate) {
    $envLines = Get-Content "$InstallDir\.env" | Where-Object { $_ -notmatch "^(SHIFFA_API_URL|HOST_LAN_IPS|ACTIVATION_CODE)=" }
    $envLines += "SHIFFA_API_URL=$ApiBase"
    $envLines += "HOST_LAN_IPS=$lanIps"
    Set-Content -Path "$InstallDir\.env" -Value $env -Encoding Ascii
} else {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $orthancPass = [Convert]::ToBase64String($bytes) -replace "[+/=]", ""
    @(
        "SHIFFA_API_URL=$ApiBase",
        "ACTIVATION_CODE=$ActivationCode",
        "ORTHANC_PASS=$orthancPass",
        "HOST_LAN_IPS=$lanIps"
    ) | Set-Content -Path "$InstallDir\.env" -Encoding Ascii
}
# Credentials file: Administrators and SYSTEM only
icacls "$InstallDir\.env" /inheritance:r /grant:r "Administrators:F" "SYSTEM:F" | Out-Null
Ok "Configuration saved. LAN address(es): $lanIps"

# ── 6. Auto-start ────────────────────────────────────────────────────────────
Step 6 "Configuring automatic start"
# Containers restart by themselves (restart: always) once Docker runs.
# Docker Desktop must start with Windows:
$dockerSettings = Join-Path $env:APPDATA "Docker\settings-store.json"
if (-not (Test-Path $dockerSettings)) { $dockerSettings = Join-Path $env:APPDATA "Docker\settings.json" }
if (Test-Path $dockerSettings) {
    try {
        $json = Get-Content $dockerSettings -Raw | ConvertFrom-Json
        if ($json.PSObject.Properties.Name -contains "AutoStart") { $json.AutoStart = $true }
        else { $json | Add-Member -NotePropertyName AutoStart -NotePropertyValue $true }
        $json | ConvertTo-Json -Depth 20 | Set-Content $dockerSettings -Encoding UTF8
        Ok "Docker Desktop will start with Windows."
    } catch { Write-Host "  Could not change Docker Desktop settings: enable 'Start Docker Desktop when you sign in' manually." -ForegroundColor DarkYellow }
}
# Watchdog: at sign-in and every 5 minutes, start any stopped service of the
# stack (also after it was stopped by hand in Docker Desktop). Runs hidden.
$BatPath = "$InstallDir\start-gateway.bat"
$Bat = "@echo off`r`ncd /d `"$InstallDir`"`r`ndocker info >nul 2>&1 || exit /b 0`r`ndocker compose up -d >> `"$InstallDir\watchdog.log`" 2>&1"
Set-Content -Path $BatPath -Value $Bat -Encoding Ascii
$VbsPath = "$InstallDir\start-gateway.vbs"
$Vbs = "CreateObject(`"WScript.Shell`").Run `"`"`"$BatPath`"`"`", 0, False"
Set-Content -Path $VbsPath -Value $Vbs -Encoding Ascii
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "ShiffaDicomAgent" -Confirm:$false -ErrorAction SilentlyContinue  # v1 task
$Action   = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$VbsPath`""
$AtLogOn  = New-ScheduledTaskTrigger -AtLogOn
$Every5   = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger @($AtLogOn, $Every5) -Settings $Settings -RunLevel Highest -Force | Out-Null
Ok "Watchdog '$TaskName' registered (starts the gateway at sign-in and checks it every 5 minutes)."
Write-Host "  Note: Docker Desktop only runs after a Windows user signs in. Enable automatic sign-in on this PC, or use a Linux gateway." -ForegroundColor DarkYellow

# ── 7. Start ─────────────────────────────────────────────────────────────────
Step 7 "Starting the gateway"
Push-Location $InstallDir
docker compose up -d --build
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail "The gateway did not start. Run 'docker compose logs' in $InstallDir for details." }

# The activation code is single-use: remove it once the agent has used it.
if (-not $IsUpdate) {
    Write-Host "  Waiting for the gateway to connect to Shiffa..." -ForegroundColor Gray
    $connected = $false
    for ($i = 0; $i -lt 24; $i++) {
        Start-Sleep -Seconds 5
        $logs = docker logs shiffa_agent 2>&1 | Out-String
        if ($logs -match "Bootstrap successful") { $connected = $true; break }
        if ($logs -match "HTTP 401") { break }
    }
    (Get-Content "$InstallDir\.env") | Where-Object { $_ -notmatch "^ACTIVATION_CODE=" } | Set-Content "$InstallDir\.env" -Encoding Ascii
    if (-not $connected) { Fail "The gateway could not activate. The code may be wrong or expired: generate a new one in Shiffa and run this installer again." }
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "  Installation complete" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
Write-Host ""
Write-Host "  The gateway is running. Its status is shown in Shiffa > Settings > Imaging gateway." -ForegroundColor White
Write-Host "  On each scanner, add a DICOM node (worklist + storage):" -ForegroundColor Cyan
Write-Host "    Host: $lanIps   Port: 4242   AE title: SHIFFA" -ForegroundColor Cyan
Write-Host ""
