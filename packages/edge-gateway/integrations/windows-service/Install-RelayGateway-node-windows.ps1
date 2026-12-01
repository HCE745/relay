<#
.SYNOPSIS
    Installs the Relay Edge Gateway as a Windows service using node-windows (npm).

.DESCRIPTION
    Alternative to the NSSM installer. Uses the node-windows npm package to register
    the gateway as a native Windows service without downloading NSSM.

    Prerequisites:
      - Node.js 18+
      - npm install -g node-windows
      - The relay-edge-gateway package installed globally or extracted locally

    Usage:
      .\Install-RelayGateway-node-windows.ps1 -DeviceToken "your-token"

.NOTES
    Author: Relay Edge Gateway
    Requires: Windows 10 / Server 2019+, Run as Administrator
#>

#Requires -RunAsAdministrator

param(
    [Parameter(Mandatory=$true)][string]$DeviceToken,
    [string]$GatewayDir = "C:\relay-gateway",
    [string]$ApiUrl     = "https://app.getrelay.software"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Ensure node-windows is available
npm list -g node-windows 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing node-windows globally..." -ForegroundColor Cyan
    npm install -g node-windows
}

if (-not (Test-Path $GatewayDir)) { New-Item -ItemType Directory -Path $GatewayDir | Out-Null }

# Write the config
$configPath = Join-Path $GatewayDir "relay-gateway.json"
if (-not (Test-Path $configPath)) {
    @{
        deviceToken = $DeviceToken
        apiUrl      = $ApiUrl
        port        = 3000
        dedup       = @{ windowSeconds = 60 }
        queue       = @{ maxSize = 10000; maxAttempts = 10; drainIntervalMs = 30000
                         dbPath = "$GatewayDir\relay-gateway-queue.db" }
        protocols   = @{}
    } | ConvertTo-Json -Depth 5 | Set-Content $configPath -Encoding UTF8
}

# Generate a small install script consumed by node-windows
$installScript = Join-Path $GatewayDir "_install-service.js"
$mainScript    = (npm root -g) + "\\@relay\\edge-gateway\\dist\\main.js"
$mainScript    = $mainScript -replace '\\', '\\\\'

@"
var Service = require('node-windows').Service;
var svc = new Service({
  name:        'RelayEdgeGateway',
  description: 'Relay Edge Gateway — connects industrial equipment to the Relay cloud platform',
  script:      '$mainScript',
  nodeOptions: [],
  env: [
    { name: 'RELAY_GATEWAY_CONFIG', value: '$($configPath -replace '\\','\\\\')' }
  ]
});
svc.on('install', function(){ svc.start(); console.log('Service installed and started.'); });
svc.install();
"@ | Set-Content $installScript -Encoding UTF8

Write-Host "Installing service with node-windows..." -ForegroundColor Cyan
node $installScript

Write-Host ""
Write-Host "Done. Status server: http://localhost:3000/status" -ForegroundColor Green
Write-Host "Local HMI UI:        http://localhost:3000/hmi"    -ForegroundColor Green
