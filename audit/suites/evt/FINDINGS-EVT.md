# EVT findings

Canonical ids are Delegate A's (E, S, D, U, T), written `EV-E1` and so on in reports. The suite reproduces them; the milestone says when the fix is due.
`planned` in a report means the check shows today's behaviour but does not fail the run yet.

| Id | Finding | Check | Due | Status |
|---|---|---|---|---|
| E1 | Update re-opens sales: sold and available came from the client | EVT-U1.1, EVT-U1.2 | M1 | **fixed and verified** on the real backend (run 2026-12-15): sold survives an edit that sends sold=0, and a new tier starts at 0 |
| E2 | UpdateEvent used a hardcoded organizer id; a non-owner got a 500 with ownership wording | EVT-A5.1 to A5.6 | M1 | partly fixed: a non-owner changes nothing and the owner read is 404 (verified). Still open: a non-owner's update and delete answer 500 with ownership wording (A5.2, A5.3, A5.5) |
| E3 | Create contract mismatch (`tickets` vs `ticketTiers`) | EVT-C13.1 | M2 | planned |
| E4 | Virtual events cannot be created (venue, city, state NOT NULL) | EVT-S2, EVT-C4.1, EVT-C4.2 | M1 | open |
| E5 | A free tier is rejected (`required` on a float64 price) | EVT-C8.1 | M2 | **not reproduced**: create accepts price 0 today (EVT-C8.1 passes). The blocker is the order path (ORD F215 refuses free tickets), so free tiers can be created but not sold until the free-order path ships (M2) |
| D1 | Naira to kobo by float truncates (19.99 becomes 1998) | EVT-C7.1 | M2 | planned |
| D3 | Service errors become 500s and leak `error` text: create validation, update validation, an edit of a deleted event, a delete of a missing event | EVT-C2.8 to C2.11, C11.2, U4.1 to U4.5, D1.4b, D1.5, D1.6 | M1 (D1.5 and U4 M2) | open, reproduced on the real backend |
| D4 | Slug collision on a repeated title; the slug is regenerated on every rename (shared links break) | EVT-C6.1, EVT-S3b, EVT-U5.3 | M2 | planned, both reproduced |
| D5 | Unbounded inputs hit varchar limits (500s): tier name, tier description, image URL (`ticket_tiers.price_kobo` is bigint since migration 000013, so a huge price is a business limit, not a database one) | EVT-C9.1 to C9.4, C9.9 | M2 | planned |
| D7 | No create idempotency | EVT-C12.1 | M2 | planned |
| D9 | No version column | EVT-S5 | M2 | planned |
| F515 | maxAttendees is never checked against tier capacity | EVT-C9.11 | M2 | planned |
| F517 | Cover image URL not validated (scheme, host) | EVT-C10.1, C10.2 | M2 | planned |
| EV-N2 | A tier name is not unique within an event | EVT-S4 | M2 | planned |
| EV-N3 | No event status column | EVT-S6 | M3 | planned |
| EV-N5 | A tier with an empty name is accepted (201, tier created) | EVT-C2.5 | M1 | open (found by the first real run, 2026-12-13) |
| EV-N6 | A tier with quantity 0 returns a 500 instead of a 400 | EVT-C2.6 | M1 | open (found by the first real run, 2026-12-13) |
| D6 | Tier list handling: an empty list deletes every unsold tier and leaves an event with no tiers; removing a tier with sales is a 500 | EVT-U3.2, EVT-U3.3 | M2 | planned, **reproduced** (the event was left with no tiers) |
| EV-N7 | An invalid update (empty title, title over 120, end before start, negative price, capacity 0) is refused with a 500 instead of a 400; the state is unchanged | EVT-U4.1 to U4.5 | M2 | planned, reproduced (corrects an earlier guess that these were accepted) |
| EV-N4 | No limits on tier count, quantity, tags, event length | EVT-C9.5, C9.6, C9.8, C9.10 | M2 | planned |
| Guard | Server-owned fields in a create body are ignored | EVT-C5.1 to C5.3 | M0 | enforced now |
| Guard | A failed tier insert leaves no half-created event | EVT-C9.12 | M0 | enforced now |

## Facts learned from the real backend (run 2026-12-15, `evt-matrix-20261215-145907`, milestone M1: FAIL 15, INFO 39, PASS 53)
- The update route is `PUT /api/events/:eventId` (no PATCH yet, no `If-Match`: an update without it answers 200).
- The owner read and the update use these tier JSON keys: `id`, `tierName`, `description`, `price` (naira, decimal), `quantity` (capacity), `soldCount`, `available`.
- A second delete, an update of a deleted event and a delete of a missing event all answer 500.
- The `errors` map in a 400 is keyed by Go field names (`EventTitle`), not JSON paths; the body has `code` and `message` but no `requestId`.
- Passing now and enforced: an edit never reopens sales (E1), a new tier starts at zero sold, a tier with sales cannot change price, name or capacity (the answer is a 500, not a 409), a non-owner's update or delete changes nothing, the owner read is 404 for a non-owner, and dates with an offset are stored correctly.
- The 15 M1 failures: EVT-S2, C2.5, C2.6, C2.8 to C2.11, C4.1, C4.2, C11.2, A5.2, A5.3, A5.5, D1.4b, D1.6.
