<#
.SYNOPSIS
    Installs and configures the Relay Edge Gateway as a Windows service using NSSM.

.DESCRIPTION
    This script downloads and installs NSSM (Non-Sucking Service Manager), then registers
    the Relay Edge Gateway Node.js application as a Windows service that starts automatically.

    Prerequisites (must be installed first):
      - Node.js 18 or later: https://nodejs.org
      - The relay-edge-gateway package: npm install -g @relay/edge-gateway
        OR the extracted relay-gateway-windows.zip in a known directory

    Usage:
      # Interactive (prompts for paths and config):
      .\Install-RelayGateway.ps1

      # Non-interactive (CI / automation):
      .\Install-RelayGateway.ps1 -GatewayDir "C:\relay-gateway" `
          -ConfigFile "C:\relay-gateway\relay-gateway.json" `
          -DeviceToken "your-device-token" `
          -NonInteractive

.NOTES
    Author: Relay Edge Gateway
    Requires: Windows 10 / Server 2019+, PowerShell 5.1+, Run as Administrator
#>

#Requires -RunAsAdministrator

param(
    [string]$ServiceName    = "RelayEdgeGateway",
    [string]$DisplayName    = "Relay Edge Gateway",
    [string]$GatewayDir     = "C:\relay-gateway",
    [string]$ConfigFile     = "",
    [string]$DeviceToken    = "",
    [string]$ApiUrl         = "https://app.getrelay.software",
    [string]$LogDir         = "C:\relay-gateway\logs",
    [switch]$NonInteractive = $false,
    [switch]$Uninstall      = $false
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# ── Helper functions ────────────────────────────────────────────────────────────

function Write-Step([string]$msg) { Write-Host "  → $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)   { Write-Host "  ✓ $msg" -ForegroundColor Green }
function Write-Fail([string]$msg) { Write-Host "  ✗ $msg" -ForegroundColor Red }

function Assert-NodeInstalled {
    try {
        $v = (node --version 2>&1)
        $major = [int]($v -replace 'v(\d+)\..*','$1')
        if ($major -lt 18) {
            Write-Fail "Node.js $v found, but version 18+ is required."
            Write-Host "    Download from https://nodejs.org" -ForegroundColor Yellow
            exit 1
        }
        Write-Ok "Node.js $v"
        return (Get-Command node).Source
    } catch {
        Write-Fail "Node.js not found. Install Node.js 18+ from https://nodejs.org"
        exit 1
    }
}

function Get-NssmPath {
    # Check if NSSM is already installed
    $nssmInPath = Get-Command nssm -ErrorAction SilentlyContinue
    if ($nssmInPath) { return $nssmInPath.Source }

    $nssmExe = Join-Path $GatewayDir "nssm.exe"
    if (Test-Path $nssmExe) { return $nssmExe }

    Write-Step "Downloading NSSM..."
    # NSSM 2.24 (stable) — MIT-compatible, widely used
    $nssmUrl = "https://nssm.cc/release/nssm-2.24.zip"
    $nssmZip = Join-Path $env:TEMP "nssm-2.24.zip"

    try {
        Invoke-WebRequest -Uri $nssmUrl -OutFile $nssmZip -UseBasicParsing
        $nssmExtract = Join-Path $env:TEMP "nssm-2.24"
        Expand-Archive -Path $nssmZip -DestinationPath $nssmExtract -Force
        # Pick win64 or win32
        $arch = if ([Environment]::Is64BitOperatingSystem) { "win64" } else { "win32" }
        $src  = Join-Path $nssmExtract "nssm-2.24\$arch\nssm.exe"
        Copy-Item $src $nssmExe -Force
        Write-Ok "NSSM downloaded to $nssmExe"
    } catch {
        Write-Fail "Could not download NSSM: $_"
        Write-Host "    Download manually from https://nssm.cc and place nssm.exe in $GatewayDir" -ForegroundColor Yellow
        exit 1
    }
    return $nssmExe
}

function Find-GatewayScript {
    # 1. Global npm install path
    $npmGlobal = (npm root -g 2>$null)
    if ($npmGlobal) {
        $candidate = Join-Path $npmGlobal "@relay\edge-gateway\dist\main.js"
        if (Test-Path $candidate) { return $candidate }
    }
    # 2. Local GatewayDir
    $local = Join-Path $GatewayDir "dist\main.js"
    if (Test-Path $local) { return $local }
    # 3. relay-gateway.js in GatewayDir root
    $root = Join-Path $GatewayDir "relay-gateway.js"
    if (Test-Path $root) { return $root }

    Write-Fail "Could not find relay-gateway entry script."
    Write-Host "    Try: npm install -g @relay/edge-gateway  or  extract zip to $GatewayDir" -ForegroundColor Yellow
    exit 1
}

# ── Uninstall path ──────────────────────────────────────────────────────────────

if ($Uninstall) {
    Write-Host "`nUninstalling Relay Edge Gateway service..." -ForegroundColor Yellow
    $nssm = Get-NssmPath
    & $nssm stop $ServiceName 2>$null
    & $nssm remove $ServiceName confirm
    Write-Ok "Service '$ServiceName' removed."
    exit 0
}

