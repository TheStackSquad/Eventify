# audit/suites/evt/checks-update.ps1
# EVT-U: PUT /api/events/:eventId with today's DTO. Tier JSON keys come from the owner read. A "sale" is set on the tier counters.
# Hard gates (Check) assert that bad requests change nothing; status codes follow the contract and arrive with their milestone.

function Test-EvtUpdate($Ctx) {
    $a = $Ctx.A

    # ---------------------------------------------------------------- U0 route, verb and tier keys
    $fx = Initialize-EvtFixture $a 'upd'
    if (-not $fx) { Check 'EVT-U0.0' 'a fixture event with readable tiers exists for the update checks' 'event and tiers' 'none (see EVT-C1.x)' $false; return }
    $k = $fx.Keys
    $keysOk = [bool]($k.Id -and $k.Name -and $k.Price -and $k.Capacity)
    Check 'EVT-U0.2' 'the owner read lists tiers with id, name, price and capacity, so updates can reuse their keys' 'all four found' ((($k.PSObject.Properties | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ' ')) $keysOk
    if (-not $keysOk) { return }
    $probe = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ eventTitle = $fx.Title })
    if ($probe.Status -in 404, 405) { $script:EvtUpdateVerb = 'PATCH'; $probe = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ eventTitle = $fx.Title }) }
    Check 'EVT-U0.1' 'the owner can update the event (route and verb found)' "200 via $($script:EvtUpdateVerb)" "$($probe.Status) via $($script:EvtUpdateVerb)" ($probe.Status -eq 200)
    if ($probe.Status -ne 200) { return }

    # ---------------------------------------------------------------- U1 sold and available belong to the database (E1)
    Set-EvtTierSold $fx.GaId 2
    $set = Get-EvtTierSet $a $fx.Id $k @{ 'General Admission' = @{ Sold = 0; Available = 100 } }
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{ description = 'EVT-U1 edit' } $set)
    $row = Get-EvtTierRow $fx.GaId
    Check-EvtGap 'EVT-U1.1' 'an edit that sends sold=0 and available=capacity does not reopen what was sold' 'sold 2, available 98' "status $($r.Status); sold $($row.Sold), available $($row.Available)" (($row.Sold -eq 2) -and ($row.Available -eq 98)) 'M1' 'E1'

    $extra = @(New-EvtTierPayload (@(Get-Prop (Get-EvtOwnerEvent $a $fx.Id) 'tickets')[0]) $k @{ Name = 'Late Release'; Price = 9000; Capacity = 30; Sold = 50; Available = 1 } -NoId)
    $set = Get-EvtTierSet $a $fx.Id $k @{} @() $extra
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{} $set)
    $newId = Get-EvtTierIdByName $fx.Id 'Late Release'
    $nrow = $null; if ($newId) { $nrow = Get-EvtTierRow $newId }
    $shown = 'tier not created'; if ($nrow) { $shown = "sold $($nrow.Sold), available $($nrow.Available)" }
    Check-EvtGap 'EVT-U1.2' 'a new tier starts with nothing sold, whatever the request says' 'sold 0, available 30' "status $($r.Status); $shown" (($null -ne $nrow) -and ($nrow.Sold -eq 0) -and ($nrow.Available -eq 30)) 'M1' 'E1'

    # ---------------------------------------------------------------- U2 a tier that has sales is protected
    $before = Get-EvtFullState $fx.Id
    $set = Get-EvtTierSet $a $fx.Id $k @{ 'General Admission' = @{ Capacity = 1 } }
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{} $set)
    Test-EvtRefusedUnchanged 'EVT-U2.1' 'capacity below what was sold' $r $before $fx.Id 409 'M2' 'D3'

    $before = Get-EvtFullState $fx.Id
    $set = Get-EvtTierSet $a $fx.Id $k @{ 'General Admission' = @{ Price = 8000 } }
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{} $set)
    Test-EvtRefusedUnchanged 'EVT-U2.2' 'a price change on a tier that has sales' $r $before $fx.Id 409 'M2' 'D3'

    $before = Get-EvtFullState $fx.Id
    $set = Get-EvtTierSet $a $fx.Id $k @{ 'General Admission' = @{ Name = 'GA Renamed' } }
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{} $set)
    Test-EvtRefusedUnchanged 'EVT-U2.3' 'a rename of a tier that has sales' $r $before $fx.Id 409 'M2' 'D3'

    $set = Get-EvtTierSet $a $fx.Id $k @{ 'Early Bird' = @{ Price = 7200 } }
    $r = Invoke-EvtUpdate $a $fx.Id (New-EvtUpdateBody @{} $set)
    $erow = Get-EvtTierRow $fx.EbId
    Check 'EVT-U2.4' 'a price change on a tier with no sales is applied exactly' '200 and 720000 kobo' "$($r.Status) and $($erow.PriceKobo) kobo" (($r.Status -eq 200) -and ($erow.PriceKobo -eq 720000))

    # ---------------------------------------------------------------- U3 removing tiers
    $f2 = Initialize-EvtFixture $a 'upd-drop'
    if ($f2) {
        $set = Get-EvtTierSet $a $f2.Id $f2.Keys @{} @('Early Bird')
        $r = Invoke-EvtUpdate $a $f2.Id (New-EvtUpdateBody @{} $set)
        $left = @(Get-EvtTiers $f2.Id)
        Check 'EVT-U3.1' 'a tier with no sales can be removed' '200, only General Admission left' "$($r.Status), tiers: $(($left | ForEach-Object { $_.Name }) -join ',')" (($r.Status -eq 200) -and ($left.Count -eq 1) -and ($left[0].Name -eq 'General Admission'))
    }
    $f3 = Initialize-EvtFixture $a 'upd-drop-sold'
    if ($f3) {
        Set-EvtTierSold $f3.GaId 2
        $before = Get-EvtFullState $f3.Id
        $set = Get-EvtTierSet $a $f3.Id $f3.Keys @{} @('General Admission')
        $r = Invoke-EvtUpdate $a $f3.Id (New-EvtUpdateBody @{} $set)
        Test-EvtRefusedUnchanged 'EVT-U3.2' 'removing a tier that has sales' $r $before $f3.Id 409 'M2' 'D6'
    }
    $f4 = Initialize-EvtFixture $a 'upd-empty'
    if ($f4) {
        $before = Get-EvtFullState $f4.Id
        $r = Invoke-EvtUpdate $a $f4.Id (New-EvtUpdateBody @{} @())
        $after = Get-EvtFullState $f4.Id
        $ok = (($r.Status -ge 400) -and ($r.Status -lt 500) -and ($after -eq $before))
        Check-EvtGap 'EVT-U3.3' 'an empty tier list is refused and the tiers stay' '4xx and tiers unchanged' "$($r.Status); tiers $(Get-EvtStatePart $after 6)" $ok 'M2' 'D6'
    }

    # ---------------------------------------------------------------- U4 invalid updates change nothing (no server-side validation today, D3)
    $f5 = Initialize-EvtFixture $a 'upd-bad'
    if ($f5) {
        $cases = @(
            @{ Id = 'EVT-U4.1'; Name = 'an empty title'; Fields = @{ eventTitle = '' }; Mods = @{} }
            @{ Id = 'EVT-U4.2'; Name = 'a title over 120 characters'; Fields = @{ eventTitle = ('AUDIT-EVT ' + ('x' * 111)) }; Mods = @{} }
            @{ Id = 'EVT-U4.3'; Name = 'an end date before the start date'; Fields = @{ startDate = (Get-EvtInstant 30 18); endDate = (Get-EvtInstant 29 18) }; Mods = @{} }
            @{ Id = 'EVT-U4.4'; Name = 'a negative tier price'; Fields = @{}; Mods = @{ 'General Admission' = @{ Price = -5 } } }
            @{ Id = 'EVT-U4.5'; Name = 'a tier capacity of 0'; Fields = @{}; Mods = @{ 'General Admission' = @{ Capacity = 0 } } }
        )
        foreach ($c in $cases) {
            $before = Get-EvtFullState $f5.Id
            $tiers = $null; if ($c.Mods.Count) { $tiers = Get-EvtTierSet $a $f5.Id $f5.Keys $c.Mods }
            $r = Invoke-EvtUpdate $a $f5.Id (New-EvtUpdateBody $c.Fields $tiers)
            $after = Get-EvtFullState $f5.Id
            $ok = (($r.Status -ge 400) -and ($r.Status -lt 500) -and ($after -eq $before))
            Check-EvtGap $c.Id "$($c.Name) is refused and nothing changes" '4xx and state unchanged' "$($r.Status); $(if ($after -eq $before) { 'unchanged' } else { 'CHANGED' })" $ok 'M2' 'D3'
            if ($after -ne $before) {
                # put the fixture back in a known state so the next case is judged on its own
                $null = Invoke-Sql ("UPDATE events SET event_title = {0} WHERE id = '{1}'" -f (Get-SqlLiteral $f5.Title), $f5.Id)
                $null = Invoke-Sql ("UPDATE ticket_tiers SET price_kobo = 750000, capacity = 100, available = 100 - sold WHERE id = '{0}'" -f $f5.GaId)
                $null = Invoke-Sql ("UPDATE events SET start_date = start_date, end_date = start_date + interval '7 hours' WHERE id = '{0}'" -f $f5.Id)
            }
        }
    }

    # ---------------------------------------------------------------- U5 what a good update does
    $f6 = Initialize-EvtFixture $a 'upd-good'
    if ($f6) {
        $d = Get-EvtDescCol
        $r = Invoke-EvtUpdate $a $f6.Id (New-EvtUpdateBody @{ description = 'EVT-U5 description saved' })
        $got = Invoke-Sql "SELECT $d FROM events WHERE id = '$($f6.Id)'"
        Check-EvtGap 'EVT-U5.1' 'a new description is saved' 'EVT-U5 description saved' "$($r.Status); $got" ($got -eq 'EVT-U5 description saved') 'M1' 'E8'

        $before = Get-EvtFullState $f6.Id
        $newTitle = New-EvtTitle 'renamed'
        $r = Invoke-EvtUpdate $a $f6.Id (New-EvtUpdateBody @{ eventTitle = $newTitle })
        $after = Get-EvtFullState $f6.Id
        $same = ((2, 3, 4, 6 | ForEach-Object { (Get-EvtStatePart $before $_) -eq (Get-EvtStatePart $after $_) }) -notcontains $false) -and ((Get-EvtStatePart $before 1) -eq (Get-EvtStatePart $after 1))
        Check 'EVT-U5.2' 'a partial update changes only what it names (title) and leaves dates, description and tiers alone' '200; title changed; the rest identical' "$($r.Status); title=$((Get-EvtStatePart $after 0) -eq $newTitle); rest identical=$same" (($r.Status -eq 200) -and ((Get-EvtStatePart $after 0) -eq $newTitle) -and $same)
        Check-EvtGap 'EVT-U5.3' 'a rename keeps the slug (shared links keep working)' 'same slug' "was '$(Get-EvtStatePart $before 5)', now '$(Get-EvtStatePart $after 5)'" ((Get-EvtStatePart $before 5) -eq (Get-EvtStatePart $after 5)) 'M2' 'D4'

        $r = Invoke-EvtUpdate $a $f6.Id (New-EvtUpdateBody @{ startDate = (Get-EvtInstant 40 19); endDate = (Get-EvtInstant 41 2) })
        $e = Get-EvtEvent $f6.Id
        $exp = Get-EvtUtc 40 18
        Check 'EVT-U5.4' 'new dates with a +01:00 offset are stored as the same instants in UTC (19:00+01:00 = 18:00Z)' $exp "$($r.Status); $($e.StartUtc)" (($r.Status -eq 200) -and ($e.StartUtc -eq $exp))

        $r = Invoke-EvtUpdate $a $f6.Id (New-EvtUpdateBody @{ description = 'EVT-U5 no version header' })
        Check-EvtGap 'EVT-U5.5' 'an update without If-Match is refused (version required)' '428' "$($r.Status)" ($r.Status -eq 428) 'M2' 'D9'
    }
}
