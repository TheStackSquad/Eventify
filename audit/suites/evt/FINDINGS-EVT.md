# EVT findings

Canonical ids are Delegate A's (E, S, D, U, T), written `EV-E1` and so on in reports. The suite reproduces them; the milestone says when the fix is due.
`planned` in a report means the check shows today's behaviour but does not fail the run yet.

| Id | Finding | Check | Due | Status |
|---|---|---|---|---|
| E1 | Update re-opens sales: sold and available came from the client | update checks (EVT-1) | M1 | handler and repo fixed on `desh/evt-h1`; check pending |
| E2 | UpdateEvent used a hardcoded organizer id | update and authz checks (EVT-1) | M1 | fixed on `desh/evt-h1`; check pending |
| E3 | Create contract mismatch (`tickets` vs `ticketTiers`) | EVT-C13.1 | M2 | planned |
| E4 | Virtual events cannot be created (venue, city, state NOT NULL) | EVT-S2, EVT-C4.1, EVT-C4.2 | M1 | open |
| E5 | A free tier is rejected (`required` on a float64 price) | EVT-C8.1 | M2 | **not reproduced**: create accepts price 0 today (EVT-C8.1 passes). The blocker is the order path (ORD F215 refuses free tickets), so free tiers can be created but not sold until the free-order path ships (M2) |
| D1 | Naira to kobo by float truncates (19.99 becomes 1998) | EVT-C7.1 | M2 | planned |
| D3 | Service validation errors become 500s and leak `error` text | EVT-C2.8 to C2.11, EVT-C11.2 | M1 | open |
| D4 | Slug collision on a repeated title | EVT-C6.1, EVT-S3b | M2 | planned |
| D5 | Unbounded inputs hit varchar limits (500s): tier name, tier description, image URL (`ticket_tiers.price_kobo` is bigint since migration 000013, so a huge price is a business limit, not a database one) | EVT-C9.1 to C9.4, C9.9 | M2 | planned |
| D7 | No create idempotency | EVT-C12.1 | M2 | planned |
| D9 | No version column | EVT-S5 | M2 | planned |
| F515 | maxAttendees is never checked against tier capacity | EVT-C9.11 | M2 | planned |
| F517 | Cover image URL not validated (scheme, host) | EVT-C10.1, C10.2 | M2 | planned |
| EV-N2 | A tier name is not unique within an event | EVT-S4 | M2 | planned |
| EV-N3 | No event status column | EVT-S6 | M3 | planned |
| EV-N5 | A tier with an empty name is accepted (201, tier created) | EVT-C2.5 | M1 | open (found by the first real run, 2026-12-13) |
| EV-N6 | A tier with quantity 0 returns a 500 instead of a 400 | EVT-C2.6 | M1 | open (found by the first real run, 2026-12-13) |
| EV-N4 | No limits on tier count, quantity, tags, event length | EVT-C9.5, C9.6, C9.8, C9.10 | M2 | planned |
| Guard | Server-owned fields in a create body are ignored | EVT-C5.1 to C5.3 | M0 | enforced now |
| Guard | A failed tier insert leaves no half-created event | EVT-C9.12 | M0 | enforced now |
