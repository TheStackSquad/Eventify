/**
 * API BASE URL TESTS
 * Tests for: src/axiosConfig/baseUrl.js
 *
 * Run: npx jest baseUrl.test.js
 */

import { resolveApiBaseUrl } from "@/axiosConfig/baseUrl";

const API = "https://api.example.test";

describe("resolveApiBaseUrl()", () => {
  it("goes straight to the API when no proxy path is set", () => {
    expect(resolveApiBaseUrl({ proxyPath: undefined, apiUrl: API, isBrowser: true })).toBe(API);
    expect(resolveApiBaseUrl({ proxyPath: "", apiUrl: API, isBrowser: true })).toBe(API);
  });

  it("uses the proxy path in the browser", () => {
    expect(resolveApiBaseUrl({ proxyPath: "/backend", apiUrl: API, isBrowser: true })).toBe("/backend");
  });

  it("tidies the proxy path", () => {
    expect(resolveApiBaseUrl({ proxyPath: " /backend/ ", apiUrl: API, isBrowser: true })).toBe("/backend");
    expect(resolveApiBaseUrl({ proxyPath: "backend", apiUrl: API, isBrowser: true })).toBe("/backend");
  });

  it("ignores a proxy path made only of slashes", () => {
    expect(resolveApiBaseUrl({ proxyPath: "/", apiUrl: API, isBrowser: true })).toBe(API);
  });

  it("never uses the proxy path on the server", () => {
    expect(resolveApiBaseUrl({ proxyPath: "/backend", apiUrl: API, isBrowser: false })).toBe(API);
  });

  it("falls back to localhost when nothing is set", () => {
    expect(resolveApiBaseUrl({ proxyPath: undefined, apiUrl: undefined, isBrowser: true })).toBe("http://localhost:8081");
  });
});