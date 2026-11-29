# M1-a (frontend, client-only): what changed and how to check it

Branch suggestion: `fe/evt-m1a`. Based on M0 (`fe/evt-m0-harness` committed first).

## Fixes
| Finding | Change | Files |
|---|---|---|
| **E7** | Event image route used `auth.user.id`, but `requireUser` returns `{ id }`, so every upload and delete got 401. Fixed. The uploaded URL now reaches the payload (`prepareEventPayload(form, imageUrl)`). | `app/api/event-image/route.js`, `eventTransformers.js` |
| **S1** | DELETE now parses the URL, matches the exact Vercel Blob host and only deletes files under `users/<your id>/`. Uploads are identified by their bytes (JPEG, PNG, WebP, GIF), saved with the real extension, event id must be a UUID or `new`. | `route.js`, new `utils/server/sniffImage.js` |
| **E9** | Delete replaced `:id` but the constant has `:eventId`, so the URL stayed literal. Fixed; a 404 counts as "already deleted". | `services/eventsApi.js` |
| **E10** | Update normalised the response body as if it were an axios response and returned `{}`. Fixed for every body shape (today's and the contract's). The payload is no longer "prepared" a second time. | `eventsApi.js` |
| **E12/D8/F518** | Times are built from the EVENT's zone (default `Africa/Lagos`) with an explicit offset; the form transform is idempotent, so the edit form no longer converts the event twice. Saving an event without touching its times keeps them. | new `utils/eventTime.js`, `eventTransformers.js` |
| create-mode validator | Create mode used to pass the blank form as "initialData", switching the validator into edit rules. | `hooks/useEventSubmission.js` |
| image safety | The old image is deleted only after the server confirms the new one; an unused upload is removed; a saved event never loses its new image because navigation failed. | `useEventSubmission.js` |

## Not in this patch (on purpose)
`useEvents.js` (owner detail route for the edit page, no retry on 4xx, `ensureTransformedData`/`publishEventApi`): waiting for the `git grep` results in `FRONTEND-FACTS.md` section 3. `Idempotency-Key`/`If-Match` headers: the backend CORS config does not allow them yet. Kobo, PATCH, `ticketTiers`: M2.

## Expected behaviour right after applying (read this before testing by hand)
1. **Cover image on EDIT will show "your changes were saved, but the new cover image was not applied".** The backend update DTO names the field `imageUrl` while the client sends `eventImage` (finding E8), so the server ignores it. The old image is kept and the unused upload is deleted. This is the safe outcome and disappears when the backend fix lands.
2. The payload now also carries `timezone` and offset instants (`2027-01-16T18:00:00+01:00`). The Go backend parses both and ignores `timezone` for now.
3. Image upload on create should now work (it returned 401 before). If it still returns 401, the `access_token` cookie is probably not reaching the Next route: see `FRONTEND-FACTS.md` section 2.

## How to check
```
cd frontend
TZ=Africa/Lagos npx jest src/__tests__/events src/__tests__/api/eventImageRoute.test.js src/__tests__/api/eventsApi.test.js src/__tests__/api/sniffImage.test.js
npx jest        # whole suite, should stay green
```
Expected from the first command: 155 tests, all passing (108 in `events`, 47 in the three `api` files). In my sandbox every file passed in five time zones; real Jest has not run them yet.
Manual (5 min): create an event with a cover image (expect success); open it for edit and save without touching times (event time unchanged); delete an event with no sales.
