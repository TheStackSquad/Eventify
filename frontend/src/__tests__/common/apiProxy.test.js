/**
 * API PROXY TESTS
 * Tests for: src/utils/server/apiProxy.js (the /backend/* same-origin proxy)
 *
 * Run: npx jest apiProxy.test.js
 */

import {
  buildTarget,
  buildUpstreamHeaders,
  filterResponseHeaders,
  handleProxy,
  pickClientIp,
  stripCookieDomain,
} from "@/utils/server/apiProxy";

const API = "https://api.example.test";

const getter = (map = {}) => (name) => {
  const key = Object.keys(map).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? null : map[key];
};

const bodyOf = (text) => async () => {
  const buffer = Buffer.from(text);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
};

const makeRequest = ({ method = "GET", path = "/backend/auth/me", search = "", headers = {}, body = "" } = {}) => ({
  url: `https://site.test${path}${search}`,
  method,
  headers: { get: getter(headers) },
  arrayBuffer: jest.fn(bodyOf(body)),
});

const upstreamOf = ({
  status = 200,
  body = "{}",
  headers = [["content-type", "application/json"]],
  cookies = [],
} = {}) => ({
  status,
  statusText: "",
  body,
  headers: { entries: () => headers[Symbol.iterator](), getSetCookie: () => cookies },
});

const respond = (body, init) => ({ body, ...init });

const run = async (request, { env = { API_ORIGIN: API }, upstream = upstreamOf(), fetchImpl } = {}) => {
  const doFetch = fetchImpl || jest.fn().mockResolvedValue(upstream);
  const res = await handleProxy(request, { env, fetchImpl: doFetch, respond });
  return { res, fetchImpl: doFetch };
};

const values = (res, name) => res.headers.filter(([key]) => key.toLowerCase() === name).map(([, value]) => value);

