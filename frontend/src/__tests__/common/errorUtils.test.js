/**
 * ERROR UTILITIES TESTS
 * Tests for: src/utils/errors/errorUtils.js
 *
 * Wording comes from the catalogue (src/utils/messages), so these tests compare with it instead of copying the text:
 * rewording a line never breaks them.
 *
 * Run: npx jest errorUtils.test.js
 */

import {
  getUserFriendlyError,
  isNetworkError,
  isAuthError,
  isRateLimitError,
  getRetryMessage,
} from "@/utils/errors/errorUtils";
import { MESSAGES } from "@/utils/messages";

const withCode = (code, message = "plain english", status = 400) => ({
  response: { status, data: { code, message } },
  message: "Request failed",
});

// ==============================================================
// getUserFriendlyError()
// ==============================================================

describe("getUserFriendlyError()", () => {
  it("returns the default message for null input", () => {
    expect(getUserFriendlyError(null)).toBe(MESSAGES.UNKNOWN.message);
  });

  it("returns a custom default message when provided", () => {
    expect(getUserFriendlyError(null, "Custom fallback")).toBe("Custom fallback");
  });

  it("handles plain string errors", () => {
    expect(getUserFriendlyError("Network Error")).toBe(MESSAGES.NETWORK_ERROR.message);
  });

  it("handles axios error with response.data.message", () => {
    const axiosError = {
      response: { data: { message: "Invalid credentials" }, status: 401 },
    };
    expect(getUserFriendlyError(axiosError)).toBe(MESSAGES.INVALID_CREDENTIALS.message);
  });

  it("handles axios error with response.data.error", () => {
    const axiosError = {
      response: { data: { error: "User not found" }, status: 404 },
    };
    expect(getUserFriendlyError(axiosError)).toBe("We couldn't find that account.");
  });

  it("handles axios error with just error.message", () => {
    expect(getUserFriendlyError({ message: "Network Error" })).toBe(MESSAGES.NETWORK_ERROR.message);
  });

  it("falls back to the status code mapping", () => {
    const error = {
      response: { status: 500, data: {} },
      message: "Request failed with status code 500",
    };
    const result = getUserFriendlyError(error);
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });

  it("returns the default when no mapping is found", () => {
    const error = { message: "some completely unknown error xyz987" };
    expect(getUserFriendlyError(error)).toBe(MESSAGES.UNKNOWN.message);
  });

  it("handles case-insensitive partial match", () => {
    const error = { message: "INVALID CREDENTIALS for this user" };
    expect(getUserFriendlyError(error)).toBe(MESSAGES.INVALID_CREDENTIALS.message);
  });

  it("handles 429 rate limit by status code string", () => {
    const error = { response: { status: 429, data: {} }, message: "" };
    expect(getUserFriendlyError(error)).toBe(MESSAGES.RATE_LIMITED.message);
  });

  it("uses the caller's default for an unmapped 401 with a generic message", () => {
    const error = {
      response: { status: 401, data: { message: "access_denied_xyz" } },
      message: "Request failed",
    };
    const fallback = "Unable to log you in. Please check your credentials and try again.";
    expect(getUserFriendlyError(error, fallback)).toBe(fallback);
  });
});

// ==============================================================
// getUserFriendlyError(): codes from the backend
// ==============================================================

describe("getUserFriendlyError(): codes from the backend", () => {
  it("words a known code from the catalogue, whatever the backend message says", () => {
    expect(getUserFriendlyError(withCode("ACCOUNT_LOCKED", "Account temporarily locked.", 403))).toBe(
      MESSAGES.ACCOUNT_LOCKED.message,
    );
    expect(getUserFriendlyError(withCode("PASSWORD_TOO_COMMON", "Password too common"))).toBe(
      MESSAGES.PASSWORD_TOO_COMMON.message,
    );
    expect(getUserFriendlyError(withCode("INVALID_CREDENTIALS", "Invalid email or password.", 401))).toBe(
      MESSAGES.INVALID_CREDENTIALS.message,
    );
  });

  it("beats the caller's default for a known code", () => {
    expect(getUserFriendlyError(withCode("EMAIL_TAKEN", "x", 409), "My default")).toBe(
      MESSAGES.EMAIL_TAKEN.message,
    );
  });

  it("ignores a code the catalogue does not know and uses the older mapping", () => {
    expect(getUserFriendlyError(withCode("SOMETHING_NEW", "Invalid credentials", 401))).toBe(
      MESSAGES.INVALID_CREDENTIALS.message,
    );
  });

  it("words a timeout and a dropped connection from the catalogue", () => {
    expect(getUserFriendlyError({ code: "ECONNABORTED", message: "timeout of 10000ms exceeded" })).toBe(
      MESSAGES.TIMEOUT.message,
    );
    expect(getUserFriendlyError({ code: "ERR_NETWORK", message: "Network Error" })).toBe(
      MESSAGES.NETWORK_ERROR.message,
    );
  });
});

