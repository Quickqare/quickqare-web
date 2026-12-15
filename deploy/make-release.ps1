<#
.SYNOPSIS
  One command on your PC: build the QuickQare website, validate it, package it, and print the server commands.

.DESCRIPTION
  Runs from anywhere:
      powershell -ExecutionPolicy Bypass -File C:\Users\sk296\web\deploy\make-release.ps1 -Reason "what changed"
  Add -Upload to also copy the package to the server (you type the SSH password/passphrase yourself).

  What it does, in order (any failure stops it and leaves the server untouched):
    1. strict build against the live API (npm run build:ci)       -> stops on any API/content problem
    2. verify:seo checks on the built site
    3. release manifest (.release.json) with a new release id
    4. package to a .tar.gz + SHA-256
    5. prints the exact commands to paste on the server (prepare / unpack / activate / health check / rollback)

  It never connects to the server unless you pass -Upload, and it never changes anything on the server by itself.
#>
param(
  [string]$Reason = "update",
  [string]$Label = "update",
  [switch]$Upload,
  [string]$Server = "root@YOUR_SERVER_IP",
  [string]$ApiBase = "https://api.quickqare.in"
)

$ErrorActionPreference = "Stop"

function Fail([string]$msg) { Write-Host ""; Write-Host "STOPPED: $msg" -ForegroundColor Red; Write-Host "Nothing was changed on the server." -ForegroundColor Yellow; exit 1 }
function Step([string]$msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }
function Check([string]$what) { if ($LASTEXITCODE -ne 0) { Fail "$what failed (exit code $LASTEXITCODE)" } }

# The repo root is the folder above deploy\
$repo = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $repo "package.json"))) { Fail "cannot find the web project at $repo" }
Set-Location $repo

foreach ($tool in @("node", "npm", "git", "tar")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Fail "'$tool' was not found on this PC" }
}

# Release id: UTC time + a short label. Letters, digits, dot, dash, underscore only (the server script enforces this).
$cleanLabel = ($Label -replace "[^A-Za-z0-9._-]", "-").Trim("-")
if ($cleanLabel.Length -lt 1) { $cleanLabel = "update" }
$ID = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss") + "-" + $cleanLabel
if ($ID -notmatch "^[A-Za-z0-9][A-Za-z0-9._-]{5,79}$") { Fail "release id '$ID' is not valid" }

$sha = (git rev-parse --short HEAD).Trim()
$dirty = (git status --porcelain)
$shaLabel = $sha
if ($dirty) {
  $shaLabel = "$sha-dirty"
  Write-Host "Note: there are uncommitted changes; this release is labelled $shaLabel." -ForegroundColor Yellow
}

Step "1/4  Strict build against $ApiBase  (about 30 seconds)"
$env:VITE_API_BASE_URL = $ApiBase
$env:SEO_STRICT = "1"
if (Test-Path "dist") { Remove-Item -Recurse -Force "dist" }
if (Test-Path "dist-ssr") { Remove-Item -Recurse -Force "dist-ssr" }
& npm run build:ci
Check "the build"
if (-not (Test-Path "dist\index.html")) { Fail "the build produced no dist\index.html" }
$indexHtml = Get-Content "dist\index.html" -Raw
if ($indexHtml -notmatch 'data-prerendered="true"') { Fail "dist\index.html is not the prerendered page" }
if ($indexHtml -notmatch 'rel="canonical" href="https://quickqare.in/"') { Fail "dist\index.html has no canonical for https://quickqare.in/" }
# The API address must be baked in, otherwise login and bookings would call /api on quickqare.in and fail.
$bundles = Get-ChildItem "dist\assets" -Filter "*.js" | Select-String -Pattern ([regex]::Escape($ApiBase)) -List
if (-not $bundles) { Fail "the built JavaScript does not contain $ApiBase (VITE_API_BASE_URL was not applied)" }

Step "2/4  SEO and structure checks"
& npm run verify:seo
Check "verify:seo"

Step "3/4  Release manifest"
& node scripts/release-manifest.mjs --dir dist --id $ID --sha $shaLabel --reason $Reason
Check "release manifest"

Step "4/4  Package"
$outDir = Join-Path $env:USERPROFILE "quickqare-releases"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$pkg = Join-Path $outDir "$ID.tar.gz"
& tar -czf $pkg -C dist .
Check "packaging"
$hash = (Get-FileHash -Algorithm SHA256 $pkg).Hash.ToLower()
$mb = [math]::Round((Get-Item $pkg).Length / 1MB, 1)

if ($Upload) {
  Step "Upload to $Server  (enter your SSH password/passphrase when asked)"
  & scp $pkg "${Server}:/root/"
  Check "upload"
}

Write-Host ""
Write-Host "READY: release $ID  ($mb MB)" -ForegroundColor Green
Write-Host "Package: $pkg"
Write-Host "SHA-256: $hash"
Write-Host ""
if (-not $Upload) {
  Write-Host "--- A. On this PC: copy it to the server (you type the password yourself)" -ForegroundColor Cyan
  Write-Host "scp `"$pkg`" ${Server}:/root/"
  Write-Host ""
}
Write-Host "--- B. On the server: check the file arrived intact (must print the SHA-256 above)" -ForegroundColor Cyan
Write-Host "sha256sum /root/$ID.tar.gz"
Write-Host ""
Write-Host "--- C. On the server: stage, switch, health check" -ForegroundColor Cyan
Write-Host "W=/var/www/quickqare-web; ID=$ID"
Write-Host "WEB_ROOT=`$W `$W/bin/web-release.sh prepare `$ID"
Write-Host "tar xzf /root/`$ID.tar.gz --no-same-owner -C `$W/releases/`$ID.incoming"
Write-Host "chmod -R u=rwX,go=rX `$W/releases/`$ID.incoming"
Write-Host "WEB_ROOT=`$W `$W/bin/web-release.sh activate `$ID && bash `$W/bin/web-healthcheck.sh https://quickqare.in"
Write-Host ""
Write-Host "--- D. If anything looks wrong: go back to the previous version (about 1 second)" -ForegroundColor Cyan
Write-Host "WEB_ROOT=/var/www/quickqare-web /var/www/quickqare-web/bin/web-release.sh rollback"
Write-Host ""
