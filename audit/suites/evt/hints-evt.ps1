# audit/suites/evt/hints-evt.ps1 : "where to look" text for the report. Exact id, then family prefix, then a default.
$script:EvtHints = @{
    'EVT-A1'  = 'The backend is not answering. docker compose -f audit/docker/docker-compose.loadtest.yml logs backend.'
    'EVT-C4.1' = 'E4: events.venue_name, city and state are NOT NULL, so a virtual event (no venue) fails the insert. Migration 000040 relaxes them for virtual events (milestone M1).'
    'EVT-C2.8' = 'Service validation errors (past start, end before start, missing venue or meeting link) are plain errors, so the handler turns them into 500. Map them to 400 with fields (M1 error envelope).'
    'EVT-C2.9' = 'See EVT-C2.8.'
    'EVT-C2.10' = 'See EVT-C2.8.'
    'EVT-C2.11' = 'See EVT-C2.8.'
    'EVT-C11.2' = 'The 500 body returns err.Error() under "error". Return only code, message and requestId (contract section 1).'
    'EVT-C7.1' = 'D1: int64(price * 100) truncates a float (19.99 becomes 1998). The contract sends integer kobo.'
    'EVT-C8.1' = 'E5: binding "required" on a float64 price rejects 0, so a free tier cannot be created. Ships with the free-order path (M2).'
    'EVT-C2.5' = 'EV-N5: tierName has no required rule, so an empty name creates a nameless tier. Add required, 1 to 100 characters (M1 validation pass).'
    'EVT-C2.6' = 'EV-N6: quantity 0 reaches the database and trips the capacity CHECK, which comes back as a 500. Reject it in the handler with a 400 (M1 validation pass).'
    'EVT-U1.1' = 'E1: SyncTicketTiers must never write sold or available from the request (the update statement uses available = capacity - sold). Check backend/pkg/repository/event/event_write_repo.go on this branch.'
    'EVT-U1.2' = 'E1: a new tier must start with sold = 0 whatever the request carries.'
    'EVT-A5.2' = 'E2: the service returns a plain error for a non-owner, so the handler answers 500 with the error text. Return an AppError that maps to 404 EVENT_NOT_FOUND.'
    'EVT-A5.3' = 'E2: see EVT-A5.2; the wording in the body (unauthorized, do not own) reveals that the event exists.'
    'EVT-A5.5' = 'E2: DeleteEvent has the same non-owner problem as UpdateEvent.'
    'EVT-A5.6' = 'The owner read GetEventByID must answer 404 to a non-owner (contract). Hotfix H1 changed it from 403; if this fails, that change is missing from the branch.'
    'EVT-D1.4b' = 'D3: the service says cannot update a deleted event as a plain error. Map it to 404.'
    'EVT-D1.6' = 'D3: SoftDeleteEvent returns a plain error for a missing event. Map it to 404.'
    'EVT-C6.1' = 'D4: the slug comes from the title and is unique, so a second event with the same title fails the insert. Slug = title + random suffix (M2).'
}
$script:EvtFamilyHints = @{
    'EVT-C' = 'Create path: handlers/event/events_create.go, services/event/event_crud.go CreateEvent, repository/event/event_write_repo.go.'
    'EVT-S' = 'Schema: compare audit\docker\schema.sql with backend\migrations.'
    'EVT-A' = 'Setup access: logins for AUDIT_VENDOR_EMAIL and AUDIT_VENDOR2_EMAIL.'
}
function Get-EvtHint([string]$Id) {
    if ($script:EvtHints.ContainsKey($Id)) { return $script:EvtHints[$Id] }
    foreach ($k in $script:EvtFamilyHints.Keys) { if ($Id.StartsWith($k)) { return $script:EvtFamilyHints[$k] } }
    'See audit\suites\evt\FINDINGS-EVT.md.'
}
