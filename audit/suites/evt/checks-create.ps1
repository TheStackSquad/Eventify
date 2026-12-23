# audit/suites/evt/checks-create.ps1
# EVT-C: POST /api/events/create with today's request shape (the contract shape arrives at M2).
# Each check says which finding it reproduces and the milestone that owes the fix. See Check-EvtGap in evt-helpers.ps1.

function Test-EvtCreate($Ctx) {
    $a = $Ctx.A

    # ---------------------------------------------------------------- C1 happy path
    $title = New-EvtTitle 'happy'
    $r = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Over @{ eventTitle = $title })
    $eid = [string](Get-Prop $r.Json 'data.eventId')
    $slug = [string](Get-Prop $r.Json 'data.slug')
    Check 'EVT-C1.1' 'a paid event with two tiers is created' '201 with data.eventId and data.slug' "$($r.Status) $eid" (($r.Status -eq 201) -and [bool]$eid -and [bool]$slug)
    if (-not $eid) {
        foreach ($id in 'EVT-C1.2', 'EVT-C1.3', 'EVT-C1.4', 'EVT-C1.5', 'EVT-C1.6') { Add-Result $id 'stored event checks' '' '' 'SKIP' 'C1.1 produced no event; nothing was fabricated' }
    }
    else {
        $e = Get-EvtEvent $eid
        $own = $false; if ($e) { $own = (($e.OrganizerId -eq $Ctx.AId) -and ($e.Title -eq $title) -and [bool]$e.Slug -and (-not $e.IsDeleted)) }
        $shown = 'no row'; if ($e) { $shown = "organizer match=$($e.OrganizerId -eq $Ctx.AId), slug=$($e.Slug), deleted=$($e.IsDeleted)" }
        Check 'EVT-C1.2' 'the event is stored for the logged-in organizer with a slug' 'organizer = session user, title, slug, not deleted' $shown $own

        $t = @(Get-EvtTiers $eid)
        $tierOk = (($t.Count -eq 2) -and ($t[0].Name -eq 'Early Bird') -and ($t[0].PriceKobo -eq 700000) -and ($t[0].Capacity -eq 50) -and ($t[0].Sold -eq 0) -and ($t[0].Available -eq 50) -and ($t[1].Name -eq 'General Admission') -and ($t[1].PriceKobo -eq 750000) -and ($t[1].Capacity -eq 100) -and ($t[1].Sold -eq 0) -and ($t[1].Available -eq 100))
        Check 'EVT-C1.3' 'both tiers are stored at the right kobo price, nothing sold, all available' 'Early Bird 700000 x50, General Admission 750000 x100, sold 0' (($t | ForEach-Object { "$($_.Name)=$($_.PriceKobo)x$($_.Capacity) sold $($_.Sold)" }) -join '; ') $tierOk

        $expUtc = Get-EvtUtc 30 17
        $got = ''; if ($e) { $got = $e.StartUtc }
        Check 'EVT-C1.4' '18:00 at +01:00 is stored as 17:00 UTC' $expUtc $got ($got -eq $expUtc)

        $pub = Invoke-EvtApi $null 'GET' "/events/$eid"
        Check 'EVT-C1.5' 'the public event page returns the event' '200, body has the title and a tier name' "$($pub.Status)" (($pub.Status -eq 200) -and ([string]$pub.Body).Contains($title) -and ([string]$pub.Body).Contains('General Admission'))
        $own2 = Invoke-EvtApi $a 'GET' "/api/events/$eid"
        Check 'EVT-C1.6' 'the owner read returns the event' '200' "$($own2.Status)" ($own2.Status -eq 200)
    }

    # ---------------------------------------------------------------- C2 invalid input is rejected and nothing is written
    $rMissingTitle = Test-EvtRejected 'EVT-C2.1' 'a missing title is rejected' $a (New-EvtBody -Over @{ eventTitle = '' })
    $null = Test-EvtRejected 'EVT-C2.2' 'a missing description is rejected' $a (New-EvtBody -Over @{ eventDescription = '' })
    $null = Test-EvtRejected 'EVT-C2.3' 'an unknown event type is rejected' $a (New-EvtBody -Over @{ eventType = 'hybrid' })
    $null = Test-EvtRejected 'EVT-C2.4' 'an event with no ticket tiers is rejected' $a (New-EvtBody -Tiers @())
    $null = Test-EvtRejected 'EVT-C2.5' 'a tier with no name is rejected' $a (New-EvtBody -Tiers @((New-EvtTier '' 5000 10))) 'M1' 'EV-N5'
    $null = Test-EvtRejected 'EVT-C2.6' 'a tier with quantity 0 is rejected' $a (New-EvtBody -Tiers @((New-EvtTier 'Zero' 5000 0))) 'M1' 'EV-N6'
    $null = Test-EvtRejected 'EVT-C2.7' 'a tier with a negative price is rejected' $a (New-EvtBody -Tiers @((New-EvtTier 'Negative' -5 10)))
    $rPast = Test-EvtRejected 'EVT-C2.8' 'a start date in the past is a 4xx, not a 500' $a (New-EvtBody -Over @{ startDate = (Get-EvtInstant -2 18); endDate = (Get-EvtInstant -1 1) }) 'M1' 'D3'
    $null = Test-EvtRejected 'EVT-C2.9' 'an end date before the start date is a 4xx, not a 500' $a (New-EvtBody -Over @{ startDate = (Get-EvtInstant 30 18); endDate = (Get-EvtInstant 29 18) }) 'M1' 'D3'
    $null = Test-EvtRejected 'EVT-C2.10' 'a physical event without a venue name is a 4xx, not a 500' $a (New-EvtBody -Remove @('venueName')) 'M1' 'D3'
    $null = Test-EvtRejected 'EVT-C2.11' 'a virtual event without a meeting link is a 4xx, not a 500' $a (New-EvtBody -Over @{ eventType = 'virtual'; virtualPlatform = 'Zoom' } -Remove @('venueName', 'venueAddress', 'city', 'state')) 'M1' 'D3'
    $null = Test-EvtRejected 'EVT-C2.12' 'a missing cover image is rejected' $a (New-EvtBody -Remove @('eventImage'))
    $null = Test-EvtRejected 'EVT-C2.13' 'malformed JSON is rejected' $a '{"eventTitle":'
    $null = Test-EvtRejected 'EVT-C2.14' 'a physical event without a city is a 4xx, not a 500' $a (New-EvtBody -Remove @('city')) 'M1' 'E13'
    $null = Test-EvtRejected 'EVT-C2.15' 'a physical event without a state is a 4xx, not a 500' $a (New-EvtBody -Remove @('state')) 'M1' 'E13'

    # ---------------------------------------------------------------- C3 authentication
    $r3 = Invoke-EvtApi $null 'POST' '/api/events/create' (New-EvtBody)
    Check 'EVT-C3.1' 'creating without a session is refused' '401' "$($r3.Status)" ($r3.Status -eq 401)
    $r3b = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody) -NoCsrf
    Check 'EVT-C3.2' 'creating with a session but no CSRF token is refused' '403' "$($r3b.Status)" ($r3b.Status -eq 403)

    # ---------------------------------------------------------------- C4 a virtual event has no venue (E4)
    $s0 = Get-EvtSnapshot
    $rv = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Over @{ eventType = 'virtual'; virtualPlatform = 'Zoom'; meetingLink = 'https://zoom.us/j/123456789' } -Remove @('venueName', 'venueAddress', 'city', 'state') -Label 'virtual')
    $s1 = Get-EvtSnapshot
    Check-EvtGap 'EVT-C4.1' 'a virtual event can be created without a venue' '201 and one new event' "$($rv.Status), +$($s1.Events - $s0.Events) events" (($rv.Status -eq 201) -and (($s1.Events - $s0.Events) -eq 1)) 'M1' 'E4'
    $leak = ([string]$rv.Body) -match '(?i)pq:|violates|constraint|sqlstate|null value|duplicate key|relation "'
    Check-EvtGap 'EVT-C4.2' 'a failed create never shows database internals to the client' 'no SQL text in the response' $(if ($leak) { 'SQL text in the body' } else { 'clean' }) (-not $leak) 'M1' 'E4/D3'
    $eidV = [string](Get-Prop $rv.Json 'data.eventId')
    if ($eidV) {
        $pubV = Invoke-EvtApi $null 'GET' "/events/$eidV"
        $ownV = Invoke-EvtApi $a 'GET' "/api/events/$eidV"
        Check-EvtGap 'EVT-C4.3' 'a virtual event (no venue stored) can be read on the public page and by its owner' '200 and 200' "$($pubV.Status) and $($ownV.Status)" (($pubV.Status -eq 200) -and ($ownV.Status -eq 200)) 'M1' 'E4'
    }
    else { Add-Result 'EVT-C4.3' 'a virtual event can be read' '200 and 200' 'no event was created' 'INFO' 'C4.1 produced no event, so there is nothing to read' }

    # ---------------------------------------------------------------- C5 server-owned fields are ignored
    $sentId = [guid]::NewGuid().ToString()
    $owned = [ordered]@{ tierName = 'Owned'; price = 5000; quantity = 20; soldCount = 99; sold = 99; available = 1; id = [guid]::NewGuid().ToString() }
    $r5 = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Tiers @($owned) -Over @{ id = $sentId; organizerId = $Ctx.BId; slug = 'hacked-slug'; isDeleted = $true; deletedAt = '2020-01-01T00:00:00Z' } -Label 'owned')
    $eid5 = [string](Get-Prop $r5.Json 'data.eventId')
    Check 'EVT-C5.1' 'a create that carries server-owned fields still succeeds' '201 with an event id' "$($r5.Status) $eid5" (($r5.Status -eq 201) -and [bool]$eid5)
    if ($eid5) {
        $e5 = Get-EvtEvent $eid5
        $okOwn = (($e5.OrganizerId -eq $Ctx.AId) -and ($e5.Id -ne $sentId) -and ($e5.Slug -ne 'hacked-slug') -and (-not $e5.IsDeleted))
        Check 'EVT-C5.2' 'organizer, id, slug and deleted flag come from the server, not the request' 'organizer = session user (not B), new id, own slug, not deleted' "organizer A=$($e5.OrganizerId -eq $Ctx.AId), id kept=$($e5.Id -eq $sentId), slug=$($e5.Slug), deleted=$($e5.IsDeleted)" $okOwn
        $t5 = @(Get-EvtTiers $eid5)
        Check 'EVT-C5.3' 'sold and available on a new tier come from the server' 'sold 0, available 20' (($t5 | ForEach-Object { "sold $($_.Sold), available $($_.Available)" }) -join '; ') (($t5.Count -eq 1) -and ($t5[0].Sold -eq 0) -and ($t5[0].Available -eq 20))
    }
    else { foreach ($id in 'EVT-C5.2', 'EVT-C5.3') { Add-Result $id 'server-owned fields' '' '' 'SKIP' 'C5.1 produced no event' } }

    # ---------------------------------------------------------------- C6 two events with the same title (D4)
    $dup = New-EvtTitle 'dup'
    $d1 = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Over @{ eventTitle = $dup })
    $d2 = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Over @{ eventTitle = $dup })
    $s1d = [string](Get-Prop $d1.Json 'data.slug'); $s2d = [string](Get-Prop $d2.Json 'data.slug')
    Check-EvtGap 'EVT-C6.1' 'two events with the same title both get created, with different slugs' '201 and 201, slugs differ' "$($d1.Status) and $($d2.Status), slugs: '$s1d' / '$s2d'" (($d1.Status -eq 201) -and ($d2.Status -eq 201) -and ($s1d -ne $s2d)) 'M2' 'D4'

    # ---------------------------------------------------------------- C7 kobo exactness (D1) and C8 free tier (E5)
    $kt = @((New-EvtTier 'P1' 19.99 10), (New-EvtTier 'P2' 1.15 10), (New-EvtTier 'P3' 8.2 10))
    $r7 = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Tiers $kt -Label 'kobo')
    $eid7 = [string](Get-Prop $r7.Json 'data.eventId')
    $got7 = 'no event'; $ok7 = $false
    if ($eid7) { $t7 = @(Get-EvtTiers $eid7); $got7 = (($t7 | ForEach-Object { "$($_.Name)=$($_.PriceKobo)" }) -join ' '); $ok7 = (($t7.Count -eq 3) -and ($t7[0].PriceKobo -eq 1999) -and ($t7[1].PriceKobo -eq 115) -and ($t7[2].PriceKobo -eq 820)) }
    Check-EvtGap 'EVT-C7.1' 'naira prices with kobo (19.99, 1.15, 8.20) are stored exactly' 'P1=1999 P2=115 P3=820' $got7 $ok7 'M2' 'D1'

    $r8 = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Tiers @((New-EvtTier 'Free' 0 10)) -Label 'free')
    $eid8 = [string](Get-Prop $r8.Json 'data.eventId')
    $ok8 = $false; if ($eid8) { $t8 = @(Get-EvtTiers $eid8); $ok8 = (($r8.Status -eq 201) -and ($t8.Count -eq 1) -and ($t8[0].PriceKobo -eq 0)) }
    Check-EvtGap 'EVT-C8.1' 'a free tier (price 0) can be created' '201 and price_kobo 0' "$($r8.Status)" $ok8 'M2' 'E5'

    # ---------------------------------------------------------------- C9 limits: bad input must be a 4xx, never a 500 or a half-written event
    $null = Test-EvtRejected 'EVT-C9.1' 'a title over 120 characters is rejected' $a (New-EvtBody -Over @{ eventTitle = ('AUDIT-EVT ' + ('x' * 111)) }) 'M2' 'D5'
    $null = Test-EvtRejected 'EVT-C9.2' 'a tier name over 100 characters is rejected, not a 500' $a (New-EvtBody -Tiers @((New-EvtTier ('t' * 101) 5000 10))) 'M2' 'D5'
    $null = Test-EvtRejected 'EVT-C9.3' 'a tier description over 255 characters is rejected, not a 500' $a (New-EvtBody -Tiers @((New-EvtTier 'Long' 5000 10 ('d' * 256)))) 'M2' 'D5'
    $null = Test-EvtRejected 'EVT-C9.4' 'an image URL over 255 characters is rejected, not a 500' $a (New-EvtBody -Over @{ eventImage = ('https://example.com/' + ('a' * 280)) }) 'M2' 'D5'
    $eleven = @(); for ($i = 1; $i -le 11; $i++) { $eleven += , (New-EvtTier "Tier $i" 5000 10) }
    $null = Test-EvtRejected 'EVT-C9.5' 'more than 10 tiers are rejected' $a (New-EvtBody -Tiers $eleven) 'M2' 'EV-N4'
    $null = Test-EvtRejected 'EVT-C9.6' 'a tier quantity above 30,000 is rejected' $a (New-EvtBody -Tiers @((New-EvtTier 'Huge' 5000 30001))) 'M2' 'EV-N4'
    $null = Test-EvtRejected 'EVT-C9.7' 'a price above the N5,000,000 maximum (30,000,000 naira) is rejected' $a (New-EvtBody -Tiers @((New-EvtTier 'Costly' 30000000 10))) 'M2' 'EV-N4'
    $null = Test-EvtRejected 'EVT-C9.8' 'more than 10 tags are rejected' $a (New-EvtBody -Over @{ tags = @(1..11 | ForEach-Object { "t$_" }) }) 'M2' 'EV-N4'
    $null = Test-EvtRejected 'EVT-C9.9' 'a description over 5000 characters is rejected' $a (New-EvtBody -Over @{ eventDescription = ('d' * 5001) }) 'M2' 'D5'
    $null = Test-EvtRejected 'EVT-C9.10' 'an event longer than 90 days is rejected' $a (New-EvtBody -Over @{ startDate = (Get-EvtInstant 30 18); endDate = (Get-EvtInstant 121 18) }) 'M2' 'EV-N4'
    $null = Test-EvtRejected 'EVT-C9.11' 'maxAttendees below the total tier capacity is rejected' $a (New-EvtBody -Over @{ maxAttendees = 100 }) 'M2' 'F515'
    $s0 = Get-EvtSnapshot
    $null = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Tiers @((New-EvtTier ('t' * 101) 5000 10)))
    $s1 = Get-EvtSnapshot
    Check 'EVT-C9.12' 'a tier insert that fails leaves no half-created event behind' '+0 events, +0 tiers' ("+$($s1.Events - $s0.Events) events, +$($s1.Tiers - $s0.Tiers) tiers") (($s1.Events -eq $s0.Events) -and ($s1.Tiers -eq $s0.Tiers))

    # ---------------------------------------------------------------- C10 image URL scheme
    $null = Test-EvtRejected 'EVT-C10.1' 'an http:// cover image URL is rejected' $a (New-EvtBody -Over @{ eventImage = 'http://example.com/a.jpg' }) 'M2' 'F517'
    $null = Test-EvtRejected 'EVT-C10.2' 'a javascript: cover image URL is rejected' $a (New-EvtBody -Over @{ eventImage = 'javascript:alert(1)' }) 'M2' 'F517'

    # ---------------------------------------------------------------- C11 the error envelope
    $j = $rMissingTitle.Json
    $envOk = [bool](Get-Prop $j 'code') -and [bool](Get-Prop $j 'message') -and [bool](Get-Prop $j 'requestId') -and ($null -ne (Get-Prop $j 'errors'))
    Check-EvtGap 'EVT-C11.1' 'an error body has code, message, errors (field problems) and requestId' 'all four' (([string]$rMissingTitle.Body).Substring(0, [math]::Min(120, ([string]$rMissingTitle.Body).Length))) $envOk 'M2' 'contract section 1'
    $errKeys = @(); $ev = Get-Prop $j 'errors'; if ($ev) { $errKeys = @($ev.PSObject.Properties.Name) }
    Check-EvtGap 'EVT-C11.3' 'the keys of errors are JSON paths (eventTitle), not Go field names (EventTitle)' 'eventTitle' (($errKeys -join ',')) ($errKeys -ccontains 'eventTitle') 'M2' 'contract section 1'
    $hasErr = ($null -ne (Get-Prop $rPast.Json 'error'))
    Check-EvtGap 'EVT-C11.2' 'an error body never carries the internal error text' 'no "error" field' $(if ($hasErr) { "error: $(Get-Prop $rPast.Json 'error')" } else { 'clean' }) (-not $hasErr) 'M1' 'D3'

    # ---------------------------------------------------------------- C12 idempotent create (D7) and C13 the legacy "tickets" key (E3)
    $key = 'evt-c12-' + [guid]::NewGuid().ToString('N')
    $ibody = New-EvtBody -Label 'idem'
    $s0 = Get-EvtSnapshot
    $i1 = Invoke-EvtWrite $a 'POST' '/api/events/create' $ibody @{ 'Idempotency-Key' = $key }
    $i2 = Invoke-EvtWrite $a 'POST' '/api/events/create' $ibody @{ 'Idempotency-Key' = $key }
    $s1 = Get-EvtSnapshot
    $id1 = [string](Get-Prop $i1.Json 'data.eventId'); $id2 = [string](Get-Prop $i2.Json 'data.eventId')
    # the identical body repeats the title, so a slug collision could hide a missing idempotency feature: the replay must be a success with the same event
    $idemOk = (($i1.Status -eq 201) -and ($i2.Status -eq 200) -and [bool]$id1 -and ($id1 -eq $id2) -and (($s1.Events - $s0.Events) -eq 1))
    Check-EvtGap 'EVT-C12.1' 'the same create twice with one Idempotency-Key returns the same event (201, then a 200 replay) and makes one event' '201 then 200, same eventId, +1 event' "$($i1.Status) then $($i2.Status), same event=$([bool]$id1 -and ($id1 -eq $id2)), +$($s1.Events - $s0.Events) events" $idemOk 'M2' 'D7'

    $lt = @((New-EvtTier 'Legacy' 5000 10))
    $r13 = Invoke-EvtWrite $a 'POST' '/api/events/create' (New-EvtBody -Remove @('ticketTiers') -Over @{ tickets = $lt } -Label 'legacy')
    Check-EvtGap 'EVT-C13.1' 'the legacy key "tickets" (what prepareEventPayload sends) is accepted until M3' '201' "$($r13.Status)" ($r13.Status -eq 201) 'M2' 'E3'

    Test-EvtInvariants 'EVT-C99' 'every AUDIT-EVT event has tiers, consistent stock and an existing organizer'
}
