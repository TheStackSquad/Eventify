// frontend/src/utils/server/apiProxy.js
//
// The same-origin proxy behind /backend/*. The browser only talks to the site's own address; this code forwards the call to the Go API
// (API_ORIGIN). Cookies the API sets then belong to the site itself, so the Next.js middleware can read access_token, there is no CORS
// and every browser works, even before the site has a domain of its own with an api. subdomain.
//
// Server-only. The API believes the visitor address in X-Bandhit-Client-IP only together with PROXY_SHARED_SECRET (backend
// GuardClientIPHeader), so the secret must never be a NEXT_PUBLIC variable.

import { isIP } from "net";

export const PROXY_PREFIX = "/backend";
export const CLIENT_IP_HEADER = "x-bandhit-client-ip";
export const PROXY_SECRET_HEADER = "x-proxy-secret";

const ALLOWED_TOP_LEVEL = new Set(["auth", "api", "health"]);
const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);
const MAX_BODY_BYTES = 1000000;
const TIMEOUT_MS = 28000;

// Only these request headers go upstream: Origin, Referer, Host and any client-supplied proxy header never do.
const FORWARD_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "cookie",
  "user-agent",
  "x-csrf-token",
];

// Headers that describe the connection or the encoding of the upstream answer, not the answer itself (fetch has already decoded it).
const DROP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
  "set-cookie",
  "cache-control",
  "upgrade",
  "trailer",
  "te",
  "proxy-authenticate",
  "proxy-authorization",
]);

// Where a /backend/... request goes upstream, or why it must not go.
export function buildTarget(origin, pathname, search = "") {
  const base = String(origin || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+$/i.test(base)) {
    return { ok: false, status: 502, reason: "API_ORIGIN is missing or is not a scheme and a host" };
  }
  if (!String(pathname).startsWith(`${PROXY_PREFIX}/`)) {
    return { ok: false, status: 404, reason: "not a proxied path" };
  }
  const rest = pathname.slice(PROXY_PREFIX.length);
  const segments = rest.split("/").slice(1);
  if (!segments.length || !ALLOWED_TOP_LEVEL.has(segments[0])) {
    return { ok: false, status: 404, reason: "path is not allowed" };
  }
  for (const segment of segments) {
    let decoded;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return { ok: false, status: 400, reason: "bad path" };
    }
    if (decoded === ".." || decoded === "." || decoded.includes("/") || /[\\\u0000-\u001f]/.test(decoded)) {
      return { ok: false, status: 400, reason: "bad path" };
    }
  }
  return { ok: true, url: base + rest + (search || "") };
}

// The visitor's address as the hosting edge saw it, or "" when there is none. `get` returns a request header or null.
export function pickClientIp(get) {
  const candidates = [get("x-vercel-forwarded-for"), get("x-real-ip"), String(get("x-forwarded-for") || "").split(",")[0]];
  for (const candidate of candidates) {
    const value = String(candidate || "").trim();
    if (value && isIP(value)) return value;
  }
  return "";
}

export function buildUpstreamHeaders(get, { clientIp = "", secret = "" } = {}) {
  const out = {};
  for (const name of FORWARD_REQUEST_HEADERS) {
    const value = get(name);
    if (value) out[name] = value;
  }
  if (secret && clientIp) {
    out[PROXY_SECRET_HEADER] = secret;
    out[CLIENT_IP_HEADER] = clientIp;
  }
  return out;
}

export function filterResponseHeaders(entries) {
  const out = [];
  for (const [name, value] of entries) {
    if (!DROP_RESPONSE_HEADERS.has(String(name).toLowerCase())) out.push([name, value]);
  }
  return out;
}

// A cookie set through the proxy must belong to the site's own host, so any Domain attribute is removed.
export function stripCookieDomain(setCookie) {
  return String(setCookie).replace(/;\s*domain=[^;]*/i, "");
}

export async function handleProxy(request, deps = {}) {
  const env = deps.env || process.env;
  const doFetch = deps.fetchImpl || fetch;
  const respond = deps.respond || ((body, init) => new Response(body, init));
  const reply = (status, message) =>
    respond(JSON.stringify({ message }), {
      status,
      headers: [
        ["content-type", "application/json"],
        ["cache-control", "no-store"],
      ],
    });

  const method = String(request.method || "GET").toUpperCase();
  if (!ALLOWED_METHODS.has(method)) return reply(405, "That request is not allowed here.");

  const url = new URL(request.url);
  const target = buildTarget(env.API_ORIGIN, url.pathname, url.search);
  if (!target.ok) {
    return reply(target.status, target.status === 502 ? "The service is not available right now." : "Not found.");
  }

  const get = (name) => request.headers.get(name);

  let body;
  if (BODY_METHODS.has(method)) {
    if (Number(get("content-length") || 0) > MAX_BODY_BYTES) return reply(413, "That request is too large.");
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > MAX_BODY_BYTES) return reply(413, "That request is too large.");
    if (buffer.byteLength > 0) body = buffer;
  }

  const headers = buildUpstreamHeaders(get, {
    clientIp: pickClientIp(get),
    secret: env.PROXY_SHARED_SECRET || "",
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let upstream;
  try {
    upstream = await doFetch(target.url, {
      method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (error && error.name === "AbortError") return reply(504, "The service took too long to answer.");
    return reply(502, "The service is not available right now.");
  } finally {
    clearTimeout(timer);
  }

  const pairs = filterResponseHeaders(upstream.headers.entries());
  pairs.push(["cache-control", "no-store"]);
  const cookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  for (const cookie of cookies) pairs.push(["set-cookie", stripCookieDomain(cookie)]);

  const bodyless = method === "HEAD" || NO_BODY_STATUS.has(upstream.status);
  return respond(bodyless ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText || undefined,
    headers: pairs,
  });
}