# audit/suites/evt/checks-update-m2.ps1
# EVT-U additions for milestone M2. Loaded by orchestrate-evt.ps1 right after checks-update.ps1 and run right after Test-EvtUpdate
# (it relies on the update verb that Test-EvtUpdate found and on the helpers in evt-update-helpers.ps1).

function Test-EvtUpdateM2($Ctx) {
    $a = $Ctx.A
    $fx = New-EvtFixture $a 'resave'
    if (-not $fx) { Add-Result 'EVT-U2.5' 'saving again with no price change keeps every price' '' '' 'SKIP' 'the fixture event could not be created'; return }
    $ev = Get-EvtOwnerEvent $a $fx.Id
    $keys = $null
    $first = @(Get-Prop $ev 'tickets' | Where-Object { $_ })
    if ($first.Count -gt 0) { $keys = Get-EvtTierKeys $first[0] }
    if (-not ($keys -and $keys.Id -and $keys.Name -and $keys.Price)) { Add-Result 'EVT-U2.5' 'saving again with no price change keeps every price' '' '' 'SKIP' 'the tier keys could not be discovered'; return }

    # Two prices whose kobo digits do not survive "kobo / 100 * 100" when the result is truncated: 1999 (N19.99) and 113 (N1.13).
    # Neither tier has sales, so the price trigger allows the change.
    $gaId = Get-EvtTierIdByName $fx.Id 'General Admission'
    $ebId = Get-EvtTierIdByName $fx.Id 'Early Bird'
    Invoke-Sql "UPDATE ticket_tiers SET price_kobo = 1999 WHERE id = '$gaId'" | Out-Null
    Invoke-Sql "UPDATE ticket_tiers SET price_kobo = 113 WHERE id = '$ebId'" | Out-Null

    # The client's save: read the owner view (price 19.99 and 1.13) and send the same tiers back with an unrelated edit.
    $set = @(Get-EvtTierSet $a $fx.Id $keys)
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ description = 'EVT-U2.5 saved again with no price change' } $set)
    $ga = Get-EvtTierRow $gaId
    $eb = Get-EvtTierRow $ebId
    Check-EvtGap 'EVT-U2.5' 'saving an event again with no price change keeps every price to the kobo' '200; 1999 and 113 kobo' "$($r.Status); $($ga.PriceKobo) and $($eb.PriceKobo) kobo" (($r.Status -eq 200) -and ($ga.PriceKobo -eq 1999) -and ($eb.PriceKobo -eq 113)) 'M2' 'EV-N8'
}
