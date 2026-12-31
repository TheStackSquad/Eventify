# EVT findings

Canonical ids are Delegate A's (E, S, D, U, T), written `EV-E1` and so on in reports. The suite reproduces them; the milestone says when the fix is due.
`planned` in a report means the check shows today's behaviour but does not fail the run yet.

## Milestone M1: closed (run 2026-12-23, `evt-matrix-20261223-120412`: PASS 72, INFO 38, FAIL 0)
| Id | Finding | Check | Status |
|---|---|---|---|
| E1 | Update reopened sales: sold and available came from the client | EVT-U1.1, U1.2 | fixed and verified |
| E2 | A non-owner could reach another organizer's event; update and delete answered 500 with ownership wording | EVT-A5.1 to A5.6, D1.4b, D1.6 | fixed: 404 for a stranger, a deleted event and a missing event |
| E4 | A virtual event could not be created (venue, city, state NOT NULL) | EVT-S2, C4.1 to C4.3 | fixed (migration `000026_events_virtual_without_venue`) |
| E13 | A physical event without a city or state failed in the database | EVT-C2.14, C2.15 | fixed (400 with `errors`) |
| D3 | Service errors became 500s and leaked `error` text | EVT-C2.8 to C2.11, C11.2 | fixed for create, delete and not-found; the update path is M2 |
| EV-N5, EV-N6 | A tier with an empty name was accepted; a quantity of 0 was a 500 | EVT-C2.5, C2.6 | fixed (service-level tier validation) |
| E5 | A free tier is rejected | EVT-C8.1 | not reproduced: create accepts price 0. The blocker is the order path (ORD F215), which ships with the free-order path |

## Milestone M2: in progress
| Id | Finding | Check | Status |
|---|---|---|---|
| D1 / EV-N8 | The naira price is turned into kobo by truncation (19.99 stored as 1998); saving an event again can lower a price with kobo digits by one kobo | EVT-C7.1, EVT-U2.5 | patch `evt-m2a` (rounding) |
| D4 | The slug is regenerated on every rename; two events with one title collide (500) | EVT-C6.1, EVT-U5.3, EVT-S3b | patch `evt-m2a` (random suffix once, never regenerated) |
| D5 / EV-N4 | No limits: long text hit varchar limits (500s); tier count, quantity, price, tags, event length unbounded | EVT-C9.1 to C9.10, C10.1, C10.2 | patch `evt-m2a` |
| F515 | maxAttendees was never checked against the tier capacity | EVT-C9.11 | patch `evt-m2a` |
| F517 | Cover image URL not validated | EVT-C10.1, C10.2 | patch `evt-m2a` (https, or http on localhost, within 255 characters) |
| Envelope | Field errors keyed by Go names; no requestId on binding errors | EVT-C11.1, C11.3 | patch `evt-m2a` for create; update next |
| D6 | An empty tier list deletes every unsold tier; removing a tier with sales is a 500 | EVT-U3.2b, U3.3 | patch `evt-m2b` |
| D3 (update) | An invalid update is a 500 instead of a 400; sales locks are 500s instead of 409 | EVT-U2.1b to U2.3b, U4.1 to U4.5 | patch `evt-m2b` |
| D9 | No version column; an update without `If-Match` is accepted | EVT-S5, EVT-V1.1 to V1.6, V1.9 | patch `evt-m2b` (PATCH requires the version; PUT keeps it optional until M3) |
| EV-N9 | A tier id that is not the event's is accepted and inserted | EVT-V1.7 | patch `evt-m2b` |
| D7 | No create idempotency | EVT-C12.1 | open |
| E3 | The legacy `tickets` key is not accepted | EVT-C13.1 | open |
| D11 | An update cannot tell an absent field from an explicit null (nothing can be cleared) | (check to come) | open |
| - | A delete answers 200, the contract says 204 | EVT-D1.2 | open (lockstep with the frontend) |
| EV-N2 | A tier name is not unique within an event | EVT-S4, EVT-V1.8 | patch `evt-m2b` (checked in the service; the unique index comes later) |

## Milestone M3
| Id | Finding | Check | Status |
|---|---|---|---|
| EV-N3 | No event status column (draft, published, cancelled) | EVT-S6 | open |
| - | Deleting an event that has orders must be refused (409 EVENT_HAS_SALES) | EVT-D2.0 | needs order fixtures |

## Facts learned from the real backend
- The update route is `PUT /api/events/:eventId`. Routes: public `GET /events`, `/events/search`, `/events/:eventId`; owner `POST /api/events/create`, `GET /api/events/my-events`, `GET|PUT|DELETE /api/events/:eventId`, `GET /api/events/:eventId/analytics`; gate `POST /api/v1/gate/check-in`.
- The owner read and the update use these tier keys: `id`, `tierName`, `description`, `price` (naira, decimal), `quantity`, `soldCount`, `available`.
- `UpdateEvent` in the repository rewrites all 19 event columns from a copy read earlier; the price trigger `protect_sold_ticket_prices` guards only the price of a tier with sales.
- Order queries read the venue columns with `COALESCE` (city and state `N/A`, venue `TBD`), so a virtual event's NULL venue is safe there.
- Ticket tiers are not validated by the request binding (no `dive`), and adding it would reject free tiers; the service validates them.
