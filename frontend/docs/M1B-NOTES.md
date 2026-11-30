# M1-b (frontend, client-only): useEvents and the edit page

Branch suggestion: `fe/evt-m1b` (after M1-a is committed). Based on the `git grep` results for `ensureTransformedData` and `publishEventApi`.

## What the grep proved
- `ensureTransformedData` is called once (`useEvents.js:155`, in `useCreateEvent.onSuccess`) and **never defined or imported**. A successful create therefore threw a ReferenceError on the client right after the server had saved the event, which is what turned "created" into an error toast and an image rollback.
- `publishEventApi` is imported (`useEvents.js:14`) but not exported by `eventsApi.js` and never used. Dead import, removed. (Whether `next build` treats a missing export as an error is unverified; run `npx next build` once if you want to know.)

## Changes
| Finding | Change | Files |
|---|---|---|
| create-success crash | Define `ensureTransformedData` (new helpers file). The create response is no longer cached as the event's detail: it has no ticket tiers, so the edit page would have shown an event with none for an hour. Lists are invalidated instead. | `utils/hooks/useEvents.js`, new `utils/hooks/eventsQueryHelpers.js` |
| dead import | `publishEventApi` import removed | `useEvents.js` |
| F512/D7 (client half) | Creates are never auto-retried (a retried create can duplicate an event until the backend has idempotency keys). Update and delete retry only network errors and 502/503/504, at most twice, never a 4xx. | `useEvents.js`, helpers |
| F521/E10 | The edit page loads the OWNER route through a new `useOwnerEvent` (own cache key, `staleTime: 0`, `gcTime: 0`, refetch on mount): sold counts and locks are current, and the form can no longer initialise from an hour-old cache. | `useEvents.js`, `useEventForm.js` |
| cache corruption | The optimistic update merged the payload into a cache that holds a form-shaped event. Removed; after a successful update the cache is replaced from the server's response (or invalidated if the response is not an event). | `useEvents.js` |
| F525 | `useIsEventOwner` compared `event.userId`, which the form-shaped event never had (always false). Now compares `organizerId`. It reads the PUBLIC event, whose owner id is leaving the public view (contract), so do not use it for authorization. | `useEvents.js`, helpers |

## Why only pure helpers are unit-tested
React Query hooks need a provider and real React Query; they could not be executed in my sandbox. Their rules (retry, transform, ownership) live in `eventsQueryHelpers.js` and are tested (10 tests; I verified them by running the tests and by breaking each rule). The hook wiring is small and was syntax-checked and reviewed, not run.

## Expected behaviour / what to check
1. Create an event: success toast (it used to fail after saving), the new event appears in My Events, opening it for edit shows its tickets.
2. Edit an event you own: the form loads (network tab shows `GET /api/events/<id>`, not `/events/<id>`). Editing an event that is not yours now shows "Failed to load" instead of an editable form (the owner route answers 403 today).
3. Save an edit without touching times: times unchanged (M1-a), and sold counts stay as long as the backend hotfix (E1) is applied: **until then every edit still resets sold counts on the server. Do not test edits on an event with real sales.**
4. Leave and re-open the edit page: it refetches (no stale form).
5. Run `npx jest`: if a test fails with "useOwnerEvent is not a function", an existing test mocks `useEvents` with only `useEvent`; paste the failure and I will update it.
