# Meshy Orchestrator - PowerShell Setup Script
# Run this script after installing Node.js 20+

param(
    [switch]$SkipNpmInstall,
    [switch]$SkipBuild,
    [switch]$StartDev
)

$ErrorActionPreference = "Stop"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Meshy Orchestrator Setup Script" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check for Node.js
Write-Host "[1/5] Checking Node.js installation..." -ForegroundColor Yellow
try {
    $nodeVersion = node --version 2>$null
    if ($nodeVersion) {
        Write-Host "  OK: Node.js $nodeVersion found" -ForegroundColor Green
    }
    else {
        throw "Node.js not found"
    }
}
catch {
    Write-Host "  ERROR: Node.js is NOT installed!" -ForegroundColor Red
    Write-Host ""
    Write-Host "  Please install Node.js 20+ from: https://nodejs.org/" -ForegroundColor Yellow
    Write-Host "  After installing, restart PowerShell and run this script again." -ForegroundColor Yellow
    Write-Host ""
    exit 1
}

# Check for npm
Write-Host "[2/5] Checking npm..." -ForegroundColor Yellow
try {
    $npmVersion = npm --version 2>$null
    Write-Host "  OK: npm $npmVersion found" -ForegroundColor Green
}
catch {
    Write-Host "  ERROR: npm not found!" -ForegroundColor Red
    exit 1
}

# Install dependencies
if (-not $SkipNpmInstall) {
    Write-Host "[3/5] Installing dependencies..." -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  OK: Dependencies installed" -ForegroundColor Green
    }
    else {
        Write-Host "  ERROR: Failed to install dependencies" -ForegroundColor Red
        exit 1
    }
}
else {
    Write-Host "[3/5] Skipping npm install" -ForegroundColor Gray
}

# Build TypeScript
if (-not $SkipBuild) {
    Write-Host "[4/5] Building TypeScript..." -ForegroundColor Yellow
    npm run build
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  OK: Build successful" -ForegroundColor Green
    }
    else {
        Write-Host "  ERROR: Build failed" -ForegroundColor Red
        exit 1
    }
}
else {
    Write-Host "[4/5] Skipping build" -ForegroundColor Gray
}

# Validate configuration
Write-Host "[5/5] Validating configuration..." -ForegroundColor Yellow

$configIssues = @()

# Check wrangler.toml
$wranglerPath = Join-Path $PSScriptRoot "wrangler.toml"
if (Test-Path $wranglerPath) {
    $wranglerContent = Get-Content $wranglerPath -Raw
    if ($wranglerContent -match '<YOUR_KV_ID>') {
        $configIssues += "  WARNING: wrangler.toml - Replace YOUR_KV_ID with your Cloudflare KV namespace ID"
    }
}
else {
    $configIssues += "  ERROR: wrangler.toml not found"
}

# Check .dev.vars
$devVarsPath = Join-Path $PSScriptRoot ".dev.vars"
if (Test-Path $devVarsPath) {
    $devVarsContent = Get-Content $devVarsPath -Raw
    if ($devVarsContent -match 'YOUR_MESHY_KEY') {
        $configIssues += "  WARNING: .dev.vars - Replace YOUR_MESHY_KEY with your Meshy API key"
    }
}
else {
    $configIssues += "  WARNING: .dev.vars not found (create it for local development)"
}

if ($configIssues.Count -gt 0) {
    Write-Host "  Configuration issues found:" -ForegroundColor Yellow
    foreach ($issue in $configIssues) {
        Write-Host $issue -ForegroundColor Yellow
    }
}
else {
    Write-Host "  OK: Configuration looks good" -ForegroundColor Green
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Setup Complete!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:" -ForegroundColor White
Write-Host "  1. Update wrangler.toml with your Cloudflare KV namespace ID" -ForegroundColor Gray
Write-Host "  2. Update .dev.vars with your Meshy API key" -ForegroundColor Gray
Write-Host "  3. Run: npm run dev" -ForegroundColor Gray
Write-Host "  4. Test: curl http://localhost:8787/health" -ForegroundColor Gray
Write-Host ""

if ($StartDev) {
    Write-Host "Starting development server..." -ForegroundColor Yellow
    npm run dev
}
