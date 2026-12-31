# audit/suites/evt/checks-version.ps1
# EVT-V: the event version, If-Match and the answers around it (milestone M2). Loaded by orchestrate-evt.ps1 after checks-update-m2.ps1.

function Invoke-EvtPatch($Session, [string]$EventId, [string]$Body, [hashtable]$Headers = @{}) {
    Invoke-EvtWrite $Session 'PATCH' "/api/events/$EventId" $Body $Headers
}
function Get-EvtVersion($Session, [string]$EventId) {
    $e = Get-EvtOwnerEvent $Session $EventId
    if ($null -eq $e) { return 0 }
    [int](Get-Prop $e 'version')
}

function Test-EvtVersion($Ctx) {
    $a = $Ctx.A; $b = $Ctx.B
    $fx = New-EvtFixture $a 'version'
    if (-not $fx) { Add-Result 'EVT-V1.1' 'a new event starts at version 1' '' '' 'SKIP' 'the fixture event could not be created'; return }
    $v0 = Get-EvtVersion $a $fx.Id
    Check-EvtGap 'EVT-V1.1' 'a new event starts at version 1 and the owner view shows it' 'version 1' "version $v0" ($v0 -eq 1) 'M2' 'D9'
    if ($v0 -lt 1) {
        foreach ($id in 'EVT-V1.2', 'EVT-V1.3', 'EVT-V1.4', 'EVT-V1.5', 'EVT-V1.6', 'EVT-V1.7', 'EVT-V1.9') { Add-Result $id 'version checks' '' '' 'SKIP' 'the owner view has no version yet' }
    }
    else {
        # PATCH must carry the version
        $before = Get-EvtFullState $fx.Id
        $r = Invoke-EvtPatch $a $fx.Id (New-EvtUpdateBody @{ description = 'EVT-V a PATCH with no version' })
        Check 'EVT-V1.2a' 'a PATCH with no If-Match changes nothing' 'state identical to before' $(if ((Get-EvtFullState $fx.Id) -eq $before) { 'identical' } else { 'CHANGED' }) ((Get-EvtFullState $fx.Id) -eq $before)
        Check-EvtGap 'EVT-V1.2' 'a PATCH with no If-Match is answered 428 VERSION_REQUIRED' '428 VERSION_REQUIRED' "$($r.Status) $(Get-Prop $r.Json 'code')" (($r.Status -eq 428) -and ((Get-Prop $r.Json 'code') -eq 'VERSION_REQUIRED')) 'M2' 'D9'

        # the right version is accepted and bumps the version
        $r = Invoke-EvtPatch $a $fx.Id (New-EvtUpdateBody @{ description = 'EVT-V1 first edit' }) @{ 'If-Match' = "$v0" }
        $v1 = Get-EvtVersion $a $fx.Id
        Check-EvtGap 'EVT-V1.3' 'a PATCH with the current version is applied and the version goes up by one' '200; version 2' "$($r.Status); version $v1" (($r.Status -eq 200) -and ($v1 -eq ($v0 + 1))) 'M2' 'D9'

        # the old version is refused and nothing changes
        $before = Get-EvtFullState $fx.Id
        $r = Invoke-EvtPatch $a $fx.Id (New-EvtUpdateBody @{ description = 'EVT-V1 a stale edit' }) @{ 'If-Match' = "$v0" }
        $ev = Get-Prop $r.Json 'event'
        $okConflict = (($r.Status -eq 412) -and ((Get-Prop $r.Json 'code') -eq 'VERSION_CONFLICT') -and ((Get-Prop $r.Json 'currentVersion') -eq $v1) -and ($null -ne $ev) -and ((Get-Prop $ev 'version') -eq $v1))
        Check 'EVT-V1.4a' 'a PATCH with a stale version changes nothing' 'state identical to before' $(if ((Get-EvtFullState $fx.Id) -eq $before) { 'identical' } else { 'CHANGED' }) ((Get-EvtFullState $fx.Id) -eq $before)
        Check-EvtGap 'EVT-V1.4' 'a stale version is answered 412 VERSION_CONFLICT with currentVersion and the current event' '412; currentVersion and event.version = current' "$($r.Status) $(Get-Prop $r.Json 'code') currentVersion=$(Get-Prop $r.Json 'currentVersion')" $okConflict 'M2' 'D9'

        # a quoted version works too
        $r = Invoke-EvtPatch $a $fx.Id (New-EvtUpdateBody @{ description = 'EVT-V1 quoted version' }) @{ 'If-Match' = "`"$v1`"" }
        $v2 = Get-EvtVersion $a $fx.Id
        Check-EvtGap 'EVT-V1.5' 'a quoted If-Match ("2") is accepted' '200; version 3' "$($r.Status); version $v2" (($r.Status -eq 200) -and ($v2 -eq ($v1 + 1))) 'M2' 'D9'

        # the old verb still works until M3, with no version, and still bumps it
        $r = Invoke-EvtWrite $a 'PUT' "/api/events/$($fx.Id)" (New-EvtUpdateBody @{ description = 'EVT-V1 a legacy PUT' })
        $v3 = Get-EvtVersion $a $fx.Id
        Check-EvtGap 'EVT-V1.6' 'a legacy PUT without If-Match is still accepted until M3, and bumps the version' '200; version 4' "$($r.Status); version $v3" (($r.Status -eq 200) -and ($v3 -eq ($v2 + 1))) 'M2' 'D9'

        # a tier id that is not this event's is refused
        $keys = $null
        $first = @(Get-Prop (Get-EvtOwnerEvent $a $fx.Id) 'tickets' | Where-Object { $_ })
        if ($first.Count -gt 0) { $keys = Get-EvtTierKeys $first[0] }
        if ($keys -and $keys.Id -and $keys.Name -and $keys.Price -and $keys.Capacity) {
            $foreign = [ordered]@{}
            $foreign[$keys.Id] = [guid]::NewGuid().ToString(); $foreign[$keys.Name] = 'Foreign'; $foreign[$keys.Price] = 1000; $foreign[$keys.Capacity] = 5
            $set = @(Get-EvtTierSet $a $fx.Id $keys @{} @() @($foreign))
            $before = Get-EvtFullState $fx.Id
            $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{} $set)
            $same = ((Get-EvtFullState $fx.Id) -eq $before)
            Check-EvtGap 'EVT-V1.7' 'a tier id that does not belong to the event is refused and nothing changes' '4xx; state identical' "$($r.Status); $(if ($same) { 'identical' } else { 'CHANGED' })" (($r.Status -ge 400) -and ($r.Status -lt 500) -and $same) 'M2' 'EV-N9'
        }
        else { Add-Result 'EVT-V1.7' 'a foreign tier id is refused' '' '' 'SKIP' 'the tier keys could not be discovered' }

        # a stranger gets a 404, not a version answer, even with the right version
        $cur = Get-EvtVersion $a $fx.Id
        $r = Invoke-EvtPatch $b $fx.Id (New-EvtUpdateBody @{ description = 'EVT-V1 a stranger' }) @{ 'If-Match' = "$cur" }
        Check-EvtGap 'EVT-V1.9' 'another organizer sending the right version is answered 404, not 412' '404 EVENT_NOT_FOUND' "$($r.Status) $(Get-Prop $r.Json 'code')" (($r.Status -eq 404) -and ((Get-Prop $r.Json 'code') -eq 'EVENT_NOT_FOUND')) 'M2' 'E2'
    }

    $null = Test-EvtRejected 'EVT-V1.8' 'two tiers with the same name (ignoring case) are refused on create' $a (New-EvtBody -Tiers @((New-EvtTier 'Same' 1000 5), (New-EvtTier 'same' 1000 5))) 'M2' 'EV-N2'
}
