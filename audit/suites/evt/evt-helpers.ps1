# audit/suites/evt/evt-helpers.ps1
# EVT helpers. Dot-sourced by orchestrate-evt.ps1 AFTER matrix\helpers.ps1 and matrix\setup.ps1 (read-only use of:
# Check, Add-Result, Invoke-Http, Invoke-Sql, Invoke-NativeCapture, Get-SqlLiteral, Assert-Guid, Get-CookieValue,
# New-Session, Stop-Setup, Get-Prop). Nothing here edits them.

$script:EvtMilestone = 'M1'
$script:EvtMilestoneRank = @{ M0 = 0; M1 = 1; M2 = 2; M3 = 3; M4 = 4; M5 = 5 }
$script:EvtRateWaits = 0
$script:EvtScope = "e.event_title LIKE 'AUDIT-EVT%'"

function Initialize-EvtMilestone {
    $m = [string](Import-PowerShellDataFile (Join-Path $AuditDir 'suites\evt\suite.psd1')).Milestone
    if (-not $script:EvtMilestoneRank.ContainsKey($m)) { Stop-Setup "suite.psd1 Milestone '$m' is not one of M0 to M5" }
    $script:EvtMilestone = $m
}

# A check for behaviour the contract promises at $Milestone. Passing is always PASS. Failing is a FAIL once the suite's
# current milestone has reached $Milestone, and an INFO ("planned") before that, so the baseline shows today's behaviour
# without failing the run for work that is not due yet.
function Check-EvtGap([string]$Id, [string]$Name, [string]$Expected, [string]$Actual, [bool]$Ok, [string]$Milestone, [string]$Finding) {
    if ($Ok) { Check $Id $Name $Expected $Actual $true; return }
    if ($script:EvtMilestoneRank[$Milestone] -gt $script:EvtMilestoneRank[$script:EvtMilestone]) {
        Add-Result $Id $Name $Expected $Actual 'INFO' ("planned for $Milestone ($Finding): not built yet, so this is today's behaviour")
    }
    else { Check $Id $Name $Expected $Actual $false "known finding $Finding (due $Milestone)" }
}

function Assert-EvtSafety {
    foreach ($v in 'PAYSTACK_SECRET_KEY', 'AUDIT_DB_URL', 'AUDIT_VENDOR_EMAIL', 'AUDIT_VENDOR_PASSWORD', 'AUDIT_VENDOR2_EMAIL', 'AUDIT_VENDOR2_PASSWORD') {
        if (-not [Environment]::GetEnvironmentVariable($v)) { Stop-Setup "environment variable $v is not set (the EVT suite needs two organizer accounts)" }
    }
    if ($env:AUDIT_DB_URL -notmatch '@(localhost|127\.0\.0\.1)[:/]') { Stop-Setup 'the database must be on localhost' }
    if ($env:AUDIT_DB_URL -notmatch '/[^/?]*(loadtest|audit|test)[^/?]*(\?|$)') { Stop-Setup 'the database name must contain loadtest, audit or test' }
}