# ── Install path ────────────────────────────────────────────────────────────────

Write-Host "`n=== Relay Edge Gateway — Windows Service Installer ===" -ForegroundColor White
Write-Host ""

# 1. Node.js check
Write-Step "Checking Node.js..."
$nodePath = Assert-NodeInstalled

# 2. Ensure directories exist
if (-not (Test-Path $GatewayDir))  { New-Item -ItemType Directory -Path $GatewayDir  | Out-Null }
if (-not (Test-Path $LogDir))      { New-Item -ItemType Directory -Path $LogDir       | Out-Null }
Write-Ok "Directories ready: $GatewayDir"

# 3. Locate gateway script
Write-Step "Locating gateway script..."
$scriptPath = Find-GatewayScript
Write-Ok "Gateway script: $scriptPath"

# 4. Config file
if ($ConfigFile -eq "") {
    $ConfigFile = Join-Path $GatewayDir "relay-gateway.json"
}

if (-not (Test-Path $ConfigFile)) {
    if ($DeviceToken -eq "" -and -not $NonInteractive) {
        $DeviceToken = Read-Host "Enter your Relay Device Token"
    }
    if ($DeviceToken -eq "") {
        Write-Fail "DeviceToken is required. Get it from app.getrelay.software → Settings → Integrations → Edge Gateway."
        exit 1
    }

    Write-Step "Creating default config at $ConfigFile..."
    $defaultConfig = @{
        deviceToken = $DeviceToken
        apiUrl      = $ApiUrl
        port        = 3000
        dedup       = @{ windowSeconds = 60 }
        queue       = @{ maxSize = 10000; maxAttempts = 10; drainIntervalMs = 30000; dbPath = "$GatewayDir\relay-gateway-queue.db" }
        protocols   = @{}
    } | ConvertTo-Json -Depth 5
    Set-Content -Path $ConfigFile -Value $defaultConfig -Encoding UTF8
    Write-Ok "Config written: $ConfigFile"
} else {
    Write-Ok "Using existing config: $ConfigFile"
}

# 5. NSSM
Write-Step "Locating NSSM..."
$nssm = Get-NssmPath
Write-Ok "NSSM: $nssm"

# 6. Remove existing service if present
$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Step "Removing existing service '$ServiceName'..."
    & $nssm stop    $ServiceName 2>$null
    & $nssm remove  $ServiceName confirm
}

# 7. Install service
Write-Step "Installing service '$ServiceName'..."
& $nssm install $ServiceName $nodePath $scriptPath "--config" $ConfigFile

# 8. Configure service
& $nssm set $ServiceName DisplayName      $DisplayName
& $nssm set $ServiceName Description      "Relay Edge Gateway — connects industrial equipment to the Relay cloud platform"
& $nssm set $ServiceName Start            SERVICE_AUTO_START
& $nssm set $ServiceName AppStdout        (Join-Path $LogDir "relay-gateway.log")
& $nssm set $ServiceName AppStderr        (Join-Path $LogDir "relay-gateway-error.log")
& $nssm set $ServiceName AppRotateFiles   1
& $nssm set $ServiceName AppRotateOnline  1
& $nssm set $ServiceName AppRotateBytes   10485760  # 10 MB
& $nssm set $ServiceName AppRestartDelay  5000       # 5s restart delay on crash
& $nssm set $ServiceName ObjectName       "LocalSystem"

# Set working directory to gateway dir so relative db paths work
& $nssm set $ServiceName AppDirectory $GatewayDir

Write-Ok "Service configured."

# 9. Start service
Write-Step "Starting service..."
Start-Service -Name $ServiceName
$status = (Get-Service -Name $ServiceName).Status
Write-Ok "Service status: $status"

Write-Host ""
Write-Host "=== Installation complete ===" -ForegroundColor Green
Write-Host ""
Write-Host "  Service name:   $ServiceName"
Write-Host "  Status server:  http://localhost:3000/status"
Write-Host "  Local HMI UI:   http://localhost:3000/hmi"
Write-Host "  Logs:           $LogDir"
Write-Host ""
Write-Host "  To uninstall:   .\Install-RelayGateway.ps1 -Uninstall"
Write-Host ""