// ==============================================================
// isNetworkError()
// ==============================================================

describe("isNetworkError()", () => {
  it("returns false for null", () => {
    expect(isNetworkError(null)).toBe(false);
  });

  it("detects 'Network Error' in message", () => {
    expect(isNetworkError({ message: "Network Error" })).toBe(true);
  });

  it("detects ECONNABORTED (timeout)", () => {
    expect(isNetworkError({ code: "ECONNABORTED", message: "" })).toBe(true);
  });

  it("detects ENOTFOUND (DNS failure)", () => {
    expect(isNetworkError({ code: "ENOTFOUND", message: "" })).toBe(true);
  });

  it("detects ECONNREFUSED", () => {
    expect(isNetworkError({ code: "ECONNREFUSED", message: "" })).toBe(true);
  });

  it("returns false for a 401 auth error", () => {
    expect(
      isNetworkError({ response: { status: 401 }, message: "Request failed with status code 401" }),
    ).toBe(false);
  });

  it("returns false for a 500 server error", () => {
    expect(
      isNetworkError({ response: { status: 500 }, message: "Request failed with status code 500" }),
    ).toBe(false);
  });
});

// ==============================================================
// isAuthError()
// ==============================================================

describe("isAuthError()", () => {
  it("returns false for null", () => {
    expect(isAuthError(null)).toBe(false);
  });

  it("detects 401 status", () => {
    expect(isAuthError({ response: { status: 401 } })).toBe(true);
  });

  it("detects 403 status", () => {
    expect(isAuthError({ response: { status: 403 } })).toBe(true);
  });

  it("detects 'unauthorized' in message (case insensitive)", () => {
    expect(isAuthError({ message: "Unauthorized access" })).toBe(true);
  });

  it("detects 'invalid token' in message", () => {
    expect(isAuthError({ message: "invalid token provided" })).toBe(true);
  });

  it("returns false for network error", () => {
    expect(isAuthError({ message: "Network Error", code: "ECONNABORTED" })).toBe(false);
  });
});

// ==============================================================
// isRateLimitError()
// ==============================================================

describe("isRateLimitError()", () => {
  it("detects 429 status", () => {
    expect(isRateLimitError({ response: { status: 429 } })).toBe(true);
  });

  it("detects 'too many requests' in message", () => {
    expect(isRateLimitError({ message: "Too many requests" })).toBe(true);
  });

  it("returns false for auth error", () => {
    expect(isRateLimitError({ response: { status: 401 } })).toBe(false);
  });

  it("returns false for null", () => {
    expect(isRateLimitError(null)).toBe(false);
  });
});

// ==============================================================
// getRetryMessage()
// ==============================================================

describe("getRetryMessage()", () => {
  it("gives network-specific retry message", () => {
    expect(getRetryMessage({ message: "Network Error" })).toContain("internet");
  });

  it("gives rate limit-specific retry message", () => {
    expect(getRetryMessage({ response: { status: 429 } })).toContain("wait");
  });

  it("gives auth-specific retry message", () => {
    expect(getRetryMessage({ response: { status: 401 } })).toContain("credentials");
  });

  it("gives generic message for unknown error", () => {
    expect(getRetryMessage({ response: { status: 500 }, message: "" })).toBe(
      "Please try again in a moment.",
    );
  });
});
