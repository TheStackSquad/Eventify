/**
 * INTERCEPTOR: ACCOUNT ENDPOINTS
 * Tests for: src/axiosConfig/interceptorService.js
 *
 * A 401 from an account endpoint (a wrong password, a reset link that is expired or used) says nothing about the session.
 * It must reach the caller untouched: no silent refresh, no retry, no clearing of auth.
 *
 * Run: npx jest interceptorResetRoutes.test.js
 */

jest.mock("@/axiosConfig/tokenService", () => ({
  scheduleTokenRefresh: jest.fn(),
  clearRefreshTimer: jest.fn(),
  clearAuthCookies: jest.fn(),
}));

import { createResponseInterceptor } from "@/axiosConfig/interceptorService";
import { clearAuthCookies } from "@/axiosConfig/tokenService";

const makeBackend = () => {
  const backend = jest.fn().mockResolvedValue("retried");
  backend.post = jest.fn().mockResolvedValue({ status: 200 });
  return backend;
};

const unauthorized = (url) => ({
  message: "Request failed with status code 401",
  config: { url, method: "post" },
  response: { status: 401, data: { code: "RESET_LINK_INVALID" } },
});

describe("response interceptor: account endpoints", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    "/auth/login",
    "/auth/signup",
    "/auth/forgot-password",
    "/auth/verify-reset-token",
    "/auth/reset-password",
  ])("hands a 401 from %s to the caller untouched", async (url) => {
    const backend = makeBackend();
    const error = unauthorized(url);

    await expect(createResponseInterceptor(backend)(error)).rejects.toBe(error);
    expect(backend.post).not.toHaveBeenCalled();
    expect(clearAuthCookies).not.toHaveBeenCalled();
  });

  it("still refreshes the session and retries for an ordinary endpoint", async () => {
    const backend = makeBackend();
    const result = await createResponseInterceptor(backend)(unauthorized("/api/v1/subscription/me"));

    expect(backend.post).toHaveBeenCalledWith("/auth/refresh");
    expect(result).toBe("retried");
  });
});
