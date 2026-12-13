// frontend/src/__tests__/events/eventsQueryHelpers.test.js
import {
  isRetryableError,
  shouldRetryMutation,
  shouldRetryQuery,
  retryDelay,
  ensureTransformedData,
  isEventOwner,
  friendlyOwnerEventError,
  RETRYABLE_STATUSES,
} from "@/utils/hooks/eventsQueryHelpers";

const httpError = (status) => ({ response: { status } });
const networkError = { code: "ERR_NETWORK", message: "Network Error" };

describe("isRetryableError", () => {
  it("retries network failures, timeouts and gateway errors only", () => {
    expect(isRetryableError(networkError)).toBe(true);
    expect(isRetryableError({ code: "ECONNABORTED" })).toBe(true);
    RETRYABLE_STATUSES.forEach((s) => expect(isRetryableError(httpError(s))).toBe(true));
  });

  it("never retries a 4xx, a 500 or a cancellation", () => {
    [400, 401, 403, 404, 409, 412, 422, 428, 429, 500].forEach((s) => expect(isRetryableError(httpError(s))).toBe(false));
    expect(isRetryableError({ code: "ERR_CANCELED" })).toBe(false);
    expect(isRetryableError(null)).toBe(false);
    expect(isRetryableError(undefined)).toBe(false);
  });
});

describe("shouldRetryMutation", () => {
  it("allows at most two retries and only for retryable errors", () => {
    expect(shouldRetryMutation(0, networkError)).toBe(true);
    expect(shouldRetryMutation(1, httpError(503))).toBe(true);
    expect(shouldRetryMutation(2, networkError)).toBe(false);
    expect(shouldRetryMutation(0, httpError(409))).toBe(false);
    expect(shouldRetryMutation(0, httpError(400))).toBe(false);
  });
});

describe("shouldRetryQuery", () => {
  it("does not retry auth failures or a missing event, but retries other failures twice", () => {
    [401, 403, 404].forEach((s) => expect(shouldRetryQuery(0, httpError(s))).toBe(false));
    expect(shouldRetryQuery(0, httpError(500))).toBe(true);
    expect(shouldRetryQuery(1, networkError)).toBe(true);
    expect(shouldRetryQuery(2, httpError(500))).toBe(false);
  });
});

describe("retryDelay", () => {
  it("backs off exponentially and caps at five seconds", () => {
    expect([0, 1, 2, 3, 4, 10].map(retryDelay)).toEqual([1000, 2000, 4000, 5000, 5000, 5000]);
  });
});

describe("ensureTransformedData (was called but never defined)", () => {
  const serverEvent = {
    id: "e1", organizerId: "o1", eventTitle: "T", startDate: "2027-01-16T17:00:00Z", endDate: "2027-01-17T00:00:00Z",
    tickets: [{ id: "t1", tierName: "GA", price: 7500, quantity: 10, soldCount: 2 }],
  };

  it("turns a server event into the form-shaped event", () => {
    const form = ensureTransformedData(serverEvent);
    expect(form.id).toBe("e1");
    expect(form.startDate).toBe("2027-01-16");
    expect(form.startTime).toBe("18:00");
    expect(form.tickets[0].soldCount).toBe(2);
  });

  it("is safe to call twice (the second call changes nothing)", () => {
    const once = ensureTransformedData(serverEvent);
    expect(ensureTransformedData(once)).toBe(once);
  });

  it("returns null when the response is not an event ({} from a bad update response, null, text)", () => {
    expect(ensureTransformedData({})).toBeNull();
    expect(ensureTransformedData(null)).toBeNull();
    expect(ensureTransformedData(undefined)).toBeNull();
    expect(ensureTransformedData("oops")).toBeNull();
    expect(ensureTransformedData({ message: "ok" })).toBeNull();
  });
});

describe("isEventOwner", () => {
  it("compares the owner id with the signed-in user, as strings", () => {
    expect(isEventOwner({ organizerId: "u1" }, { id: "u1" })).toBe(true);
    expect(isEventOwner({ userId: "u1" }, { id: "u1" })).toBe(true);
    expect(isEventOwner({ organizerId: 7 }, { id: "7" })).toBe(true);
    expect(isEventOwner({ organizerId: "u2" }, { id: "u1" })).toBe(false);
  });

  it("is false when either side is missing (never true by accident)", () => {
    expect(isEventOwner({}, { id: "u1" })).toBe(false);
    expect(isEventOwner({ organizerId: "u1" }, null)).toBe(false);
    expect(isEventOwner(null, { id: "u1" })).toBe(false);
    expect(isEventOwner({ organizerId: "u1" }, {})).toBe(false);
  });
});

describe("friendlyOwnerEventError", () => {
  it("turns a 404 or 403 into one plain message and keeps the response for the retry rules", () => {
    [404, 403].forEach((status) => {
      const original = { response: { status }, message: "Request failed with status code " + status };
      const e = friendlyOwnerEventError(original);
      expect(e.message).toBe("This event could not be found, or you don't have access to it.");
      expect(e.response).toBe(original.response);
      expect(shouldRetryQuery(0, e)).toBe(false);
    });
  });

  it("leaves other errors untouched (a server error or a network failure is not 'not found')", () => {
    const serverError = { response: { status: 500 }, message: "boom" };
    const networkError2 = { code: "ERR_NETWORK", message: "Network Error" };
    expect(friendlyOwnerEventError(serverError)).toBe(serverError);
    expect(friendlyOwnerEventError(networkError2)).toBe(networkError2);
    expect(friendlyOwnerEventError(undefined)).toBeUndefined();
  });
});
