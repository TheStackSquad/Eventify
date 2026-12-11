/**
 * SESSION ERROR WORDING TESTS
 * Tests for: src/utils/messages/resolve.js and src/utils/errors/errorUtils.js
 *
 * When a session refresh fails, the response interceptor throws a plain Error whose message names what happened.
 * The catalogue words those errors too, so nobody reads "REFRESH_TOKEN_EXPIRED".
 *
 * Run: npx jest messagesSession.test.js
 */

import { MESSAGES, parseVoiced, resolveError } from "@/utils/messages";
import { getUserFriendlyError } from "@/utils/errors/errorUtils";

const CASES = [
  ["REFRESH_TOKEN_EXPIRED", "SESSION_EXPIRED"],
  ["REFRESH_TOKEN_INVALID", "SESSION_EXPIRED"],
  ["REFRESH_FAILED", "SESSION_EXPIRED"],
  ["SESSION_EXPIRED", "SESSION_EXPIRED"],
  ["RETRY_EXHAUSTED", "SESSION_EXPIRED"],
  ["TOKEN_REUSE_DETECTED", "SECURITY_VIOLATION"],
  ["REFRESH_NETWORK_ERROR", "NETWORK_ERROR"],
  ["REFRESH_TIMEOUT", "TIMEOUT"],
];

describe("errors the interceptor throws", () => {
  it.each(CASES)("%s is worded as %s", (text, code) => {
    const error = new Error(text);
    expect(resolveError(error)).toMatchObject({ code, source: "session", message: MESSAGES[code].message });
    expect(getUserFriendlyError(error)).toBe(MESSAGES[code].message);
    expect(parseVoiced(error)).toMatchObject({ errorCode: code, message: MESSAGES[code].message });
  });

  it("leaves other plain errors to the older wording", () => {
    expect(resolveError(new Error("something odd")).source).toBe("unknown");
    expect(parseVoiced(new Error("something odd"))).toBeNull();
  });

  it("does not touch errors that carry a response", () => {
    const withResponse = { message: "REFRESH_TOKEN_EXPIRED", response: { status: 500, data: {} } };
    expect(resolveError(withResponse).source).toBe("status");
  });
});
