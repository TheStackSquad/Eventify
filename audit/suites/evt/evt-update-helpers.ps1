# audit/suites/evt/evt-update-helpers.ps1
# Helpers for the update, authorization and delete checks (EVT-U, EVT-A, EVT-D). Loaded after evt-helpers.ps1.
# The update payload is built from the owner read, so the tier JSON keys are the server's own (models.TicketTier is used for both).

$script:EvtUpdateVerb = 'PUT'
$script:EvtDescCol = $null

function Get-EvtDescCol {
    if (-not $script:EvtDescCol) {
        $c = Invoke-Sql "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name IN ('event_description', 'description') ORDER BY (column_name = 'event_description') DESC LIMIT 1"
        if (-not $c) { throw 'the events table has no description column' }
        $script:EvtDescCol = $c
    }
    $script:EvtDescCol
}

# Everything an update could change, as one string. Two equal strings mean "nothing changed".
function Get-EvtFullState([string]$Id) {
    Assert-Guid $Id 'event id'
    $d = Get-EvtDescCol
    Invoke-Sql ("SELECT coalesce(e.event_title, '') || '|' || coalesce(e.$d, '') || '|' || e.start_date::text || '|' || e.end_date::text || '|' || e.is_deleted::text || '|' || coalesce(e.event_slug, '') || '|' || coalesce((SELECT string_agg(t.name || ':' || t.price_kobo || ':' || t.capacity || ':' || t.sold || ':' || t.available, ',' ORDER BY t.name) FROM ticket_tiers t WHERE t.event_id = e.id), '') FROM events e WHERE e.id = '$Id'")
}
# parts: 0 title, 1 description, 2 start, 3 end, 4 deleted, 5 slug, 6 tiers
function Get-EvtStatePart([string]$State, [int]$Index) { ($State -split '\|')[$Index] }

function Get-EvtTierIdByName([string]$EventId, [string]$Name) {
    Assert-Guid $EventId 'event id'
    Invoke-Sql ("SELECT id FROM ticket_tiers WHERE event_id = '$EventId' AND name = {0} LIMIT 1" -f (Get-SqlLiteral $Name))
}
function Get-EvtTierRow([string]$TierId) {
    Assert-Guid $TierId 'tier id'
    $row = Invoke-Sql "SELECT name || '|' || price_kobo || '|' || capacity || '|' || sold || '|' || available FROM ticket_tiers WHERE id = '$TierId'"
    if (-not $row) { return $null }
    $p = $row -split '\|'
    [pscustomobject]@{ Name = $p[0]; PriceKobo = [int64]$p[1]; Capacity = [int]$p[2]; Sold = [int]$p[3]; Available = [int]$p[4] }
}
# A sale (or a reserved order) as the tier counters show it. The order API is exercised by the ORD suite; here only the counters matter.
function Set-EvtTierSold([string]$TierId, [int]$Sold) {
    Assert-Guid $TierId 'tier id'
    $null = Invoke-Sql "UPDATE ticket_tiers SET sold = $Sold, available = capacity - $Sold WHERE id = '$TierId'"
}

function Get-EvtOwnerEvent($Session, [string]$Id) {
    $r = Invoke-EvtApi $Session 'GET' "/api/events/$Id"
    if ($r.Status -eq 200) { $r.Json } else { $null }
}

function Get-EvtTierKeys($Tier) {
    $names = @($Tier.PSObject.Properties.Name)
    $pick = { param($c) foreach ($x in $c) { if ($names -contains $x) { return $x } }; return $null }
    [pscustomobject]@{
        Id = (& $pick @('id', 'ID', 'tierId')); Name = (& $pick @('name', 'tierName')); Description = (& $pick @('description'))
        Price = (& $pick @('price')); Capacity = (& $pick @('capacity', 'quantity', 'totalStock'))
        Sold = (& $pick @('sold', 'soldCount')); Available = (& $pick @('available', 'availableCount'))
    }
}

