// frontend/src/__tests__/api/mutationGapsServer.test.js

/** @jest-environment node */
const crypto = require("node:crypto");
const { signProof, verifyProof } = require("@/utils/server/verificationProof");
const { isOwnBlobUrl, sanitizeFilename } = require("@/utils/server/blobPaths");
const { lookupVnin, ProviderError } = require("@/utils/server/dojah");
const { verifyBusiness } = require("@/utils/server/fastcac");

const SECRET = "0123456789abcdef0123456789abcdef";
const ME = "11111111-1111-4111-8111-111111111111";
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const failure = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
};

// ── Proofs, built by hand so every field can be wrong in a controlled way ─────
describe("verifyProof: gaps", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const claims = (over = {}) => ({ v: 1, kind: "vnin", uid: ME, iat: nowSeconds(), exp: nowSeconds() + 600, ...over });
  const craft = (payload, secret = SECRET) => {
    const body = Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload)).toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
    return `${body}.${sig}`;
  };

  beforeEach(() => {
    process.env.VERIFICATION_PROOF_SECRET = SECRET;
  });
  afterEach(() => {
    jest.useRealTimers();
    delete process.env.VERIFICATION_PROOF_SECRET;
  });

  it("the hand-made proof helper produces a proof the verifier accepts", () => {
    expect(verifyProof(craft(claims()))).toMatchObject({ kind: "vnin", uid: ME });
  });

  it("refuses a correctly signed proof when the secret is under 32 characters", () => {
    process.env.VERIFICATION_PROOF_SECRET = "short-secret";
    expect(verifyProof(craft(claims(), "short-secret"))).toBeNull();
  });

  it("refuses a signature of the wrong length without throwing", () => {
    const [payload, signature] = craft(claims()).split(".");
    expect(() => verifyProof(`${payload}.${signature.slice(0, 10)}`)).not.toThrow();
    expect(verifyProof(`${payload}.${signature.slice(0, 10)}`)).toBeNull();
    expect(verifyProof(`${payload}.${signature}AAAA`)).toBeNull();
  });

  it("refuses a signed payload that is not JSON, or that is JSON null", () => {
    expect(verifyProof(craft("not json"))).toBeNull();
    expect(() => verifyProof(craft("null"))).not.toThrow();
    expect(verifyProof(craft("null"))).toBeNull();
  });

  it("refuses another version, and a missing version", () => {
    expect(verifyProof(craft(claims({ v: 2 })))).toBeNull();
    const noVersion = claims();
    delete noVersion.v;
    expect(verifyProof(craft(noVersion))).toBeNull();
  });

  it("accepts a proof through the end of its last second, and not after", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-01-01T00:00:10.500Z"));
    const token = craft(claims({ exp: nowSeconds() }));
    expect(verifyProof(token)).not.toBeNull();
    jest.setSystemTime(new Date("2026-01-01T00:00:11.500Z"));
    expect(verifyProof(token)).toBeNull();
  });

  it("signProof and the hand-made proof agree on the format", () => {
    const token = signProof({ kind: "vnin", uid: ME });
    expect(token.split(".")).toHaveLength(2);
    expect(verifyProof(token, { kind: "vnin", uid: ME })).not.toBeNull();
  });
});

// ── Blob paths ───────────────────────────────────────────────────────────────
describe("blobPaths: gaps", () => {
  const prefix = `/users/${ME}/`;

  it("accepts the bare blob host as well as a subdomain", () => {
    expect(isOwnBlobUrl(`https://blob.vercel-storage.com/users/${ME}/a.jpg`, prefix)).toBe(true);
    expect(isOwnBlobUrl(`https://abc.public.blob.vercel-storage.com/users/${ME}/a.jpg`, prefix)).toBe(true);
  });

  it("refuses a host that only ends with the blob domain, without the dot", () => {
    expect(isOwnBlobUrl(`https://evilblob.vercel-storage.com/users/${ME}/a.jpg`, prefix)).toBe(false);
  });

  it.each([
    ["-.-a.jpg", "a.jpg"],
    [".-.x.png", "x.png"],
    ["..-..x", "x"],
  ])("removes every leading dot and dash from %p", (name, expected) => {
    expect(sanitizeFilename(name)).toBe(expected);
  });
});

