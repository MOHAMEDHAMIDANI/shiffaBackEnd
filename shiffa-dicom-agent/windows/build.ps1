<#
.SYNOPSIS
    Builds ShiffaGatewaySetup.exe (Windows app of the imaging gateway, no Docker).

.DESCRIPTION
    1. downloads the pinned runtime pieces into .\stage (cached):
         Node.js (portable node.exe), Orthanc.exe + worklist plugin, WinSW
    2. copies the agent and installs its production dependencies
    3. compiles ShiffaGateway.iss with Inno Setup 6 (ISCC) -> .\dist\ShiffaGatewaySetup.exe

    Requirements on the build PC: PowerShell 5+, npm, Inno Setup 6
    (https://jrsoftware.org/isdl.php). Run from this folder:

        powershell -ExecutionPolicy Bypass -File .\build.ps1 [-ApiUrl https://api.shiffa.online]

    Copy the result to the backend (DICOM_AGENT_WINDOWS_SETUP or
    shiffa-dicom-agent\windows\dist\) so Shiffa can offer the download.
#>
param(
    [string]$ApiUrl = "https://api.shiffa.online",
    [string]$NodeVersion = "22.20.0",
    [string]$OrthancVersion = "1.13.0",
    [string]$WorklistsVersion = "1.0.0",
    [string]$WinswVersion = "2.12.0"
)
$ErrorActionPreference = "Stop"
$Here  = Split-Path -Parent $MyInvocation.MyCommand.Path
$Agent = Split-Path -Parent $Here
$Stage = Join-Path $Here "stage"
$Cache = Join-Path $Here ".cache"
New-Item -ItemType Directory -Force -Path $Stage, $Cache | Out-Null

function Get-Cached($url, $name) {
    $file = Join-Path $Cache $name
    if (-not (Test-Path $file)) {
        Write-Host "  downloading $url"
        Invoke-WebRequest -Uri $url -OutFile "$file.part" -UseBasicParsing
        Move-Item "$file.part" $file
    }
    return $file
}

Write-Host "[1/4] Runtime pieces" -ForegroundColor Yellow
# Node.js (only node.exe is needed: the agent has no native module, it uses node:sqlite)
$nodeZip = Get-Cached "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-x64.zip" "node-$NodeVersion.zip"
$nodeTmp = Join-Path $Cache "node-$NodeVersion"
if (-not (Test-Path $nodeTmp)) { Expand-Archive $nodeZip -DestinationPath $nodeTmp }
New-Item -ItemType Directory -Force -Path "$Stage\node" | Out-Null
Copy-Item "$nodeTmp\node-v$NodeVersion-win-x64\node.exe" "$Stage\node\node.exe" -Force
Copy-Item "$nodeTmp\node-v$NodeVersion-win-x64\LICENSE" "$Stage\node\LICENSE" -Force

# Orthanc (official Windows binaries, UCLouvain) + worklist plugin (REST API used by the agent)
New-Item -ItemType Directory -Force -Path "$Stage\orthanc\plugins" | Out-Null
$base = "https://orthanc.uclouvain.be/downloads/windows-64"
Copy-Item (Get-Cached "$base/orthanc/$OrthancVersion/Orthanc.exe" "Orthanc-$OrthancVersion.exe") "$Stage\orthanc\Orthanc.exe" -Force
Copy-Item (Get-Cached "$base/orthanc-worklists/OrthancWorklists-$WorklistsVersion.dll" "OrthancWorklists-$WorklistsVersion.dll") "$Stage\orthanc\plugins\OrthancWorklists.dll" -Force

# WinSW (runs both programs as Windows services)
New-Item -ItemType Directory -Force -Path "$Stage\services" | Out-Null
$winsw = Get-Cached "https://github.com/winsw/winsw/releases/download/v$WinswVersion/WinSW-x64.exe" "WinSW-$WinswVersion.exe"
foreach ($svc in "ShiffaOrthanc", "ShiffaAgent") {
    Copy-Item $winsw "$Stage\services\$svc.exe" -Force
    Copy-Item (Join-Path $Here "$svc.xml") "$Stage\services\$svc.xml" -Force
}

Write-Host "[2/4] Agent" -ForegroundColor Yellow
$stageAgent = "$Stage\agent"
if (Test-Path $stageAgent) { Remove-Item $stageAgent -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stageAgent | Out-Null
foreach ($f in "agent.js", "local-app.js", "lab-analyzers.js", "simulate_lab.js", "simulate_scan.js", "package.json", "package-lock.json") { Copy-Item (Join-Path $Agent $f) $stageAgent }
Push-Location $stageAgent
try {
    # --ignore-scripts: no native build (better-sqlite3 is only the Docker fallback;
    # the Windows app uses node:sqlite). npm's warnings go to stderr, which
    # Windows PowerShell 5.1 turns into errors: run it through cmd.
    $ErrorActionPreference = "Continue"
    cmd /c "npm ci --omit=dev --ignore-scripts --no-audit --no-fund 2>&1"
    $code = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($code -ne 0) { throw "npm ci failed ($code)" }
} finally { Pop-Location }

Write-Host "[3/4] Version" -ForegroundColor Yellow
$version = (Get-Content (Join-Path $Agent "package.json") -Raw | ConvertFrom-Json).version
Write-Host "  agent $version, Node $NodeVersion, Orthanc $OrthancVersion, worklists $WorklistsVersion"

Write-Host "[4/4] Installer" -ForegroundColor Yellow
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 not found. Install it from https://jrsoftware.org/isdl.php (or: winget install JRSoftware.InnoSetup)" }
Push-Location $Here
try {
    & $iscc "/DAppVersion=$version" "/DApiUrl=$ApiUrl" "ShiffaGateway.iss"
    if ($LASTEXITCODE -ne 0) { throw "ISCC failed" }
} finally { Pop-Location }
Write-Host ""
Write-Host "Done: $Here\dist\ShiffaGatewaySetup.exe" -ForegroundColor Green