# One tier object for the update body, copied from the owner read. -Over uses logical keys: Name, Description, Price, Capacity, Sold, Available.
function New-EvtTierPayload($Tier, $Keys, [hashtable]$Over = @{}, [switch]$NoId) {
    $fallback = @{ Name = 'name'; Description = 'description'; Price = 'price'; Capacity = 'capacity'; Sold = 'sold'; Available = 'available' }
    $o = [ordered]@{}
    if ($Keys.Id -and (-not $NoId)) { $o[$Keys.Id] = (Get-Prop $Tier $Keys.Id) }
    foreach ($p in 'Name', 'Description', 'Price', 'Capacity', 'Sold', 'Available') {
        $k = $Keys.$p
        if ($k) { $o[$k] = (Get-Prop $Tier $k) }
    }
    foreach ($p in $Over.Keys) {
        $k = $Keys.$p; if (-not $k) { $k = $fallback[$p] }
        $o[$k] = $Over[$p]
    }
    $o
}

# The full desired tier list for an event: every current tier, with -Mods (name -> Over hashtable), without -Drop (names), plus -Extra objects.
function Get-EvtTierSet($Session, [string]$EventId, $Keys, [hashtable]$Mods = @{}, [string[]]$Drop = @(), $Extra = @()) {
    $ev = Get-EvtOwnerEvent $Session $EventId
    $out = @()
    foreach ($t in @(Get-Prop $ev 'tickets')) {
        if (-not $t) { continue }
        $n = [string](Get-Prop $t $Keys.Name)
        if ($Drop -contains $n) { continue }
        $over = @{}; if ($Mods.ContainsKey($n)) { $over = $Mods[$n] }
        $out += , (New-EvtTierPayload $t $Keys $over)
    }
    foreach ($x in $Extra) { $out += , $x }
    , $out
}

function New-EvtUpdateBody([hashtable]$Fields = @{}, $Tiers = $null) {
    $b = [ordered]@{}
    foreach ($k in $Fields.Keys) { $b[$k] = $Fields[$k] }
    if ($null -ne $Tiers) { $b['tickets'] = @($Tiers) }
    $b | ConvertTo-Json -Depth 6 -Compress
}

function Invoke-EvtUpdate($Session, [string]$EventId, [string]$Body, [hashtable]$Headers = @{}, [switch]$NoCsrf) {
    Invoke-EvtWrite $Session $script:EvtUpdateVerb "/api/events/$EventId" $Body $Headers -NoCsrf:$NoCsrf
}
function Invoke-EvtDelete($Session, [string]$EventId) { Invoke-EvtWrite $Session 'DELETE' "/api/events/$EventId" $null }

# A fresh event for one group of checks (default tiers: General Admission 7500 x100, Early Bird 7000 x50).
function New-EvtFixture($Session, [string]$Label, $Tiers = $null) {
    $title = New-EvtTitle $Label
    $r = Invoke-EvtWrite $Session 'POST' '/api/events/create' (New-EvtBody -Over @{ eventTitle = $title } -Tiers $Tiers)
    $id = [string](Get-Prop $r.Json 'data.eventId')
    if (-not $id) { return $null }
    [pscustomobject]@{ Id = $id; Title = $title }
}

# Prepare one fixture: the event, the discovered tier keys, and the ids of the two default tiers.
function Initialize-EvtFixture($Session, [string]$Label) {
    $fx = New-EvtFixture $Session $Label
    if (-not $fx) { return $null }
    $ev = Get-EvtOwnerEvent $Session $fx.Id
    $tiers = @(@(Get-Prop $ev 'tickets') | Where-Object { $_ })
    if ($tiers.Count -eq 0) { return $null }
    $fx | Add-Member -NotePropertyName Keys -NotePropertyValue (Get-EvtTierKeys $tiers[0]) -PassThru |
        Add-Member -NotePropertyName GaId -NotePropertyValue (Get-EvtTierIdByName $fx.Id 'General Admission') -PassThru |
        Add-Member -NotePropertyName EbId -NotePropertyValue (Get-EvtTierIdByName $fx.Id 'Early Bird') -PassThru
}

# "The request was refused and nothing changed" as one pair of results: the state check is a hard gate now, the status check follows the milestone.
function Test-EvtRefusedUnchanged([string]$Id, [string]$Name, $Response, [string]$Before, [string]$EventId, [int]$WantStatus, [string]$Milestone, [string]$Finding) {
    $after = Get-EvtFullState $EventId
    Check $Id "${Name}: nothing changed" 'state identical to before' $(if ($after -eq $Before) { 'identical' } else { 'CHANGED' }) ($after -eq $Before)
    $ok = ($Response.Status -eq $WantStatus)
    Check-EvtGap "${Id}b" "${Name}: answered with $WantStatus" "$WantStatus" "$($Response.Status)" $ok $Milestone $Finding
}