// ── Dojah ────────────────────────────────────────────────────────────────────
describe("dojah client: gaps", () => {
  const VNIN = "AB012345678910YZ";
  const ENV = ["DOJAH_BASE_URL", "DOJAH_APP_ID", "DOJAH_SECRET_KEY"];
  const saved = {};

  beforeEach(() => {
    ENV.forEach((k) => {
      saved[k] = process.env[k];
      delete process.env[k];
    });
    process.env.DOJAH_APP_ID = "app";
    process.env.DOJAH_SECRET_KEY = "secret";
    global.fetch = jest.fn();
  });
  afterEach(() => {
    ENV.forEach((k) => {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    });
  });

  it("ProviderError carries its name, code and status", () => {
    const error = new ProviderError("NOT_FOUND", "no record", 404);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "ProviderError", code: "NOT_FOUND", message: "no record", status: 404 });
  });

  it("asks for JSON", async () => {
    global.fetch.mockResolvedValue(reply(200, { entity: { firstname: "A", surname: "B" } }));
    await lookupVnin(VNIN);
    expect(global.fetch.mock.calls[0][1].headers).toMatchObject({ Accept: "application/json" });
  });

  it("strips every trailing slash of the base URL", async () => {
    process.env.DOJAH_BASE_URL = "https://api.dojah.io///";
    global.fetch.mockResolvedValue(reply(200, { entity: { firstname: "A", surname: "B" } }));
    await lookupVnin(VNIN);
    expect(global.fetch.mock.calls[0][0]).toBe(`https://api.dojah.io/api/v1/kyc/vnin?vnin=${VNIN}`);
  });

  it("trims all three names", async () => {
    global.fetch.mockResolvedValue(reply(200, { entity: { firstname: " ADA ", middlename: " C ", surname: " OBI " } }));
    expect(await lookupVnin(VNIN)).toEqual({ firstName: "ADA", middleName: "C", lastName: "OBI" });
  });

  it.each([
    [{ firstname: "ADA", surname: "" }],
    [{ firstname: "", surname: "OBI" }],
    [{ firstname: "  ", surname: "OBI" }],
  ])("rejects a record with only one name: %p", async (entity) => {
    global.fetch.mockResolvedValue(reply(200, { entity }));
    expect(await failure(lookupVnin(VNIN))).toMatchObject({ code: "PROVIDER_REJECTED", status: 422 });
  });

  it("rejects a 200 answer whose body cannot be read, as a ProviderError", async () => {
    global.fetch.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    });
    const error = await failure(lookupVnin(VNIN));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ code: "PROVIDER_REJECTED", status: 422 });
  });
});

// ── FastCAC ──────────────────────────────────────────────────────────────────
describe("fastcac client: gaps", () => {
  const base = { number: "1234567", type: "RC", name: "Ada Kitchen", idempotencyKey: "k1" };
  beforeEach(() => {
    process.env.FASTCAC_API_KEY = "fc_test_abc";
    global.fetch = jest.fn();
  });
  afterEach(() => {
    delete process.env.FASTCAC_API_KEY;
  });

  it("asks for JSON", async () => {
    global.fetch.mockResolvedValue(reply(200, { checks: { number_found: true } }));
    await verifyBusiness(base);
    expect(global.fetch.mock.calls[0][1].headers).toMatchObject({ Accept: "application/json" });
  });

  it.each([["ok"], [5], [true]])("fails closed on a 200 whose body is %p, not an object", async (body) => {
    global.fetch.mockResolvedValue(reply(200, body));
    expect(await failure(verifyBusiness(base))).toMatchObject({ code: "PROVIDER_UNREACHABLE", status: 502 });
  });

  it("reads 'unknown' when an error body has no error object", async () => {
    global.fetch.mockResolvedValue(reply(400, {}));
    expect(await failure(verifyBusiness(base))).toMatchObject({ code: "PROVIDER_REJECTED", message: "FastCAC 400 unknown" });
    global.fetch.mockResolvedValue(reply(402, {}));
    expect(await failure(verifyBusiness(base))).toMatchObject({ code: "PROVIDER_ACCOUNT", message: "FastCAC 402 unknown" });
  });

  it("puts the provider's code in the 400 message", async () => {
    global.fetch.mockResolvedValue(reply(400, { error: { code: "invalid_name" } }));
    expect((await failure(verifyBusiness(base))).message).toBe("FastCAC 400 invalid_name");
  });
});

// ── Session check ────────────────────────────────────────────────────────────
describe("requireUser: gaps", () => {
  const ENV = ["AUTH_CHECK_URL", "NEXT_PUBLIC_API_URL"];
  const saved = {};
  beforeEach(() => {
    ENV.forEach((k) => {
      saved[k] = process.env[k];
      delete process.env[k];
    });
    global.fetch = jest.fn().mockResolvedValue(reply(200, { user: { id: "u1" } }));
  });
  afterEach(() => {
    ENV.forEach((k) => {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    });
  });
  const load = () => {
    jest.resetModules();
    return require("@/utils/server/requireUser").requireUser;
  };
  const requestWith = (cookie) => ({ headers: { get: (n) => (n.toLowerCase() === "cookie" ? cookie : null) } });

  it("keeps a raw = inside the token value", async () => {
    await load()(requestWith("theme=dark; access_token=abc=="));
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer abc==");
  });

  it("asks the backend for JSON", async () => {
    await load()(requestWith("access_token=t"));
    expect(global.fetch.mock.calls[0][1].headers.Accept).toBe("application/json");
  });
});