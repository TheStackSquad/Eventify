/**
 * INTERCEPTOR TESTS: public account endpoints
 * Tests for: src/axiosConfig/interceptorService.js
 *
 * A 401 from the login, sign-up, forgot-password and reset endpoints is an answer for the page, not a dead session:
 * it must reach the caller as it is, with no refresh call and no cookie clearing.
 *
 * Run: npx jest interceptorPublicAuth.test.js
 */

const mockClearAuthCookies = jest.fn();
jest.mock("@/axiosConfig/tokenService", () => ({
  scheduleTokenRefresh: jest.fn(),
  clearRefreshTimer: jest.fn(),
  clearAuthCookies: (...args) => mockClearAuthCookies(...args),
}));

import { createResponseInterceptor } from "@/axiosConfig/interceptorService";

const failure = (url, status, data = {}) => ({
  message: `Request failed with status code ${status}`,
  config: { url, method: "post" },
  response: { status, data },
});

const fakeBackend = (post = jest.fn()) => {
  const backend = jest.fn();
  backend.post = post;
  return backend;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("response interceptor: public account endpoints", () => {
  it.each([
    "/auth/login",
    "/auth/signup",
    "/auth/forgot-password",
    "/auth/verify-reset-token",
    "/auth/reset-password",
  ])("%s: a 401 reaches the caller as it is, with no refresh and no cookie clearing", async (url) => {
    const backend = fakeBackend();
    const error = failure(url, 401, { code: "RESET_LINK_INVALID" });

    await expect(createResponseInterceptor(backend)(error)).rejects.toBe(error);

    expect(backend.post).not.toHaveBeenCalled();
    expect(mockClearAuthCookies).not.toHaveBeenCalled();
  });

  it("still tries one refresh for an ordinary request that gets a 401, then gives up with a session error", async () => {
    const backend = fakeBackend(jest.fn().mockRejectedValue({ response: { status: 401, data: {} } }));

    await expect(
      createResponseInterceptor(backend)(failure("/api/v1/subscription/me", 401)),
    ).rejects.toThrow("REFRESH_TOKEN_EXPIRED");

    expect(backend.post).toHaveBeenCalledWith("/auth/refresh");
    expect(mockClearAuthCookies).toHaveBeenCalled();
  });

  it("passes other statuses through untouched", async () => {
    const backend = fakeBackend();
    for (const status of [400, 403, 429, 500]) {
      const error = failure("/auth/reset-password", status);
      await expect(createResponseInterceptor(backend)(error)).rejects.toBe(error);
    }
    expect(backend.post).not.toHaveBeenCalled();
  });
});
