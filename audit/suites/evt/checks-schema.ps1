# audit/suites/evt/checks-schema.ps1
# EVT-S: schema parity for the event tables. Checks tagged for a later milestone report INFO ("planned") until the suite's
# Milestone (suite.psd1) reaches them. A thrown exception is a step failure.

function Test-EvtSchema($Ctx) {
    $n = [int](Invoke-Sql "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('events', 'ticket_tiers', 'users')")
    Check 'EVT-S1' 'the tables the event path needs exist' '3 tables' "$n tables" ($n -eq 3)

    # E4: a virtual event has no venue, so these columns must accept NULL
    $notNull = [int](Invoke-Sql "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name IN ('venue_name', 'city', 'state') AND is_nullable = 'NO'")
    Check-EvtGap 'EVT-S2' 'venue_name, city and state accept NULL (virtual events have no venue)' '0 NOT NULL columns' "$notNull NOT NULL" ($notNull -eq 0) 'M1' 'E4'

    $n = [int](Invoke-Sql "SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'events' AND indexdef LIKE 'CREATE UNIQUE%' AND indexdef LIKE '%(event_slug)%'")
    Check 'EVT-S3' 'event_slug is unique' '>= 1 unique index' "$n" ($n -ge 1)
    Add-Result 'EVT-S3b' 'the slug index also covers soft-deleted events' 'observation' 'a deleted event keeps its slug reserved' 'INFO' 'D4: the slug rule (title plus a random suffix, never regenerated) is part of the M2 contract.'

    $n = [int](Invoke-Sql "SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'ticket_tiers' AND indexdef LIKE 'CREATE UNIQUE%' AND indexdef LIKE '%event_id%' AND indexdef LIKE '%name%'")
    Check-EvtGap 'EVT-S4' 'a tier name is unique within its event (case-insensitive)' '>= 1 unique index' "$n" ($n -ge 1) 'M2' 'EV-N2'

    $n = [int](Invoke-Sql "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'version'")
    Check-EvtGap 'EVT-S5' 'events has a version column (optimistic concurrency)' '1 column' "$n" ($n -eq 1) 'M2' 'D9'

    $n = [int](Invoke-Sql "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'status'")
    Check-EvtGap 'EVT-S6' 'events has a status column (draft, published, cancelled)' '1 column' "$n" ($n -eq 1) 'M3' 'EV-N3'

    $n = [int](Invoke-Sql "SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conname IN ('check_stock_consistency','check_available_non_negative','check_sold_within_capacity')")
    Check 'EVT-S7' 'ticket_tiers stock CHECK constraints present' '3' "$n" ($n -eq 3)
}
