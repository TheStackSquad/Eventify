// frontend/src/utils/messages/resolve.js
//
// Turns anything that can go wrong (an axios error, an Error, a string) into one catalogue line.
// Order: a backend code the catalogue knows, then a dropped connection or a timeout, then a short clean backend
// message for validation-style statuses, then the status itself.

import { MESSAGES, STATUS_CODES } from "./catalogue";

const TITLES = { error: "Something went wrong", warn: "Heads up", info: "Good to know" };

// The response interceptor replaces a failed session refresh with an Error whose message names what happened.
const SESSION_SENTINELS = {
  REFRESH_TOKEN_EXPIRED: "SESSION_EXPIRED",
  REFRESH_TOKEN_INVALID: "SESSION_EXPIRED",
  REFRESH_FAILED: "SESSION_EXPIRED",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  RETRY_EXHAUSTED: "SESSION_EXPIRED",
  TOKEN_REUSE_DETECTED: "SECURITY_VIOLATION",
  REFRESH_NETWORK_ERROR: "NETWORK_ERROR",
  REFRESH_TIMEOUT: "TIMEOUT",
};

// Technical text must never reach a person.
const TECHNICAL =
  /(sqlstate|pq:|\bsql\b|duplicate key|violates|constraint|panic|nil pointer|goroutine|stack trace|<html|<!doctype|econn|enotfound|\.go:\d+)/i;

export function looksSafe(text) {
  if (typeof text !== "string") return false;
  const t = text.trim();
  return t.length >= 3 && t.length <= 160 && !t.startsWith("{") && !t.startsWith("[") && !TECHNICAL.test(t);
}

function read(error) {
  if (!error) return { hasResponse: false, text: "", backendText: "" };
  if (typeof error === "string") return { hasResponse: false, text: error, backendText: "" };
  const data = error.response?.data;
  const backendText =
    typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : "";
  return {
    hasResponse: Boolean(error.response),
    status: error.response?.status,
    code: typeof data?.code === "string" ? data.code : undefined,
    axiosCode: error.code,
    text: backendText || (typeof error.message === "string" ? error.message : ""),
    backendText,
  };
}

function build(code, source, status, extra = {}) {
  const known = Boolean(MESSAGES[code]);
  const entry = known ? MESSAGES[code] : MESSAGES.UNKNOWN;
  return {
    code: known ? code : "UNKNOWN",
    message: entry.message,
    hint: entry.hint,
    tone: entry.tone,
    source,
    status,
    ...extra,
  };
}

export function resolveError(error) {
  const r = read(error);

  if (r.code && MESSAGES[r.code]) return build(r.code, "code", r.status);

  if (!r.hasResponse) {
    const session = SESSION_SENTINELS[String(r.text).trim()];
    if (session) return build(session, "session");
    if (["ECONNABORTED", "ETIMEDOUT", "ERR_TIMED_OUT"].includes(r.axiosCode) || /timeout|timed out/i.test(r.text)) {
      return build("TIMEOUT", "timeout");
    }
    if (
      ["ERR_NETWORK", "ECONNREFUSED", "ENOTFOUND"].includes(r.axiosCode) ||
      /network error|failed to fetch|econnrefused|enotfound|eai_again/i.test(r.text)
    ) {
      return build("NETWORK_ERROR", "network");
    }
    return build("UNKNOWN", "unknown");
  }

  if ([400, 409, 422].includes(r.status) && looksSafe(r.backendText)) {
    return build(STATUS_CODES[r.status], "backend", r.status, { message: r.backendText.trim() });
  }
  return build(STATUS_CODES[r.status] || (r.status >= 500 ? "SERVER_ERROR" : "UNKNOWN"), "status", r.status);
}

// The shape errorMessages.parseError has always returned, for the callers that read it (toasts, error boundaries).
// Returns null unless the catalogue is sure: a known code, a timeout or a dropped connection.
export function parseVoiced(error) {
  const r = resolveError(error);
  if (!["code", "network", "timeout", "session"].includes(r.source)) return null;
  return {
    title: TITLES[r.tone] || TITLES.error,
    message: r.message,
    suggestion: r.hint,
    icon: undefined,
    severity: r.tone === "warn" ? "warning" : r.tone,
    errorCode: r.code,
  };
}
