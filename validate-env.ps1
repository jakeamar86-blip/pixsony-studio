# Meshy Orchestrator - Environment Validation Script
# Validates all required configuration is in place

param(
    [switch]$Verbose
)

$ErrorActionPreference = "Continue"

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Environment Validation" -ForegroundColor Cyan  
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

$issues = @()
$warnings = @()

# 1. Check Node.js
Write-Host "Checking Node.js..." -ForegroundColor Yellow
try {
    $nodeVersion = node --version 2>$null
    if ($nodeVersion) {
        $major = [int]($nodeVersion -replace 'v(\d+)\..*', '$1')
        if ($major -ge 20) {
            Write-Host "  ✓ Node.js $nodeVersion (>= v20)" -ForegroundColor Green
        } else {
            $issues += "Node.js version $nodeVersion is too old. Requires v20+"
            Write-Host "  ✗ Node.js $nodeVersion (requires v20+)" -ForegroundColor Red
        }
    }
} catch {
    $issues += "Node.js is not installed"
    Write-Host "  ✗ Node.js not found" -ForegroundColor Red
}

# 2. Check npm
Write-Host "Checking npm..." -ForegroundColor Yellow
try {
    $npmVersion = npm --version 2>$null
    if ($npmVersion) {
        Write-Host "  ✓ npm $npmVersion" -ForegroundColor Green
    }
} catch {
    $issues += "npm is not installed"
    Write-Host "  ✗ npm not found" -ForegroundColor Red
}

# 3. Check Wrangler
Write-Host "Checking Wrangler CLI..." -ForegroundColor Yellow
try {
    $wranglerVersion = wrangler --version 2>$null
    if ($wranglerVersion) {
        Write-Host "  ✓ $wranglerVersion" -ForegroundColor Green
    }
} catch {
    $warnings += "Wrangler CLI not installed globally (npm i -g wrangler)"
    Write-Host "  ⚠ Wrangler not found (optional for local dev)" -ForegroundColor Yellow
}

# 4. Check node_modules
Write-Host "Checking dependencies..." -ForegroundColor Yellow
$nodeModulesPath = Join-Path $PSScriptRoot "node_modules"
if (Test-Path $nodeModulesPath) {
    $pkgCount = (Get-ChildItem $nodeModulesPath -Directory | Measure-Object).Count
    Write-Host "  ✓ node_modules exists ($pkgCount packages)" -ForegroundColor Green
} else {
    $issues += "Dependencies not installed. Run: npm install"
    Write-Host "  ✗ node_modules not found" -ForegroundColor Red
}

# 5. Check wrangler.toml
Write-Host "Checking wrangler.toml..." -ForegroundColor Yellow
$wranglerPath = Join-Path $PSScriptRoot "wrangler.toml"
if (Test-Path $wranglerPath) {
    $content = Get-Content $wranglerPath -Raw
    if ($content -match '<YOUR_KV_ID>') {
        $warnings += "wrangler.toml: KV namespace ID not configured"
        Write-Host "  ⚠ KV namespace ID placeholder found" -ForegroundColor Yellow
    } else {
        Write-Host "  ✓ KV namespace configured" -ForegroundColor Green
    }
} else {
    $issues += "wrangler.toml not found"
    Write-Host "  ✗ wrangler.toml missing" -ForegroundColor Red
}

# 6. Check .dev.vars
Write-Host "Checking .dev.vars..." -ForegroundColor Yellow
$devVarsPath = Join-Path $PSScriptRoot ".dev.vars"
if (Test-Path $devVarsPath) {
    $content = Get-Content $devVarsPath -Raw
    if ($content -match 'YOUR_MESHY_KEY') {
        $warnings += ".dev.vars: Meshy API key not configured"
        Write-Host "  ⚠ Meshy API key placeholder found" -ForegroundColor Yellow
    } else {
        Write-Host "  ✓ Meshy API key configured" -ForegroundColor Green
    }
    
    if ($content -match 'supersecret') {
        $warnings += ".dev.vars: Using default webhook secret"
        Write-Host "  ⚠ Using default webhook secret" -ForegroundColor Yellow
    }
} else {
    $warnings += ".dev.vars not found (needed for local development)"
    Write-Host "  ⚠ .dev.vars not found" -ForegroundColor Yellow
}

# 7. Check dist folder
Write-Host "Checking build output..." -ForegroundColor Yellow
$distPath = Join-Path $PSScriptRoot "dist"
if (Test-Path $distPath) {
    $workerPath = Join-Path $distPath "worker.js"
    if (Test-Path $workerPath) {
        Write-Host "  ✓ dist/worker.js exists" -ForegroundColor Green
    } else {
        $warnings += "Build not complete. Run: npm run build"
        Write-Host "  ⚠ dist/worker.js not found" -ForegroundColor Yellow
    }
} else {
    $warnings += "Not built yet. Run: npm run build"
    Write-Host "  ⚠ dist folder not found" -ForegroundColor Yellow
}

# Summary
Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Summary" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

if ($issues.Count -eq 0 -and $warnings.Count -eq 0) {
    Write-Host "  ✓ All checks passed!" -ForegroundColor Green
    Write-Host "  Ready to run: npm run dev" -ForegroundColor Green
} else {
    if ($issues.Count -gt 0) {
        Write-Host "  Errors ($($issues.Count)):" -ForegroundColor Red
        foreach ($issue in $issues) {
            Write-Host "    ✗ $issue" -ForegroundColor Red
        }
    }
    
    if ($warnings.Count -gt 0) {
        Write-Host "  Warnings ($($warnings.Count)):" -ForegroundColor Yellow
        foreach ($warning in $warnings) {
            Write-Host "    ⚠ $warning" -ForegroundColor Yellow
        }
    }
}

Write-Host ""

# Return exit code
if ($issues.Count -gt 0) {
    exit 1
} else {
    exit 0
}