describe("buildTarget()", () => {
  it("builds the upstream address and keeps the query string", () => {
    expect(buildTarget(API, "/backend/auth/login", "?a=1")).toEqual({ ok: true, url: `${API}/auth/login?a=1` });
  });

  it("ignores a trailing slash on the origin", () => {
    expect(buildTarget(`${API}/`, "/backend/health").url).toBe(`${API}/health`);
  });

  it("lets only auth, api and health through", () => {
    expect(buildTarget(API, "/backend/api/v1/vendors").ok).toBe(true);
    for (const path of ["/backend/admin", "/backend/metrics", "/backend", "/backend/", "/other/auth/me", "/backend//auth/me"]) {
      expect(buildTarget(API, path)).toMatchObject({ ok: false, status: 404 });
    }
  });

  it("refuses path tricks", () => {
    for (const path of [
      "/backend/auth/../x",
      "/backend/auth/%2e%2e/x",
      "/backend/auth/a%2Fb",
      "/backend/auth/a%5Cb",
      "/backend/auth/%00",
      "/backend/auth/%E0%A4%A",
    ]) {
      expect(buildTarget(API, path)).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("needs an API origin that is just a scheme and a host", () => {
    for (const origin of ["", undefined, "api.example.test", "https://api.example.test/app", "ftp://api.example.test"]) {
      expect(buildTarget(origin, "/backend/auth/me")).toMatchObject({ ok: false, status: 502 });
    }
  });
});

describe("pickClientIp()", () => {
  it("prefers the address Vercel names, then x-real-ip, then the first x-forwarded-for entry", () => {
    expect(pickClientIp(getter({ "x-vercel-forwarded-for": "203.0.113.9", "x-real-ip": "198.51.100.1" }))).toBe("203.0.113.9");
    expect(pickClientIp(getter({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "192.0.2.1" }))).toBe("198.51.100.1");
    expect(pickClientIp(getter({ "x-forwarded-for": "192.0.2.1, 10.0.0.1" }))).toBe("192.0.2.1");
  });

  it("accepts IPv6", () => {
    expect(pickClientIp(getter({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
  });

  it("ignores values that are not an address", () => {
    expect(pickClientIp(getter({ "x-vercel-forwarded-for": "not-an-ip", "x-real-ip": "1.2.3.4, 5.6.7.8" }))).toBe("");
    expect(pickClientIp(getter({}))).toBe("");
  });
});

describe("buildUpstreamHeaders()", () => {
  it("forwards only the allowed headers", () => {
    const get = getter({
      accept: "application/json",
      cookie: "a=b",
      authorization: "Bearer t",
      origin: "https://site.test",
      referer: "https://site.test/x",
      host: "site.test",
      "x-forwarded-host": "evil.test",
    });
    expect(buildUpstreamHeaders(get, {})).toEqual({ accept: "application/json", cookie: "a=b", authorization: "Bearer t" });
  });

  it("adds the secret and the address together, never one without the other", () => {
    const get = getter({});
    expect(buildUpstreamHeaders(get, { clientIp: "203.0.113.9", secret: "s" })).toEqual({
      "x-proxy-secret": "s",
      "x-bandhit-client-ip": "203.0.113.9",
    });
    expect(buildUpstreamHeaders(get, { clientIp: "203.0.113.9", secret: "" })).toEqual({});
    expect(buildUpstreamHeaders(get, { clientIp: "", secret: "s" })).toEqual({});
  });
});

describe("filterResponseHeaders() and stripCookieDomain()", () => {
  it("drops the headers that describe the connection or the encoding", () => {
    const kept = filterResponseHeaders([
      ["content-type", "application/json"],
      ["Content-Encoding", "gzip"],
      ["content-length", "10"],
      ["transfer-encoding", "chunked"],
      ["set-cookie", "a=b"],
      ["cache-control", "max-age=60"],
      ["x-request-id", "abc"],
    ]);
    expect(kept).toEqual([
      ["content-type", "application/json"],
      ["x-request-id", "abc"],
    ]);
  });

  it("removes the Domain attribute of a cookie and keeps the rest", () => {
    expect(stripCookieDomain("access_token=a; Path=/; Domain=.example.test; HttpOnly")).toBe("access_token=a; Path=/; HttpOnly");
    expect(stripCookieDomain("csrf_token=b; path=/; domain=example.test; Secure")).toBe("csrf_token=b; path=/; Secure");
    expect(stripCookieDomain("x=y; Path=/")).toBe("x=y; Path=/");
  });
});

describe("handleProxy()", () => {
  it("forwards the method, path, query, body and the allowed headers", async () => {
    const { res, fetchImpl } = await run(
      makeRequest({
        method: "POST",
        path: "/backend/auth/login",
        search: "?x=1",
        headers: {
          "content-type": "application/json",
          cookie: "csrf_token=abc",
          "x-csrf-token": "abc",
          origin: "https://site.test",
          referer: "https://site.test/login",
          host: "site.test",
        },
        body: '{"a":1}',
      }),
    );
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${API}/auth/login?x=1`);
    expect(init.method).toBe("POST");
    expect(Buffer.from(init.body).toString()).toBe('{"a":1}');
    expect(init.headers).toEqual({ "content-type": "application/json", cookie: "csrf_token=abc", "x-csrf-token": "abc" });
    expect(init.redirect).toBe("manual");
    expect(res.status).toBe(200);
    expect(res.body).toBe("{}");
  });

  it("adds the secret and the visitor address when both are known", async () => {
    const { fetchImpl } = await run(makeRequest({ headers: { "x-vercel-forwarded-for": "203.0.113.9" } }), {
      env: { API_ORIGIN: API, PROXY_SHARED_SECRET: "s3cret" },
    });
    const init = fetchImpl.mock.calls[0][1];
    expect(init.headers["x-proxy-secret"]).toBe("s3cret");
    expect(init.headers["x-bandhit-client-ip"]).toBe("203.0.113.9");
  });

  it("sends no secret when the visitor address is unknown", async () => {
    const { fetchImpl } = await run(makeRequest(), { env: { API_ORIGIN: API, PROXY_SHARED_SECRET: "s3cret" } });
    expect(fetchImpl.mock.calls[0][1].headers).toEqual({});
  });

  it("never forwards a proxy header the visitor supplied", async () => {
    const { fetchImpl } = await run(
      makeRequest({ headers: { "x-proxy-secret": "evil", "x-bandhit-client-ip": "198.51.100.1" } }),
    );
    expect(fetchImpl.mock.calls[0][1].headers).toEqual({});
  });

  it("does not read a body for a GET", async () => {
    const request = makeRequest({ method: "GET" });
    await run(request);
    expect(request.arrayBuffer).not.toHaveBeenCalled();
  });

  it("blocks paths that are not allowed without calling the API", async () => {
    const blocked = await run(makeRequest({ path: "/backend/admin/x" }));
    expect(blocked.res.status).toBe(404);
    expect(blocked.fetchImpl).not.toHaveBeenCalled();
    const tricky = await run(makeRequest({ path: "/backend/auth/a%2Fb" }));
    expect(tricky.res.status).toBe(400);
    expect(tricky.fetchImpl).not.toHaveBeenCalled();
  });

  it("answers 502 without calling anything when API_ORIGIN is missing", async () => {
    const { res, fetchImpl } = await run(makeRequest(), { env: {} });
    expect(res.status).toBe(502);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("answers 405 for a method it does not proxy", async () => {
    const { res, fetchImpl } = await run(makeRequest({ method: "TRACE" }));
    expect(res.status).toBe(405);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a body that is too large, declared or not", async () => {
    const declared = makeRequest({ method: "POST", headers: { "content-length": "2000000" } });
    const first = await run(declared);
    expect(first.res.status).toBe(413);
    expect(declared.arrayBuffer).not.toHaveBeenCalled();
    expect(first.fetchImpl).not.toHaveBeenCalled();

    const second = await run(makeRequest({ method: "POST", body: "x".repeat(1000001) }));
    expect(second.res.status).toBe(413);
    expect(second.fetchImpl).not.toHaveBeenCalled();
  });

  it("passes the answer through, without the encoding headers, and never lets it be cached", async () => {
    const { res } = await run(makeRequest(), {
      upstream: upstreamOf({
        status: 201,
        body: '{"ok":true}',
        headers: [
          ["content-type", "application/json"],
          ["content-encoding", "gzip"],
          ["content-length", "11"],
          ["cache-control", "max-age=60"],
        ],
      }),
    });
    expect(res.status).toBe(201);
    expect(res.body).toBe('{"ok":true}');
    expect(values(res, "content-type")).toEqual(["application/json"]);
    expect(values(res, "content-encoding")).toEqual([]);
    expect(values(res, "content-length")).toEqual([]);
    expect(values(res, "cache-control")).toEqual(["no-store"]);
  });

  it("forwards every Set-Cookie one by one, without a Domain", async () => {
    const { res } = await run(makeRequest(), {
      upstream: upstreamOf({
        cookies: ["access_token=a; Path=/; Domain=.example.test; HttpOnly", "csrf_token=b; Path=/; Secure"],
      }),
    });
    expect(values(res, "set-cookie")).toEqual(["access_token=a; Path=/; HttpOnly", "csrf_token=b; Path=/; Secure"]);
  });

  it("sends no body for a 204 or a HEAD request", async () => {
    const noContent = await run(makeRequest(), { upstream: upstreamOf({ status: 204, body: "ignored" }) });
    expect(noContent.res.body).toBeNull();
    const head = await run(makeRequest({ method: "HEAD" }), { upstream: upstreamOf({ status: 200, body: "ignored" }) });
    expect(head.res.body).toBeNull();
  });

  it("answers 504 when the API takes too long and 502 when it cannot be reached", async () => {
    const slow = await run(makeRequest(), {
      fetchImpl: jest.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "AbortError" })),
    });
    expect(slow.res.status).toBe(504);
    const down = await run(makeRequest(), { fetchImpl: jest.fn().mockRejectedValue(new Error("connect ECONNREFUSED")) });
    expect(down.res.status).toBe(502);
  });
});