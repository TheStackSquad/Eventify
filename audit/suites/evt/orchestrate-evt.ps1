# audit/suites/evt/orchestrate-evt.ps1
<#
.SYNOPSIS
  EVT suite orchestrator (events and tickets lifecycle). Started by audit\runner\run-events.ps1, which holds the run lock and
  always rebuilds the rig image. This script only orchestrates; the logic lives in:
    audit\error\error-helpers.ps1       Invoke-Step
    audit\matrix\helpers.ps1, setup.ps1 read-only: HTTP, SQL, recording, rig setup
    audit\suites\evt\evt-helpers.ps1    safety, accounts, sessions, request builders, database lookups, milestone gating
    audit\suites\evt\checks-*.ps1       the checks (EVT-0: schema and create)
    audit\suites\evt\hints-evt.ps1, waivers-evt.ps1, report-evt.ps1
  Exit codes: 0 all good, 1 a check failed, 2 a step failed.
#>
[CmdletBinding()]
param(
    [ValidateSet('rig')][string]$Mode = 'rig',
    [string]$ComposeFile = 'audit/docker/docker-compose.loadtest.yml',
    [string]$LoginPath = '/auth/login',
    [string]$CsrfCookie = 'csrf_token',
    [string]$CsrfHeader = 'X-CSRF-Token',
    [switch]$SetupOnly, [switch]$Reset, [switch]$StartRig, [switch]$ApplyMigrations, [switch]$ReuseBackend,
    [switch]$Manual, [int]$Burst = 0
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = $PSScriptRoot
while (-not (Test-Path -LiteralPath (Join-Path $RepoRoot 'backend'))) {
    $parent = Split-Path -Parent $RepoRoot
    if ((-not $parent) -or ($parent -eq $RepoRoot)) { Write-Host "Could not find the repo root above $PSScriptRoot" -ForegroundColor Red; exit 2 }
    $RepoRoot = $parent
}
$AuditDir = Join-Path $RepoRoot 'audit'; $BackendDir = Join-Path $RepoRoot 'backend'; $ResultsDir = Join-Path $AuditDir 'results'
$Rig = $true
$Port = 8081; if ($env:BACKEND_PORT -match '^\d+$') { $Port = [int]$env:BACKEND_PORT }
$NgrokDomain = [string]$env:NGROK_DOMAIN

# Defined up front: the shared helpers read these and strict mode rejects undefined variables.
$Price = @{}; $Results = New-Object System.Collections.Generic.List[object]; $Started = @(); $KeepTmp = $false
$RigPorts = @(); $ComposePath = ''; $RigFrontendUrl = $true
$RunInfo = @{ BackendReused = $false; Tunnel = ''; Manual = $false; PaystackMode = 'not used by the EVT suite'; StubBase = ''; WorkerInterval = '' }
$Ctx = @{ A = $null; B = $null; AId = ''; BId = '' }
$Tmp = Join-Path ([IO.Path]::GetTempPath()) ('eventify-evt-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $Tmp | Out-Null

$HelperFiles = @('error\error-helpers.ps1', 'matrix\helpers.ps1', 'matrix\setup.ps1',
    'suites\evt\evt-helpers.ps1', 'suites\evt\evt-update-helpers.ps1', 'suites\evt\checks-schema.ps1', 'suites\evt\checks-create.ps1',
    'suites\evt\checks-update.ps1', 'suites\evt\checks-update-m2.ps1', 'suites\evt\checks-version.ps1', 'suites\evt\checks-authz.ps1', 'suites\evt\checks-delete.ps1',
    'suites\evt\hints-evt.ps1', 'suites\evt\waivers-evt.ps1', 'suites\evt\report-evt.ps1')
foreach ($file in $HelperFiles) {
    $path = Join-Path $AuditDir $file
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "Missing helper file: $path" -ForegroundColor Red; Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue; exit 2 }
    . $path
}
Set-Endpoints
$CheckCrashSolution = 'The check could not run (a crash, not a failed test). Usually the database or the backend became unreachable mid-run: confirm both are still up, then re-run.'

$exitCode = 0
try {
    Write-Host '=== Setup (EVT, rig mode) ===' -ForegroundColor Cyan
    Invoke-Step -Name 'Reading rig settings from the compose file' -Detailed -Action { Get-RigConfig; Set-Endpoints } -Solution "Check -ComposeFile, that Docker is running, and that the compose file defines services named db and backend."
    Invoke-Step -Name 'Validating required environment variables and safety rules' -Action { Assert-EvtSafety } -Solution 'Set AUDIT_VENDOR_EMAIL/PASSWORD and AUDIT_VENDOR2_EMAIL/PASSWORD in audit\docker\.env (two organizer accounts).'
    Invoke-Step -Name 'Checking required tools are on PATH' -Action {
        foreach ($tool in @('psql', 'curl.exe', 'git', 'docker')) { if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Stop-Setup "$tool is not on PATH" } }
    } -Solution 'Install the missing tool, then open a NEW terminal.'
    Invoke-Step -Name 'Starting the rig and waiting for its database' -Detailed -Action { Start-RigStack } -Solution 'Start Docker Desktop, then re-run. To see why the database is not up: docker compose -f <compose file> logs db'
    Invoke-Step -Name 'Checking database migrations' -Detailed -Action { Confirm-Migrations } -Solution 'Re-run (the launcher applies migrations), or recreate the rig volume.'
    Invoke-Step -Name 'Waiting for the rig backend' -Detailed -Action { Wait-Backend } -Solution 'docker compose -f <compose file> logs backend'
    Invoke-Step -Name 'Reading the suite milestone' -Action { Initialize-EvtMilestone } -Solution 'Fix Milestone in audit\suites\evt\suite.psd1 (M0 to M5).'
    Invoke-Step -Name 'Checking the backend is reachable' -Detailed -Action { Test-EvtBackendReachable $Ctx } -Solution 'docker compose -f <compose file> logs backend'
    Invoke-Step -Name 'Making sure the audit accounts exist' -Detailed -Action { Confirm-EvtAccounts } -Solution 'Run the shared seeder by hand: pwsh audit/runner/run-matrix.ps1 -Mode rig -Up, then re-run.'
    Invoke-Step -Name 'Opening the two organizer sessions' -Detailed -Action { New-EvtSessions $Ctx } -Solution "Check -LoginPath ($LoginPath), the audit account passwords, and the CSRF cookie and header names."

    if ($SetupOnly) { Write-Host "`nSetup OK: environment, backend and both organizer sessions work. Run again without -SetupOnly." -ForegroundColor Green }
    else {
        Write-Host "`n=== EVT checks (suite milestone $($script:EvtMilestone)) ===" -ForegroundColor Cyan
        Invoke-Step -Name 'Starting from clean EVT data' -Action { Reset-EvtState } -Solution 'Check the output of audit\sql\evt_reset.sql above.'
        Invoke-Step -Name 'Schema (EVT-S)' -Detailed -Action { Test-EvtSchema $Ctx } -Solution $CheckCrashSolution
        Invoke-Step -Name 'Create (EVT-C)' -Detailed -Action { Test-EvtCreate $Ctx } -Solution $CheckCrashSolution
        Invoke-Step -Name 'Update (EVT-U)' -Detailed -Action { Test-EvtUpdate $Ctx } -Solution $CheckCrashSolution
        Invoke-Step -Name 'Update, more (EVT-U)' -Detailed -Action { Test-EvtUpdateM2 $Ctx } -Solution $CheckCrashSolution
        Invoke-Step -Name 'Version and concurrency (EVT-V)' -Detailed -Action { Test-EvtVersion $Ctx } -Solution $CheckCrashSolution
        Invoke-Step -Name 'Authorization (EVT-A)' -Detailed -Action { Test-EvtAuthz $Ctx } -Solution $CheckCrashSolution
        Invoke-Step -Name 'Delete (EVT-D)' -Detailed -Action { Test-EvtDelete $Ctx } -Solution $CheckCrashSolution
        if ($script:EvtRateWaits -gt 0) { Add-Result 'EVT-A5' 'the rate limiter delayed the run' 'no 429' ("{0} wait(s) of 15 s" -f $script:EvtRateWaits) 'INFO' 'Checks waited out 429 answers on event writes.' }
    }
}
catch {
    if (-not $script:StepFailureReported) { Write-Host ("`n" + $_.Exception.Message) -ForegroundColor Red }
    $exitCode = 2; $KeepTmp = $true
}
finally {
    if (@($Results | Where-Object { $_.Outcome -eq 'FAIL' }).Count -gt 0) { $KeepTmp = $true }
    foreach ($p in $Started) { try { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } } catch { } }
    if ((-not $KeepTmp) -and (Test-Path $Tmp)) { Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue }
    elseif (Test-Path $Tmp) { Write-Host "Logs kept in $Tmp" -ForegroundColor DarkGray }
}

if (-not $SetupOnly) { Invoke-EvtWaivers }
if ((-not $SetupOnly) -and ($Results.Count -gt 0)) { Write-EvtReport }
$failed = @($Results | Where-Object { $_.Outcome -eq 'FAIL' }).Count
$counts = $Results | Group-Object Outcome | ForEach-Object { "$($_.Name)=$($_.Count)" }
Write-Host ("`nSummary: " + ($counts -join '   ')) -ForegroundColor Cyan
if (($exitCode -eq 0) -and ($failed -gt 0)) { $exitCode = 1 }
exit $exitCode
