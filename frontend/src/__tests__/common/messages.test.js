/**
 * MESSAGE LAYER TESTS
 * Tests for: src/utils/messages (catalogue + resolver)
 *
 * The contract tests read the backend's code table and the codes that handlers set themselves, so a backend code
 * with no line in the catalogue fails here. They skip when the backend folder is not next to the frontend.
 *
 * Run: npx jest messages.test.js
 */

import fs from "fs";
import path from "path";
import {
  APP_NAME,
  MESSAGES,
  SUCCESS,
  STATUS_CODES,
  looksSafe,
  resolveError,
  parseVoiced,
} from "@/utils/messages";

const REPO = path.resolve(__dirname, "../../../..");
// Codes that only machines (payment webhooks) ever see.
const MACHINE_ONLY = new Set(["INVALID_SIGNATURE", "TEMPORARY_FAILURE"]);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function backendTableCodes() {
  const file = path.join(REPO, "backend/pkg/middleware/error_code_table.go");
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const block = text.slice(text.indexOf("var codeMessages"), text.indexOf("var messageCodePrefixes"));
  return [...block.matchAll(/^\s*"([A-Z][A-Z0-9_]*)":\s*\{/gm)].map((m) => m[1]);
}

function handlerCodes() {
  const found = new Set();
  for (const dir of ["backend/pkg/handlers", "backend/pkg/middleware"]) {
    const root = path.join(REPO, dir);
    if (!fs.existsSync(root)) return null;
    for (const file of walk(root)) {
      if (!file.endsWith(".go") || file.endsWith("_test.go")) continue;
      for (const m of fs.readFileSync(file, "utf8").matchAll(/"code"\s*:\s*"([A-Z][A-Z0-9_]*)"/g)) found.add(m[1]);
    }
  }
  return [...found];
}

const axiosError = (status, data = {}, message = `Request failed with status code ${status}`) => ({
  message,
  response: { status, data },
});

// ==============================================================
// The catalogue
// ==============================================================

describe("catalogue", () => {
  it("names the product Bandhit", () => {
    expect(APP_NAME).toBe("Bandhit");
  });

  it("gives every code a message and a valid tone", () => {
    for (const [code, entry] of Object.entries(MESSAGES)) {
      expect(typeof entry.message).toBe("string");
      expect(entry.message.length).toBeGreaterThan(0);
      expect(["error", "warn", "info"]).toContain(entry.tone);
      expect(code).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });

  it("keeps every line in the Bandhit voice: short, direct, warm, never stiff", () => {
    for (const [code, entry] of Object.entries(MESSAGES)) {
      const m = entry.message;
      expect({ code, ok: /[.?]$/.test(m) }).toEqual({ code, ok: true });
      expect({ code, ok: m.length <= 140 }).toEqual({ code, ok: true });
      expect({ code, ok: !/please/i.test(m) }).toEqual({ code, ok: true });
      expect({ code, ok: !/^failed to/i.test(m) }).toEqual({ code, ok: true });
      expect({ code, ok: !/oops|whoops|uh-oh/i.test(m) }).toEqual({ code, ok: true });
      expect({ code, ok: !m.includes("!") }).toEqual({ code, ok: true });
      expect({ code, ok: !m.includes("  ") }).toEqual({ code, ok: true });
    }
  });

  it("has a success line for every good-news moment", () => {
    for (const text of Object.values(SUCCESS)) expect(text.length).toBeGreaterThan(0);
  });

  it("points every status at a code that exists", () => {
    for (const code of Object.values(STATUS_CODES)) expect(MESSAGES[code]).toBeDefined();
  });
});

// ==============================================================
// The contract with the backend
// ==============================================================

const tableCodes = backendTableCodes();
const contract = tableCodes === null ? it.skip : it;

describe("contract with the backend", () => {
  contract("has a line for every code in the backend table", () => {
    const missing = tableCodes.filter((c) => !MESSAGES[c] && !MACHINE_ONLY.has(c));
    expect(missing).toEqual([]);
  });

  contract("has a line for every code a handler or middleware sets itself", () => {
    const missing = handlerCodes().filter((c) => !MESSAGES[c] && !MACHINE_ONLY.has(c));
    expect(missing).toEqual([]);
  });
});

// ==============================================================
// resolveError()
// ==============================================================

describe("resolveError()", () => {
  it("words a known backend code from the catalogue", () => {
    const r = resolveError(axiosError(401, { code: "INVALID_CREDENTIALS", message: "Invalid email or password." }));
    expect(r).toMatchObject({
      code: "INVALID_CREDENTIALS",
      source: "code",
      message: MESSAGES.INVALID_CREDENTIALS.message,
      status: 401,
    });
  });

  it("ignores a code it does not know", () => {
    expect(resolveError(axiosError(401, { code: "BRAND_NEW" })).source).toBe("status");
  });

  it("recognises a timeout and a dropped connection when there is no response", () => {
    expect(resolveError({ code: "ECONNABORTED", message: "timeout of 10000ms exceeded" }).code).toBe("TIMEOUT");
    expect(resolveError({ code: "ERR_NETWORK", message: "Network Error" }).code).toBe("NETWORK_ERROR");
    expect(resolveError("Network Error").code).toBe("NETWORK_ERROR");
  });

  it("passes a short, clean backend message through for validation-style statuses", () => {
    const r = resolveError(axiosError(400, { message: "Event date must be in the future" }));
    expect(r).toMatchObject({ source: "backend", message: "Event date must be in the future" });
  });

  it("never passes technical text through", () => {
    const r = resolveError(
      axiosError(409, { message: "pq: duplicate key value violates unique constraint users_email_key" }),
    );
    expect(r.source).toBe("status");
    expect(r.message).toBe(MESSAGES.CONFLICT.message);
  });

  it("uses the status when a response carries no known code", () => {
    expect(resolveError(axiosError(429)).code).toBe("RATE_LIMITED");
    expect(resolveError(axiosError(503)).code).toBe("SERVICE_UNAVAILABLE");
    expect(resolveError(axiosError(418)).code).toBe("UNKNOWN");
  });

  it("copes with nothing at all", () => {
    expect(resolveError(null).code).toBe("UNKNOWN");
    expect(resolveError(undefined).code).toBe("UNKNOWN");
  });
});

describe("looksSafe()", () => {
  it("accepts a plain sentence and refuses technical or oversized text", () => {
    expect(looksSafe("Event date must be in the future")).toBe(true);
    expect(looksSafe("pq: connection refused")).toBe(false);
    expect(looksSafe('{"error":"x"}')).toBe(false);
    expect(looksSafe("x".repeat(200))).toBe(false);
    expect(looksSafe(undefined)).toBe(false);
  });
});

// ==============================================================
// parseVoiced()
// ==============================================================

describe("parseVoiced()", () => {
  it("returns the shape parseError has always returned, for a known code", () => {
    const p = parseVoiced(axiosError(403, { code: "ACCOUNT_LOCKED" }));
    expect(p).toMatchObject({
      message: MESSAGES.ACCOUNT_LOCKED.message,
      severity: "warning",
      errorCode: "ACCOUNT_LOCKED",
    });
    expect(typeof p.title).toBe("string");
    expect(p.icon).toBeUndefined();
  });

  it("covers a dropped connection", () => {
    expect(parseVoiced({ message: "Network Error", code: "ERR_NETWORK" }).errorCode).toBe("NETWORK_ERROR");
  });

  it("steps aside when the catalogue is not sure, so the older mapping can answer", () => {
    expect(parseVoiced(axiosError(500))).toBeNull();
    expect(parseVoiced({ message: "something odd" })).toBeNull();
  });
});
