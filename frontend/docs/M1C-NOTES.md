# M1-c (frontend, client-only): tier ids, sold-tier locks, friendly "not found"

Branch suggestion: `fe/evt-m1c`, after M1-b and the tickets patch are committed. Answers the client checklist in the backend hotfix handover (H1 and H2 are now on the server).

## What changed
| Finding | Change | Files |
|---|---|---|
| **E6** | The form sent "temp-..." keys as tier ids, and a UUID the browser made for a new tier. The server cannot read them (the whole edit became a 400), and on create it ignores ids. Now an id is sent **only on an update and only when the server issued it** (a real UUID); a tier without an id is a new tier and the server assigns one. Existing tiers keep their id, so editing a tier updates it instead of deleting it. `prepareEventPayload` takes `{ isUpdate }`; `useEventSubmission` passes it. | `eventTransformers.js`, `useEventSubmission.js` |
| **Sold-tier lock** (handover checklist) | The ticket form could not lock anything: the lock depended on a prop nobody passed. A tier the server knows that has sold at least one ticket now has **name and price locked and no remove button**, as the server enforces. **Quantity stays editable** (it can be raised, never below what is sold) and so does the description: the server accepts both. The warning text says exactly that. | `components/create-events/components/ticketTier.js` |
| **404 on the edit page** | The server now answers 404 to a non-owner (H1). The edit page shows "This event could not be found, or you don't have access to it." instead of "Request failed with status code 404", and still does not retry a 404/403. | `useEvents.js`, `eventsQueryHelpers.js` |
Edits already send the full set of tiers with their ids (never an empty list), so tiers are not deleted by accident: nothing more is needed for the "omit tickets when untouched" item.

## Check it
```
cd frontend
TZ=Africa/Lagos npx jest src/__tests__/events src/__tests__/api
npx jest
```
In my sandbox: 161 tests passed in four time zones, and reintroducing each bug made a test fail. **Not run under real Jest.** `ticketTier.js` (JSX) was syntax-checked with a TypeScript parse but not rendered. If an older test of the ticket form fails (one may assert that every field of a sold tier is disabled), paste the failure and I will update it.

Manual (5 minutes, using the H1 smoke-test event that has 3 tickets sold):
1. Open the event for edit. The tier shows "3 sold"; **name and price are disabled**, there is no remove button; quantity is editable.
2. Set quantity to 2: the form blocks it (minimum 3). Set it to 120 and save: it saves, and `SELECT sold, available` in psql still shows `sold = 3`.
3. Add a new tier and save: it saves (before, this was a 400 because of the "temp-" id).
4. Open the same edit URL while signed in as a different user: you see the friendly message, and the network tab shows a single 404 request (no retries).
