# UI redesign spec (Delegate A, M0): wireframe level, mobile first

No wire-field changes here. Everything marked **[needs server]** waits for the contract or quote endpoint.

## 1. Principles
1. **Guided, not a form to survive.** One idea per step, plain words, defaults filled in, nothing asked before it is needed.
2. **Never lose work.** Draft autosave; leaving or failing never wipes the form.
3. **Say what will happen.** Fees, locks, refunds and payouts are explained where the decision is made, with real numbers from the server.
4. **Errors beside the field.** Toasts are for outcomes (saved, failed, retry), never for validation.
5. **The server decides.** Locks, limits and fees come from the server (`editRules`, `limits`, the quote); the UI never invents rules.

## 2. Wizard shell (replaces create.js layout)
```
[ Create event ]                         Draft saved 12:41
 (1 Basics)--(2 When & where)--(3 Tickets)--(4 Review)   <- steps show a dot when they hold an error
 ---------------------------------------------------------
 ! 2 things need attention:  Start date . Tier 2 price      <- aria-live banner, each item jumps and focuses
 ---------------------------------------------------------
 [ step content ]
 ---------------------------------------------------------
 [ Back ]                              [ Continue ]          <- sticky bar on mobile, 48px high
```
- Continue validates the current step only. Publish validates all steps, then jumps to the first failing step and focuses the first failing field (`firstStep`/`firstPath` from `validateWizard`).
- Server `fields` are mapped back with `fromServerPath` and shown the same way.
- Desktop: steps as a left rail; mobile: a compact "Step 2 of 4" header.
- Unsaved changes: browser `beforeunload` guard plus an in-app "Leave without saving?" dialog.

## 3. Steps
**1. Basics:** title (live counter), description, category chips, Physical/Virtual segmented control, cover image (drag or tap, crop preview, "Landscape, at least 1200 px wide, under 5 MB"). Remove button clears preview and file in one state update.
**2. When and where:** start/end date and time using native `type=date` and `type=time` (replaces the 3-select time picker), a visible time-zone chip ("Lagos time, WAT"), end time defaults to a sensible value. Physical: venue, address, city, state. Virtual: platform and https link with the note "Only ticket holders will see this link."
**3. Tickets:** see section 4. Includes event capacity (moved here from payment) with the explanation "Optional. Caps the total across all ticket types."
**4. Review and publish:** summary cards (each with Edit), **Booking fees** choice, **Payout readiness** (paid tiers only), creator terms summary and acceptance, Publish button.

## 4. Ticket type card
```
 General admission                                [Free | Paid]   [v]
 N7,500 . 100 tickets
 -------------------------------------------------------------
 Name [____________]   Price N [7,500]   Quantity [100]
 Buyers will pay N8,056 per ticket, fees included      <- [needs server] quote preview
 Description (optional) [____________________]
 (lock) Price locked: 5 tickets sold.  [?]              <- chip from editRules
```
- Collapsed by default after first edit; summary row shows name, price and quantity.
- **Free | Paid** control replaces the "free" checkbox. Free hides the price field and the fee preview.
- Price input uses `parseNairaToKobo`; shows "Paid tickets start at N100" while typing. No spinner arrows, `inputmode="decimal"`.
- Quantity helper in edit mode: "At least 5 are sold or reserved."
- Add type button, maximum from `limits.maxTiers`. Delete asks confirmation if the tier is saved.
- New tiers get a React key only; the id is never sent (contract rule b).

## 5. Booking fees and payout **[needs server for numbers; owner decisions recorded]**
- "Who pays the booking fee?" Radio: **Buyers pay it (recommended)** / **I will absorb it**. Under it, a two-line example: "A N5,000 ticket: buyer pays N5,350, you receive N5,000" (numbers from the quote endpoint, never typed in the UI). The owner's rule: the creator decides who bears the service and gateway fees. This is a **new contract field** (see handover CCR-2).
- Payout readiness appears **only if a paid tier exists**; free events show "No payout setup needed." Checklist chips (Not started / Needs attention / Ready), non-blocking while drafting. Publish is disabled only when a paid tier exists and payout is not ready, with the reason shown beside the button. The Paystack subaccount field becomes optional and tucked under "Advanced" until the payout model is decided.
- Remove the "Platform: 2.5%" copy (it matches no model).

## 6. Creator terms (summary + one checkbox, never a wall of legal text)
Card at the end of step 4, five plain-language lines (wording **requires counsel review**):
1. Ticket sales are yours; we add the booking fee shown above.
2. If you cancel, every buyer is refunded in full and **the refund cost is charged to you** (details at cancel time).
3. Payouts are released after the event, once the hold period passes. [numbers from server config]
4. You are responsible for what you advertise; material changes to date or venue reopen buyer refunds.
5. Free tickets still count toward capacity and are subject to the same rules.
Checkbox: "I have read and agree to the Creator Terms (v1)." plus a "Read full terms" drawer. Acceptance (user, version, time, event) is recorded server-side **[needs server]**; re-accept when the version changes. Percentages shown come from the same server config as the fee model.

