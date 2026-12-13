// frontend/src/utils/hooks/eventsQueryHelpers.js
// Pure helpers for useEvents.js (kept apart so they can be unit-tested without React Query).
import { transformEventToFormData } from "@/app/events/create-events/utils/eventTransformers";

export const RETRYABLE_STATUSES = [502, 503, 504];

/** A failure worth retrying: no response at all (network, timeout) or a gateway error. Never a 4xx. */
export function isRetryableError(error) {
  if (!error) return false;
  if (error.response) return RETRYABLE_STATUSES.includes(error.response.status);
  return error.code !== "ERR_CANCELED"; // axios error without a response = network failure or timeout
}

/** Retry rule for update and delete (both safe to repeat). Creates are never auto-retried until the backend has idempotency keys. */
export const shouldRetryMutation = (failureCount, error) =>
  failureCount < 2 && isRetryableError(error);

export const retryDelay = (attempt) => Math.min(1000 * 2 ** attempt, 5000);

/** Queries: no retry for auth failures or a missing event; otherwise up to 2 retries. */
export const shouldRetryQuery = (failureCount, error) => {
  const status = error?.response?.status;
  if (status === 401 || status === 403 || status === 404) return false;
  return failureCount < 2;
};

/**
 * Turns a server event into the cached form-shaped event, or null when the response is not an event
 * (for example `{}`). The transform is idempotent, so calling it on form-shaped data is safe.
 */
export const ensureTransformedData = (event) =>
  event && typeof event === "object" && event.id ? transformEventToFormData(event) : null;

/** Owner check from event data. `organizerId` is what the transformer exposes; `userId` is the older name. */
export const isEventOwner = (event, user) => {
  const ownerId = event?.organizerId ?? event?.userId;
  return Boolean(ownerId && user?.id && String(ownerId) === String(user.id));
};

/**
 * The edit page asks for the OWNER view. A 404 means "no such event or not yours" (the server answers 404 to non-owners
 * so it never confirms an event exists), 403 means no access. Both read as one friendly message; the response is kept
 * on the error so retry rules still see the status.
 */
export function friendlyOwnerEventError(error) {
  const status = error?.response?.status;
  if (status === 404 || status === 403) {
    const friendly = new Error("This event could not be found, or you don't have access to it.");
    friendly.response = error.response;
    return friendly;
  }
  return error;
}