function Invoke-EvtSqlFile([string]$File) {
    if (-not (Test-Path -LiteralPath $File)) { throw "SQL file not found: $File" }
    $r = Invoke-NativeCapture 'psql' @($env:AUDIT_DB_URL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', $File)
    if ($r.ExitCode -ne 0) { throw "psql failed for $File : $($r.Output)" }
}

function Get-EvtUserId([string]$Email) {
    Invoke-Sql ("SELECT id FROM users WHERE lower(email) = lower({0}) LIMIT 1" -f (Get-SqlLiteral $Email))
}

function Reset-EvtState { Invoke-EvtSqlFile (Join-Path $AuditDir 'sql\evt_reset.sql') }

# The two organizer accounts are the shared audit accounts. Missing accounts are created by the shared (idempotent) seeder.
function Confirm-EvtAccounts {
    $missing = @()
    foreach ($e in @($env:AUDIT_VENDOR_EMAIL, $env:AUDIT_VENDOR2_EMAIL)) { if ($e -and -not (Get-EvtUserId $e)) { $missing += $e } }
    if ($missing.Count -eq 0) { return }
    $seed = Join-Path $AuditDir 'runner\seed-vendors-api.ps1'
    if (-not (Test-Path -LiteralPath $seed)) { Stop-Setup "audit accounts missing ($($missing -join ', ')) and $seed was not found to create them" }
    Write-Host "  missing from this database: $($missing -join ', '). Running the shared vendor seeder (idempotent)..." -ForegroundColor Yellow
    & $seed -BaseUrl "http://localhost:$Port" -CsrfCookie $CsrfCookie -CsrfHeader $CsrfHeader
    $still = @(); foreach ($e in $missing) { if (-not (Get-EvtUserId $e)) { $still += $e } }
    if ($still.Count) { Stop-Setup "the vendor seeder ran but these accounts are still missing: $($still -join ', ')" }
    Add-Result 'EVT-A0' 'audit accounts were missing and have been created' 'accounts exist' ($missing -join ', ') 'INFO' 'The rig database had been rebuilt.'
}

function Test-EvtBackendReachable($Ctx) {
    $r = Invoke-Http -Method GET -Url "$PublicBase/health"
    Check 'EVT-A1' 'rig backend reachable' '200 on /health' "$($r.Status)" ($r.Status -eq 200)
    if ($r.Status -ne 200) { Stop-Setup "the backend is not reachable at $PublicBase (HTTP $($r.Status))" }
}

function New-EvtSessions($Ctx) {
    $Ctx.A = New-Session $env:AUDIT_VENDOR_EMAIL $env:AUDIT_VENDOR_PASSWORD 'organizerA'
    $Ctx.B = New-Session $env:AUDIT_VENDOR2_EMAIL $env:AUDIT_VENDOR2_PASSWORD 'organizerB'
    $meA = Invoke-Http -Method GET -Url "$BaseUrl/auth/me" -Jar $Ctx.A.Jar
    $meB = Invoke-Http -Method GET -Url "$BaseUrl/auth/me" -Jar $Ctx.B.Jar
    Check 'EVT-A2' 'organizer A session works' '200 on /auth/me' "$($meA.Status)" ($meA.Status -eq 200)
    Check 'EVT-A3' 'organizer B session works' '200 on /auth/me' "$($meB.Status)" ($meB.Status -eq 200)
    if (($meA.Status -ne 200) -or ($meB.Status -ne 200)) { Stop-Setup 'an organizer session is not accepted by /auth/me' }
    $Ctx.AId = Get-EvtUserId $env:AUDIT_VENDOR_EMAIL
    $Ctx.BId = Get-EvtUserId $env:AUDIT_VENDOR2_EMAIL
    Check 'EVT-A4' 'the two organizers are different users' 'two distinct ids' $(if ($Ctx.AId -ne $Ctx.BId) { 'distinct' } else { 'same user' }) ($Ctx.AId -ne $Ctx.BId)
}

# ---------------------------------------------------------------- HTTP

function Invoke-EvtApi($Session, [string]$Method, [string]$Path, [string]$Body = $null, [switch]$NoCsrf, [hashtable]$Headers = @{}) {
    $h = @{}
    foreach ($k in $Headers.Keys) { $h[$k] = $Headers[$k] }
    $jar = ''
    if ($Session) {
        $jar = $Session.Jar
        if ($Session.Csrf -and (-not $NoCsrf) -and ($Method -ne 'GET')) { $h[$CsrfHeader] = $Session.Csrf }
    }
    Invoke-Http -Method $Method -Url "$BaseUrl$Path" -Jar $jar -Headers $h -Body $Body
}

# A 429 comes from the rate limiter, not from the code under test: wait it out.
function Invoke-EvtWrite($Session, [string]$Method, [string]$Path, [string]$Body, [hashtable]$Headers = @{}, [switch]$NoCsrf) {
    for ($i = 0; $i -le 6; $i++) {
        $r = Invoke-EvtApi $Session $Method $Path $Body -Headers $Headers -NoCsrf:$NoCsrf
        if ($r.Status -ne 429) { return $r }
        $script:EvtRateWaits++
        Write-Host '       rate limited (429); waiting 15 s' -ForegroundColor DarkGray
        Start-Sleep -Seconds 15
    }
    $r
}

# ---------------------------------------------------------------- request builders (today's create shape; the contract shape arrives at M2)

function Get-EvtInstant([int]$DaysAhead, [int]$Hour = 18) {
    $d = (Get-Date).ToUniversalTime().Date.AddDays($DaysAhead)
    '{0:yyyy-MM-dd}T{1:00}:00:00+01:00' -f $d, $Hour
}
function Get-EvtUtc([int]$DaysAhead, [int]$HourUtc) { '{0:yyyy-MM-dd}T{1:00}:00:00' -f (Get-Date).ToUniversalTime().Date.AddDays($DaysAhead), $HourUtc }
function New-EvtTitle([string]$Label) { 'AUDIT-EVT {0} {1}' -f $Label, [guid]::NewGuid().ToString('N').Substring(0, 8) }
function New-EvtTier([string]$Name, $Price, [int]$Qty, [string]$Description = '') {
    $t = [ordered]@{ tierName = $Name; price = $Price; quantity = $Qty }
    if ($Description) { $t['description'] = $Description }
    $t
}

# Body for POST /api/events/create. -Over replaces or adds top-level fields; -Remove deletes fields; -Tiers replaces the tiers.
function New-EvtBody([hashtable]$Over = @{}, [string[]]$Remove = @(), $Tiers = $null, [string]$Label = 'event') {
    if ($null -eq $Tiers) { $Tiers = @((New-EvtTier 'General Admission' 7500 100 'Standard entry'), (New-EvtTier 'Early Bird' 7000 50)) }
    $b = [ordered]@{
        eventTitle       = (New-EvtTitle $Label)
        eventDescription = 'Created by the EVT audit suite.'
        category         = 'Entertainment'
        eventType        = 'physical'
        eventImage       = 'https://example.com/evt.jpg'
        venueName        = 'Audit Venue'
        venueAddress     = '1 Audit Road'
        city             = 'Lagos'
        state            = 'Lagos'
        country          = 'Nigeria'
        startDate        = (Get-EvtInstant 30 18)
        endDate          = (Get-EvtInstant 31 1)
        tags             = @('audit')
        ticketTiers      = @($Tiers)
    }
    foreach ($k in $Over.Keys) { $b[$k] = $Over[$k] }
    foreach ($k in $Remove) { $b.Remove($k) }
    $b | ConvertTo-Json -Depth 6 -Compress
}

# ---------------------------------------------------------------- what the database says

function Get-EvtEvent([string]$Id) {
    Assert-Guid $Id 'event id'
    $row = Invoke-Sql "SELECT e.organizer_id::text || '|' || e.event_title || '|' || coalesce(e.event_slug, '') || '|' || e.is_deleted::text || '|' || to_char(e.start_date AT TIME ZONE 'UTC', 'YYYY-MM-DD`"T`"HH24:MI:SS') || '|' || e.id::text FROM events e WHERE e.id = '$Id'"
    if (-not $row) { return $null }
    $p = $row -split '\|'
    [pscustomobject]@{ OrganizerId = $p[0]; Title = $p[1]; Slug = $p[2]; IsDeleted = ($p[3] -eq 'true'); StartUtc = $p[4]; Id = $p[5] }
}

function Get-EvtTiers([string]$EventId) {
    Assert-Guid $EventId 'event id'
    $rows = Invoke-Sql "SELECT name || '|' || price_kobo || '|' || capacity || '|' || sold || '|' || available FROM ticket_tiers WHERE event_id = '$EventId' ORDER BY name"
    $out = @()
    foreach ($line in ($rows -split "`n")) {
        if ($line.Trim()) {
            $p = $line.Trim() -split '\|'
            $out += [pscustomobject]@{ Name = $p[0]; PriceKobo = [int64]$p[1]; Capacity = [int]$p[2]; Sold = [int]$p[3]; Available = [int]$p[4] }
        }
    }
    $out
}