## 7. Event page, cart, checkout
- **Event page:** "From N5,350 (fees included)" once the quote exists; tier list uses `available` and `purchasable` (not `quantity`): "Sold out" and "Only 12 left". Dates shown with the zone label; virtual events show "Online" instead of a blank venue.
- **Cart and checkout:** every number from the quote endpoint; breakdown ticket, service fee, VAT, total; a disclosure card before payment explaining refund rules in plain words **(wording requires counsel review; the legal citations in the product brief are unverified and must not appear in the UI)**. A free-only cart skips payment.

## 8. My events
Cards with status chip (Draft, Live, Ended, Cancelled), a sold/capacity bar from server counts, and actions driven by `editRules` (Edit, View, Share, Delete or Cancel). Analytics opens in place. Dashboard money figures all come from kobo fields through `formatKobo`.

## 9. Error and state matrix (codes from EVENT-CONTRACT.md section 11)
| Server | UI |
|---|---|
| 400 `VALIDATION_FAILED` + `fields` | inline errors, banner, jump to first failing step (`fromServerPath` places each message) |
| 409 `FIELD_LOCKED`, `TIER_HAS_SALES` | inline on the field, plus the lock chip |
| 409 `EVENT_NOT_EDITABLE` | read-only page with the reason (ended or cancelled) |
| 412 `VERSION_CONFLICT` | dialog: "This event was changed elsewhere. Reload to continue." Keeps the person's edits as a draft |
| 428 `VERSION_REQUIRED` | treated as a bug: reload the event, one automatic retry, log |
| 409 `EVENT_HAS_SALES` | explains "cancel instead of delete" and opens the cancel preview |
| 409 `PAYOUT_NOT_READY` | Publish stays disabled; the reasons list is shown beside it with a link to payout setup |
| 409 `FREE_LIMIT_REACHED` (buyer) | "You have reached the limit of free tickets for this event." |
| 409 `SOLD_OUT` / `PRICE_CHANGED` (buyer) | refresh the quote, show what changed, ask to confirm again |
| 404 on an owner route | "This event isn't available" (never says whether it exists) |
| 422 `IDEMPOTENCY_KEY_REUSED` | treated as a bug: new key, log, one automatic retry |
| 429 | toast with countdown from `Retry-After` |
| 502/503/504, network | "Couldn't reach the server" with Retry (same key); form kept |
| 401 | "Session expired, sign in to continue" with draft preserved |

**Free tickets switch:** the Free option is shown only when the server's `limits.freeTicketsPerEmailPerEvent` is greater than 0 (`limitsFromServer` sets `freeTicketsEnabled`). Until `GET /api/events/limits` exists (M2) it stays hidden, so nobody creates a free tier the backend cannot yet sell.
**Server-driven rules:** limits, locks and the minimum price all come from `limits` and `editRules` (`validateWizard` options). Nothing in the UI hard-codes them.

## 10. Tooltips and microcopy
Info button pattern (`aria-describedby`, tap to open, Esc to close, never hover-only). First-version texts: capacity ("Optional. The most people who can attend across all ticket types."), booking fee ("Charged per order. Shown to buyers before they pay."), free ticket ("Free tickets are issued instantly. Buyers confirm their email first."), time zone ("Times are saved in the event's zone, not your device's."), cover image ("Appears on the event page and in search."). Toast copy: success states what happened and what is next; failures say what to do.

## 11. Accessibility checklist (tested in M4)
- Every control has a `<label for>`; errors use `aria-invalid` and `aria-describedby`; required marks are text, not colour alone.
- Focus moves to the first error on a failed Continue and to the step heading on step change; focus is visible.
- Contrast at least 4.5:1 (check `text-gray-400/500` on `gray-800/900`); touch targets at least 44 px; no hover-only information.
- Ticket dropdown follows the listbox pattern with arrow keys, or becomes radio cards; toasts use `aria-live="polite"`.
- Respect `prefers-reduced-motion`; do not auto-dismiss errors; page works at 200% zoom.
- Image upload is keyboard operable, preview has alt text, and the double file dialog bug (label `htmlFor` plus `onClick`) is removed.

## 12. Files by milestone
M1 (no UI): `eventsApi.js`, `useEvents.js`, `useEventSubmission.js`, `eventTransformers.js`, `/api/event-image/route.js`, delete URL.
M2: `validateWizard` wired into `create.js`, step components read `fields`, tier locks from `editRules`; kobo/PATCH switch.
M3: wizard shell, tier card, step 4 (fees, payout, terms), draft autosave.
M4: event page, selector, cart, checkout, my-events, accessibility pass.
