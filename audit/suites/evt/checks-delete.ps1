# audit/suites/evt/checks-delete.ps1
# EVT-D: DELETE /api/events/:eventId (a soft delete). Events with real orders need order fixtures and arrive with the lifecycle work (M3).

function Test-EvtDelete($Ctx) {
    $a = $Ctx.A
    $fx = Initialize-EvtFixture $a 'del'
    if (-not $fx) { Check 'EVT-D1.0' 'a fixture event exists for the delete checks' 'event and tiers' 'none' $false; return }

    $r = Invoke-EvtDelete $a $fx.Id
    $e = Get-EvtEvent $fx.Id
    Check 'EVT-D1.1' 'the owner can delete an event that has no sales' '2xx and is_deleted = true' "$($r.Status); deleted=$(if ($e) { $e.IsDeleted } else { 'row gone' })" (($r.Status -ge 200) -and ($r.Status -lt 300) -and $e -and $e.IsDeleted)
    Check-EvtGap 'EVT-D1.2' 'a delete answers 204 with no body' '204' "$($r.Status)" ($r.Status -eq 204) 'M2' 'contract section 8'

    $pub = Invoke-EvtApi $null 'GET' "/events/$($fx.Id)"
    Check 'EVT-D1.3' 'a deleted event is no longer on the public page' '404' "$($pub.Status)" ($pub.Status -eq 404)

    $before = Get-EvtFullState $fx.Id
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ description = 'edit after delete' })
    $after = Get-EvtFullState $fx.Id
    Check 'EVT-D1.4' 'a deleted event cannot be edited' 'state identical to before' $(if ($after -eq $before) { 'identical' } else { 'CHANGED' }) ($after -eq $before)
    Check-EvtGap 'EVT-D1.4b' 'editing a deleted event is answered with 404, not a 500' '404' "$($r.Status)" ($r.Status -eq 404) 'M1' 'D3'

    $r = Invoke-EvtDelete $a $fx.Id
    Check-EvtGap 'EVT-D1.5' 'deleting twice is answered with 404' '404' "$($r.Status)" ($r.Status -eq 404) 'M2' 'contract section 8'

    $r = Invoke-EvtDelete $a ([guid]::NewGuid().ToString())
    Check-EvtGap 'EVT-D1.6' 'deleting an event that does not exist is answered with 404, not a 500' '404' "$($r.Status)" ($r.Status -eq 404) 'M1' 'D3'

    Add-Result 'EVT-D2.0' 'deleting an event that has paid or reserved orders' 'refused with 409 EVENT_HAS_SALES' 'not tested yet' 'INFO' 'Needs order fixtures; added with the lifecycle work (M3). Until then check by hand: buy a ticket in the rig, then delete the event.'
}