# Events and tiers owned by the suite: the "nothing was written" yardstick.
function Get-EvtSnapshot {
    [pscustomobject]@{
        Events = [int](Invoke-Sql "SELECT count(*) FROM events e WHERE $($script:EvtScope)")
        Tiers  = [int](Invoke-Sql "SELECT count(*) FROM ticket_tiers t JOIN events e ON e.id = t.event_id WHERE $($script:EvtScope)")
    }
}

function Get-EvtInvariantViolations {
    $q = [ordered]@{
        'I1 stock'  = "SELECT t.name || ': sold=' || t.sold || ' available=' || t.available || ' capacity=' || t.capacity FROM ticket_tiers t JOIN events e ON e.id = t.event_id WHERE $($script:EvtScope) AND t.available <> t.capacity - t.sold"
        'I2 tiers'  = "SELECT e.event_title || ': an event with no ticket tier' FROM events e WHERE $($script:EvtScope) AND NOT EXISTS (SELECT 1 FROM ticket_tiers t WHERE t.event_id = e.id)"
        'I3 owner'  = "SELECT e.event_title || ': organizer is not an existing user' FROM events e WHERE $($script:EvtScope) AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = e.organizer_id)"
    }
    $found = New-Object System.Collections.Generic.List[string]
    foreach ($key in $q.Keys) {
        foreach ($line in ((Invoke-Sql $q[$key]) -split "`n")) { if ($line.Trim()) { $found.Add("$key  $($line.Trim())") } }
    }
    $found.ToArray()
}

function Test-EvtInvariants([string]$Id, [string]$Name) {
    $v = @(Get-EvtInvariantViolations)
    $actual = 'none'; $note = ''
    if ($v.Count) { $actual = "$($v.Count) violation(s)"; $note = (($v | Select-Object -First 3) -join ' ; ') }
    Check $Id $Name 'no violations' $actual ($v.Count -eq 0) $note
}

# Sends $Body to create and asserts: rejected (4xx, or the exact -Status) and nothing written (no event, no tier).
function Test-EvtRejected([string]$Id, [string]$Name, $Session, [string]$Body, [string]$Milestone = 'M0', [string]$Finding = '', [hashtable]$Headers = @{}) {
    $s0 = Get-EvtSnapshot
    $r = Invoke-EvtWrite $Session 'POST' '/api/events/create' $Body $Headers
    $s1 = Get-EvtSnapshot
    $ok = ((($r.Status -ge 400) -and ($r.Status -lt 500)) -and ($s1.Events -eq $s0.Events) -and ($s1.Tiers -eq $s0.Tiers))
    $actual = "{0}, +{1} events, +{2} tiers" -f $r.Status, ($s1.Events - $s0.Events), ($s1.Tiers - $s0.Tiers)
    if ($Finding) { Check-EvtGap $Id $Name '4xx and nothing written' $actual $ok $Milestone $Finding }
    else { Check $Id $Name '4xx and nothing written' $actual $ok }
    $r
}
