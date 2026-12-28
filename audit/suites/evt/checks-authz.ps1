# audit/suites/evt/checks-authz.ps1
# EVT-A: a user who does not own the event can change nothing and learns nothing. Organizer B acts on organizer A's event.
# The "nothing changed" results are hard gates now; the status results (404 per the contract) follow the milestone.

function Test-EvtAuthz($Ctx) {
    $a = $Ctx.A; $b = $Ctx.B
    $fx = Initialize-EvtFixture $a 'authz'
    if (-not $fx) { Check 'EVT-A5.0' 'a fixture event owned by organizer A exists' 'event and tiers' 'none' $false; return }
    $k = $fx.Keys

    # B tries to rewrite A's event, including a tier price
    $before = Get-EvtFullState $fx.Id
    $set = Get-EvtTierSet $a $fx.Id $k @{ 'General Admission' = @{ Price = 1 } }
    $r = Invoke-EvtUpdate $b $fx.Id (New-EvtUpdateBody @{ description = 'hijacked by B'; eventTitle = 'AUDIT-EVT hijacked' } $set)
    $after = Get-EvtFullState $fx.Id
    Check 'EVT-A5.1' "another organizer's update changes nothing" 'state identical to before' $(if ($after -eq $before) { 'identical' } else { 'CHANGED' }) ($after -eq $before)
    Check-EvtGap 'EVT-A5.2' "another organizer's update is answered with 404 (the event is invisible to them)" '404' "$($r.Status)" ($r.Status -eq 404) 'M1' 'E2'
    $leak = ([string]$r.Body) -match '(?i)own this event|unauthori[sz]ed|permission'
    Check-EvtGap 'EVT-A5.3' "the answer to another organizer's update does not reveal that the event exists" 'no ownership wording in the body' $(if ($leak) { 'ownership wording in the body' } else { 'clean' }) (-not $leak) 'M1' 'E2'

    # B tries to delete it
    $before = Get-EvtFullState $fx.Id
    $r = Invoke-EvtDelete $b $fx.Id
    $after = Get-EvtFullState $fx.Id
    Check 'EVT-A5.4' "another organizer's delete changes nothing" 'state identical to before' $(if ($after -eq $before) { 'identical' } else { 'CHANGED' }) ($after -eq $before)
    Check-EvtGap 'EVT-A5.5' "another organizer's delete is answered with 404" '404' "$($r.Status)" ($r.Status -eq 404) 'M1' 'E2'

    # B tries to read the owner view
    $r = Invoke-EvtApi $b 'GET' "/api/events/$($fx.Id)"
    Check-EvtGap 'EVT-A5.6' "the owner view of an event is 404 for another organizer" '404' "$($r.Status)" ($r.Status -eq 404) 'M1' 'E2'
    $pub = Invoke-EvtApi $null 'GET' "/events/$($fx.Id)"
    Check 'EVT-A5.7' 'a published event is still visible on the public page to anyone' '200' "$($pub.Status)" ($pub.Status -eq 200)

    # no session, no CSRF
    $r = Invoke-EvtApi $null $script:EvtUpdateVerb "/api/events/$($fx.Id)" (New-EvtUpdateBody @{ description = 'anonymous' })
    Check 'EVT-A5.8' 'an update without a session is refused' '401' "$($r.Status)" ($r.Status -eq 401)
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ description = 'no csrf' }) -NoCsrf
    Check 'EVT-A5.9' 'an update with a session but no CSRF token is refused' '403' "$($r.Status)" ($r.Status -eq 403)
    $r = Invoke-EvtApi $null 'DELETE' "/api/events/$($fx.Id)"
    Check 'EVT-A5.10' 'a delete without a session is refused' '401' "$($r.Status)" ($r.Status -eq 401)
    $after = Get-EvtFullState $fx.Id
    Check 'EVT-A5.11' 'after all of that the event is exactly as the owner left it' 'state identical to the start' $(if ($after -eq $before) { 'identical' } else { 'CHANGED' }) ($after -eq $before)

    # the owner is not locked out by any of this
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ description = 'the owner can still edit' })
    Check 'EVT-A5.12' 'the owner can still update the event' '200' "$($r.Status)" ($r.Status -eq 200)
}
