# FRONTEND-FACTS (Delegate A, M0)

Status legend: **observed** = read in pasted source; **derived** = computed by running the pasted code; **unverified** = needs a command or capture from the owner (commands given). Nothing below was run against a live stack.

## 1. Create request and response (E3, E7)
**Observed (create):** `useEventSubmission` calls `prepareEventPayload(finalFormData, newImageUrl, !!eventId)`. The function accepts one argument, so the new image URL is never used. `createEventApi` POSTs the result to `API_ENDPOINTS.EVENTS.CREATE` = `/api/events/create`, with no `Idempotency-Key`.
**Derived:** the payload's tier list is named `tickets`, tiers carry `{id, tierName, description, price (naira), quantity}`, and `paystackSubaccountCode` and `timezone` are absent (see `fixtures/payload-create.current.json`). The Go request binds `ticketTiers` and requires `eventImage`.
**Predicted result (unverified):** create returns 400 for missing `ticketTiers`, and `eventImage` is empty on a new upload.
**Observed (image):** the route reads `auth?.user?.id`; `requireUser` returns `{ id }` (no `user` wrapper) or `null`. Predicted: every upload and delete returns 401.
**Owner capture, 5 minutes:** DevTools > Network, create an event with a new image, then for `event-image` and `create` use "Copy as cURL" and paste with the cookie, CSRF token and Authorization values replaced by `REDACTED`. Paste status codes and response bodies.

## 2. `requireUser`, `/auth/me`, cookie domain
**Observed:** it reads the `access_token` cookie from the request that reaches the Next route, then calls `AUTH_CHECK_URL` or `${NEXT_PUBLIC_API_URL}/auth/me` with `Authorization: Bearer`. It accepts `body.user`, `body.data` or the body itself, and returns `{ id }` only. It fails closed (null).
**Unverified:** (a) the route `/auth/me` exists in `router.go` (not in the pasted excerpt); (b) which domain sets `access_token`. If the API is on another host than the Next app, the browser will not send that cookie to the Next route and every upload fails with 401.
**Commands:**
```
git grep -n "auth/me" backend/pkg
git grep -n "SetCookie\|http.Cookie" backend/pkg | grep -i access_token
```
DevTools > Application > Cookies: note the Domain of `access_token`.

## 3. `ensureTransformedData`, `publishEventApi`
**Observed:** `useEvents.js` calls `ensureTransformedData(serverResponse)` in `useCreateEvent.onSuccess` with no definition or import visible, and imports `publishEventApi` from `eventsApi.js`, which does not export it.
**Commands:**
```
git grep -n "ensureTransformedData\|publishEventApi" frontend/src
```
Predicted: `ensureTransformedData` is undefined (create succeeds on the server, then throws on the client and the image is rolled back). Verify with a create against a working backend.

## 4. `paystackSubaccountCode` usage
**Observed in pasted files:** `INITIAL_FORM_DATA`, `paymentStep.js` (input and lock), `eventValidate.js` (required at step 4, appears unused), `useLockFields` (lock key). **Not mapped** by `transformEventToFormData` or `prepareEventPayload`. `lockStatus` is never passed from the container to `PaymentStep`.
**Command:** `git grep -n "paystackSubaccount" frontend/src`

## 5. `ENDPOINTS` (globalConstants, as pasted)
EVENTS: BASE `/events`, GET_BY_ID `/events/:eventId` (**public** route), SEARCH `/events/search`, CREATE `/api/events/create`, UPDATE and DELETE `/api/events/:eventId`, MY_EVENTS `/api/events/my-events`, ANALYTICS `/api/events/:eventId/analytics`, LIKE `/events/:eventId/like`, PUBLISH `/api/events/:eventId/publish` (no matching backend route seen). UPLOAD: `/api/event-image`, `/api/feedback-image`. `PAYMENTS.VERIFY` is used by the tickets page but was not pasted.
**Quirks:** `deleteEventApi` replaces `:id`, so the URL stays literally `/api/events/:eventId` (E9). The edit form loads from the public route (S3). The pasted file ends with `UPLOAD: {...},` then `ROUTES` with the object unclosed: probably a paste truncation, please confirm.

## 6. `calculateServiceFee` (utils/currency.js)
**Observed:** per-ticket, in naira. Price <= 5000: fee = `round(10%)`, VAT 0 ("included"). Price > 5000: `round(7%) + 50`, VAT `round(7.5% of fee)`. `calculateCartTotals` multiplies the per-ticket fee by quantity (F500); the server charges on the order subtotal.
**Derived cliff (ORD-P8.1):** a 5,000 ticket costs 5,500; 5,001 costs 5,431. Every price from 5,001 to 5,064 costs the buyer less in total than a 5,000 ticket (64 prices).

## 7. Cart context
**Observed:** `items[]` with `{ cartId, eventId, tierId, price, quantity, ...display fields }`, persisted to `localStorage["eventify_cart"]` (items only). `price` is treated as **naira** by the fee code. Totals are computed client-side from the stored price. Unverified: whether the server re-prices from `tierId` at order initialization (a stale or edited price in storage would otherwise be trusted).

## 8. `middleware.js`
Not pasted. `requireUser.js` says it only decodes the JWT (`jwtDecode`, no verification). Owner: paste `frontend/src/middleware.js`.

## 9. Test setup (observed)
Jest 30 with `babel-jest`, `jest-environment-jsdom`, Testing Library, `axios-mock-adapter`. The existing checkout tests import `calculateCartTotals`, which imports `@/utils/currency`, so the `@/` alias works under Jest. Add to `package.json` scripts: `"test:events": "jest src/__tests__/events --verbose"`. For the Lagos snapshot tests run `TZ=Africa/Lagos npm run test:events` in Git Bash; elsewhere they skip.
**Verification note:** these tests were executed in a Node sandbox with a small Jest-compatible shim (Jest itself is not installed there): 67 pass and 2 skip in 6 zones, 69 pass in `Africa/Lagos`. They have not run under real Jest yet.
