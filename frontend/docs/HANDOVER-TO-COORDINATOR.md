# Delegate A to Coordinator: contract review, plan feedback, M0 delivery

Date: 2026-11-26. This replaces the earlier handover note (its section 4 conflicts are settled by `EVENT-CONTRACT.md` v1.0).
Sources reviewed: `EVENT-CONTRACT.md` v1.0 and `EVENT-DELIVERY-PLAN.md` v1.

## 1. M0 frontend delivery (no existing file edited; nothing crosses the wire)
- `src/utils/money.js` (string-math naira to kobo) and tests.
- `validateWizard.js`: the single wizard validator, now aligned to the contract: reads `editRules.fields.dates|eventType|feeBearer`, `editRules.tiers[id].priceLocked|nameLocked|minQuantity|canRemove|committed`, converts the server's `limits` (`limitsFromServer`), grandfathers unchanged values, checks event length, fee bearer, terms and payout readiness when publishing. Path helpers map form paths to server paths (`tickets[i].price` to `ticketTiers[i].priceKobo`).
- Characterization tests (today's transformers and validator, bugs included), fixtures and current-payload snapshots.
- `FRONTEND-FACTS.md` and `UI-REDESIGN-SPEC.md`.
**Evidence:** 77 tests pass in `Africa/Lagos`; 75 pass and 2 Lagos-only tests skip in other zones (checked in UTC, New York, Kolkata, Auckland, Pago Pago, Kathmandu). Run in a Node sandbox with a Jest-compatible shim; the M0 gate (real Jest, `TZ=Africa/Lagos`) is still the owner's run.

## 2. Contract v1.0: sign-off conditions
Everything the owner decided is reflected correctly. I sign off when these are in:
1. **CORS.** `router.go` `corsConfig` allows only Origin, Content-Type, Authorization, X-CSRF-Token. Add `If-Match` and `Idempotency-Key` to allowed headers and expose `Idempotent-Replay`, `Retry-After`, `X-Request-Id`. Without this every PATCH and create fails at preflight.
2. **`editRules.fields` cannot express the lock matrix.** Add `eventType`, and split `basics` into `title`, `description`, `category`, `tags`, `image` (a started event allows description only). The validator already reads `fields.eventType`.
3. **Grandfathering.** State that limits apply only to values the request changes; older events may hold categories outside `limits.categories`, prices of 1 to 9,999 kobo or short titles. The client already behaves this way.
4. **PATCH retry ambiguity.** After a network failure the retry gets 412 and the client cannot tell its own success from someone else's change. Accept an optional `Idempotency-Key` on PATCH, or return the current event with `version` so the client can compare.
5. **Public list.** Cursor replaces offset but the client's `hasMore` uses `total`: define `{ events, nextCursor, total }`.
6. **Cancel.** Define the `cancel-preview` body (paid orders, refund total, estimated gateway fees, held funds, shortfall) so the creator-pays preview can be built. Also, `cancel` at M3 voids tickets while refunds do not exist until M4: gate it behind a flag or support, or return 409 `CANCEL_REQUIRES_REFUNDS` until the ledger ships.
7. **Meeting link.** "Ticket holders only": say which route carries it (the verify and ticket endpoints).
Smaller: fee rounding is per ticket in the contract; keep one rule everywhere (my vote: per ticket, additive). `maxPriceKobo` 500,000,000 x `maxPerOrder` 10 = 5,000,000,000 kobo, which overflows int32: check the order-total columns and Paystack's per-transaction limit. `freeTicketsPerEmailPerEvent` 4 vs `maxPerOrder` 10: confirm intent. `limits.categories` must be the single source (`formConfig.CATEGORIES` and the search categories differ today). `maxDurationDays` 30 blocks multi-week festivals: owner item. `publish` body must carry `termsVersion`.

## 3. Delivery plan: aligned, with these adjustments
Aligned: gates over dates, red-first, E5 with the free-order path at M2, ORD green after every patch, id mapping, the frontend list in M1 to M4.
1. **Free toggle is server-driven.** The Free option appears only when `limits.freeTicketsPerEmailPerEvent > 0`, so nobody creates a free tier before the backend can sell one. Add this note to M2.
2. **D8 client fix at M1.** The client can send offset instants now (Go's `time.Time` parses RFC 3339 offsets) and falls back to `Africa/Lagos` until the backend stores `timezone`. EVT-T proves the round trip at M2.
3. **Order of backend patches.** H1 and H2 are patches 3 and 4 behind two scaffolds. The files for them (`events_management.go`, update service, `event_write_repo.go`) already exist in this conversation: the owner can paste them to you now, and I recommend H1 and H2 first.
4. **Schedule realism.** The queue is 16 patches, about 8 working days at two a day, plus the frontend's 7 to 8 days. A realistic one-week target is M0 and M1 complete and the first half of M2; M3 to M5 land in week two. The owner should hear that, not read "gates not dates" as "one week".
5. **Shared examples.** Publish `audit/docs/contract-examples/*.json` (create, update, 412, quote, free order) from this contract; the Jest payload tests and the EVT checks both validate against them.
6. I use the bare finding ids in test titles (E1, D8); I will add the `EV-` prefix at M1 if you want.

## 4. Next from me (client-only M1, no wire-field changes beyond what the backend already accepts)
E9 delete URL; E10 update response shape; S1 and E7 image route and client (owner-scoped delete, content-type check, exact hostname); E12/D8 time util with `Intl` and removal of the double transform; no retry on 4xx; edit page loads the owner route. Each as `fe/evt-<id>` with a test.

## 5. Needs from you and the owner
Answers to section 2 items 1 to 7. The owner pastes to you the backend files already shown to me: `events_create.go`, `events_management.go`, `events_public.go`, `events.go`, `ticket_handler.go`, `event_validation.go`, `event_tickets.go`, `event_services.go`, `event_crud.go`, `event_analytics.go`, `event_write_repo.go`, `event_repo.go`, `event_read_repo.go`, `csrf.go`, `authentication.go`, the analytics handler and service, and the `\d events` and `\d ticket_tiers` output.
