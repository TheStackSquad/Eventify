// frontend/src/__tests__/api/mutationGapsRoutes.test.js

/** @jest-environment node */

jest.mock("next/server", () => ({
  NextResponse: { json: jest.fn((body, init) => ({ body, status: init?.status })) },
}));

const mockRequireUser = jest.fn();
jest.mock("@/utils/server/requireUser", () => ({
  requireUser: (...args) => mockRequireUser(...args),
}));

const mockLookupVnin = jest.fn();
jest.mock("@/utils/server/dojah", () => {
  const actual = jest.requireActual("@/utils/server/dojah");
  return { ...actual, lookupVnin: (...args) => mockLookupVnin(...args), isSandbox: () => false };
});

const mockVerifyBusiness = jest.fn();
jest.mock("@/utils/server/fastcac", () => ({
  verifyBusiness: (...args) => mockVerifyBusiness(...args),
  isTestKey: () => false,
}));

jest.mock("@vercel/blob", () => ({ put: jest.fn(), del: jest.fn() }));

const { put, del } = require("@vercel/blob");
const { ProviderError } = jest.requireActual("@/utils/server/dojah");
const { signProof } = require("@/utils/server/verificationProof");
const vnin = require("@/app/api/vnin-verify/route");
const business = require("@/app/api/verify-business/route");
const vendorImage = require("@/app/api/vendor-image/route");

const SECRET = "0123456789abcdef0123456789abcdef";
const VNIN = "AB012345678910YZ";
let counter = 0;
const newUser = () => ({ id: `44444444-4444-4444-8444-${String(++counter).padStart(12, "0")}` });
const req = (body) => ({ json: jest.fn(async () => body) });
const badJsonReq = () => ({
  json: jest.fn(async () => {
    throw new SyntaxError("bad");
  }),
});

let user;
let errorSpy;
let logSpy;

const PRE = { found: true, active: true, status: "ACTIVE", registeredName: "ADA FOODS LIMITED", officers: [] };
const registry = async ({ officers }) => (officers ? { ...PRE, officers: [{ matched: true, roles: ["director"] }] } : PRE);
const identity = (uid) => signProof({ kind: "vnin", uid, fn: "Ada", mn: "", ln: "Obi", l4: "12CD", env: "live" });
const bizBody = (u, over = {}) => ({ cacNumber: "RC1234567", businessName: "Ada Kitchen", vninProof: identity(u.id), ...over });
const startClock = (iso) => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(iso));
};
const moveTo = (iso) => jest.setSystemTime(new Date(iso));

beforeEach(() => {
  jest.clearAllMocks();
  process.env.VERIFICATION_PROOF_SECRET = SECRET;
  user = newUser();
  mockRequireUser.mockReset();
  mockRequireUser.mockResolvedValue(user);
  mockLookupVnin.mockReset();
  mockLookupVnin.mockResolvedValue({ firstName: "ADA", middleName: "CHIOMA", lastName: "OBI" });
  mockVerifyBusiness.mockReset();
  mockVerifyBusiness.mockImplementation(registry);
  put.mockReset();
  del.mockReset();
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  errorSpy.mockRestore();
  logSpy.mockRestore();
});

// ── Both verify routes ───────────────────────────────────────────────────────
describe("the verify routes run on the Node.js runtime (the proof needs node:crypto)", () => {
  it.each([["vnin-verify", vnin], ["verify-business", business]])("%s", (_name, route) => {
    expect(route.runtime).toBe("nodejs");
  });
});

describe("vnin-verify: every failure is explicit", () => {
  const cases = [
    ["no session", 401, "AUTH_REQUIRED", async () => { mockRequireUser.mockResolvedValue(null); return vnin.POST(req({ vnin: VNIN })); }],
    ["a body that is not JSON", 400, "BAD_REQUEST", async () => vnin.POST(badJsonReq())],
    ["a null body", 400, "BAD_FORMAT", async () => vnin.POST(req(null))],
    ["two extra letters in front", 400, "BAD_FORMAT", async () => vnin.POST(req({ vnin: `ZZ${VNIN}` }))],
    ["an unexpected error", 503, "UNAVAILABLE", async () => { mockLookupVnin.mockRejectedValue(new Error("boom")); return vnin.POST(req({ vnin: VNIN })); }],
  ];

  it.each(cases)("%s", async (_label, status, code, run) => {
    const res = await run();
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ success: false, verified: false, code });
    expect(res.body.message).toMatch(/\S/);
    expect(res.body.proof).toBeUndefined();
  });

  it("logs a provider error by its code only, and anything else by its message", async () => {
    mockLookupVnin.mockRejectedValue(new ProviderError("PROVIDER_ACCOUNT", "boom", 503));
    await vnin.POST(req({ vnin: VNIN }));
    expect(errorSpy).toHaveBeenCalledWith("VNIN_PROVIDER_ERROR:", "PROVIDER_ACCOUNT");
    mockLookupVnin.mockRejectedValue(new Error("kaboom"));
    await vnin.POST(req({ vnin: VNIN }));
    expect(errorSpy).toHaveBeenCalledWith("VNIN_VERIFY_ERROR:", "kaboom");
  });

  it("blocks for the whole 10 minutes, then allows again", async () => {
    startClock("2026-01-01T00:00:00Z");
    for (let i = 0; i < 5; i += 1) expect((await vnin.POST(req({ vnin: VNIN }))).status).toBe(200);
    expect((await vnin.POST(req({ vnin: VNIN }))).status).toBe(429);
    moveTo("2026-01-01T00:09:59Z");
    expect((await vnin.POST(req({ vnin: VNIN }))).status).toBe(429);
    moveTo("2026-01-01T00:10:01Z");
    expect((await vnin.POST(req({ vnin: VNIN }))).status).toBe(200);
  });
});

describe("verify-business: every failure is explicit", () => {
  const cases = [
    ["no session", 401, "AUTH_REQUIRED", async (u) => { mockRequireUser.mockResolvedValue(null); return business.POST(req(bizBody(u))); }],
    ["a body that is not JSON", 400, "BAD_REQUEST", async () => business.POST(badJsonReq())],
    ["a null body", 400, "BAD_FORMAT", async () => business.POST(req(null))],
    ["an extra prefix", 400, "BAD_FORMAT", async (u) => business.POST(req(bizBody(u, { cacNumber: "XXRC1234567" })))],
    ["a business name of one character", 400, "NAME_REQUIRED", async (u) => business.POST(req(bizBody(u, { businessName: "A" })))],
    ["no vNIN proof", 403, "IDENTITY_REQUIRED", async (u) => business.POST(req(bizBody(u, { vninProof: undefined })))],
    ["an unknown number", 404, "NOT_FOUND", async (u) => { mockVerifyBusiness.mockImplementation(async () => ({ ...PRE, found: false, active: false })); return business.POST(req(bizBody(u))); }],
    ["an inactive business", 422, "NOT_ACTIVE", async (u) => { mockVerifyBusiness.mockImplementation(async () => ({ ...PRE, active: false, status: "DISSOLVED" })); return business.POST(req(bizBody(u))); }],
    ["an owner who is not listed", 403, "OWNER_MISMATCH", async (u) => { mockVerifyBusiness.mockImplementation(async ({ officers }) => (officers ? { ...PRE, officers: [{ matched: false, roles: [] }] } : PRE)); return business.POST(req(bizBody(u))); }],
    ["an owner list that comes back empty", 403, "OWNER_MISMATCH", async (u) => { mockVerifyBusiness.mockImplementation(async ({ officers }) => (officers ? { ...PRE, officers: [] } : PRE)); return business.POST(req(bizBody(u))); }],
    ["a provider outage", 503, null, async (u) => { mockVerifyBusiness.mockRejectedValue(new ProviderError("PROVIDER_UNREACHABLE", "FastCAC unreachable.", 502)); return business.POST(req(bizBody(u))); }],
    ["an unexpected error", 503, "UNAVAILABLE", async (u) => { mockVerifyBusiness.mockRejectedValue(new Error("boom")); return business.POST(req(bizBody(u))); }],
  ];

  it.each(cases)("%s", async (_label, status, code, run) => {
    const res = await run(user);
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ success: false, verified: false, ...(code ? { code } : {}) });
    expect(res.body.message).toMatch(/\S/);
    expect(res.body.proof).toBeUndefined();
  });

  it("accepts a business name of exactly two characters", async () => {
    expect((await business.POST(req(bizBody(user, { businessName: "AB" })))).status).toBe(200);
  });

  it("names the status CAC reports, or says not active when it reports none", async () => {
    mockVerifyBusiness.mockImplementation(async () => ({ ...PRE, active: false, status: "" }));
    const res = await business.POST(req(bizBody(user)));
    expect(res.body.message).toMatch(/not active/);
  });

  it("logs a provider error by its code and message, and anything else by its message", async () => {
    mockVerifyBusiness.mockRejectedValue(new ProviderError("PROVIDER_ACCOUNT", "FastCAC 402 insufficient_balance", 503));
    await business.POST(req(bizBody(user)));
    expect(errorSpy).toHaveBeenCalledWith("CAC_PROVIDER_ERROR:", "PROVIDER_ACCOUNT", "FastCAC 402 insufficient_balance");
    mockVerifyBusiness.mockRejectedValue(new Error("kaboom"));
    await business.POST(req(bizBody(user)));
    expect(errorSpy).toHaveBeenCalledWith("CAC_VERIFY_ERROR:", "kaboom");
  });

  it("blocks for the whole hour, then allows again", async () => {
    startClock("2026-01-01T00:00:00Z");
    const body = bizBody(user);
    for (let i = 0; i < 5; i += 1) expect((await business.POST(req(body))).status).toBe(200);
    expect((await business.POST(req(body))).status).toBe(429);
    moveTo("2026-01-01T00:59:59Z");
    expect((await business.POST(req(body))).status).toBe(429);
    moveTo("2026-01-01T01:00:01Z");
    expect((await business.POST(req(body))).status).toBe(200);
  });

  it("keys the provider calls by the minute, so a retry inside a minute is not charged twice", async () => {
    startClock("2026-01-01T00:00:30Z");
    const body = bizBody(user);
    await business.POST(req(body));
    const bucket = Math.floor(Date.now() / 60000);
    expect(mockVerifyBusiness.mock.calls[0][0].idempotencyKey).toBe(`cac:${user.id}:RC1234567:free:${bucket}`);
    expect(mockVerifyBusiness.mock.calls[1][0].idempotencyKey).toBe(`cac:${user.id}:RC1234567:officers:${bucket}`);

    moveTo("2026-01-01T00:00:50Z"); // same minute: same keys
    await business.POST(req(body));
    expect(mockVerifyBusiness.mock.calls[2][0].idempotencyKey).toBe(`cac:${user.id}:RC1234567:free:${bucket}`);

    moveTo("2026-01-01T00:01:05Z"); // next minute: new keys
    await business.POST(req(body));
    expect(mockVerifyBusiness.mock.calls[4][0].idempotencyKey).toBe(`cac:${user.id}:RC1234567:free:${bucket + 1}`);
  });
});

// ── vendor-image ─────────────────────────────────────────────────────────────
describe("vendor-image route: gaps", () => {
  const USER = "11111111-1111-4111-8111-111111111111";
  const OTHER = "00000000-0000-4000-8000-000000000002";
  const VENDOR_UUID = "550e8400-e29b-41d4-a716-446655440000";
  const BLOB = `https://abc.public.blob.vercel-storage.com/vendor-images/${USER}/logo.jpg`;
  const file = (over = {}) => ({ size: 1024 * 1024, type: "image/jpeg", name: "logo.jpg", ...over });
  const post = (fields) => ({ formData: jest.fn(async () => ({ get: (k) => fields[k] ?? null })) });
  const remove = (body) => ({ json: jest.fn(async () => body) });
  const own = (host = "abc.public.blob.vercel-storage.com", prefixId = USER, proto = "https") =>
    `${proto}://${host}/vendor-images/${prefixId}/logo.jpg`;

  beforeEach(() => {
    mockRequireUser.mockResolvedValue({ id: USER });
    put.mockResolvedValue({ url: BLOB, pathname: `vendor-images/${USER}/logo.jpg` });
    del.mockResolvedValue(undefined);
  });

  describe("signed out", () => {
    it("POST and DELETE answer 401 with the message", async () => {
      mockRequireUser.mockResolvedValue(null);
      const a = await vendorImage.POST(post({ file: file() }));
      const b = await vendorImage.DELETE(remove({ url: BLOB }));
      expect(a).toEqual({ body: { error: "Authentication required." }, status: 401 });
      expect(b).toEqual({ body: { error: "Authentication required." }, status: 401 });
      expect(put).not.toHaveBeenCalled();
      expect(del).not.toHaveBeenCalled();
    });
  });

  describe("POST", () => {
    it("answers 200 with the stored file", async () => {
      const res = await vendorImage.POST(post({ file: file() }));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ url: BLOB, filename: `vendor-images/${USER}/logo.jpg`, size: 1024 * 1024, contentType: "image/jpeg" });
    });

    it.each([[`${VENDOR_UUID}0`], [`0${VENDOR_UUID}`], ["short"], ["../../x"]])("rejects the vendor id %p", async (vendorId) => {
      const res = await vendorImage.POST(post({ file: file(), vendorId }));
      expect(res).toEqual({ body: { error: "Invalid vendor id." }, status: 400 });
      expect(put).not.toHaveBeenCalled();
    });

    it("accepts a real vendor id", async () => {
      expect((await vendorImage.POST(post({ file: file(), vendorId: VENDOR_UUID }))).status).toBe(200);
    });

    it("lists the allowed types, separated by commas", async () => {
      const res = await vendorImage.POST(post({ file: file({ type: "image/svg+xml" }) }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Invalid file type. Allowed: image/jpeg, image/jpg, image/png, image/webp, image/gif");
    });

    it.each([
      ["Photo.JPG", "photo.jpg"],
      ["-.-Photo.JPG", "photo.jpg"],
      ["my banner (1).png", "my_banner__1_.png"],
      ["...", "upload"],
      ["---", "upload"],
      ["../../etc/passwd.jpg", "_._etc_passwd.jpg"],
    ])("stores %p as %p", async (name, expected) => {
      await vendorImage.POST(post({ file: file({ name }) }));
      expect(put.mock.calls[0][0]).toBe(`vendor-images/${USER}/${expected}`);
    });

    it("keeps only the last 100 characters of a long name", async () => {
      await vendorImage.POST(post({ file: file({ name: `${"a".repeat(150)}.jpg` }) }));
      expect(put.mock.calls[0][0]).toBe(`vendor-images/${USER}/${"a".repeat(96)}.jpg`);
    });

    it("answers 500 for an error that has no message", async () => {
      put.mockRejectedValue({});
      const res = await vendorImage.POST(post({ file: file() }));
      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Failed to upload vendor image. Please try again.");
    });

    it("maps a rate limit to 429 and a quota to 507", async () => {
      put.mockRejectedValue(new Error("rate limit hit"));
      expect((await vendorImage.POST(post({ file: file() }))).status).toBe(429);
      put.mockRejectedValue(new Error("quota exceeded"));
      expect((await vendorImage.POST(post({ file: file() }))).status).toBe(507);
    });
  });

  describe("DELETE", () => {
    it("answers 200 and echoes the url", async () => {
      const res = await vendorImage.DELETE(remove({ url: BLOB }));
      expect(res).toEqual({ body: { message: "Vendor image deleted successfully", url: BLOB }, status: 200 });
      expect(del).toHaveBeenCalledWith(BLOB);
    });

    it("accepts the bare blob host", async () => {
      expect((await vendorImage.DELETE(remove({ url: own("blob.vercel-storage.com") }))).status).toBe(200);
    });

    it("refuses a url that cannot be parsed, with the message", async () => {
      const res = await vendorImage.DELETE(remove({ url: "not a url" }));
      expect(res).toEqual({ body: { error: "Invalid Vercel Blob URL" }, status: 400 });
      expect(del).not.toHaveBeenCalled();
    });

    it.each([
      ["another host with the right folder", own("evil.com")],
      ["a host that ends the same but is not a subdomain", own("evilblob.vercel-storage.com")],
      ["plain http on the right host", own("abc.public.blob.vercel-storage.com", USER, "http")],
      ["another user's folder", own("abc.public.blob.vercel-storage.com", OTHER)],
    ])("refuses %s", async (_label, url) => {
      const res = await vendorImage.DELETE(remove({ url }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Invalid Vercel Blob URL");
      expect(del).not.toHaveBeenCalled();
    });

    it.each([[undefined], [""], [42], [null]])("needs a url (got %p)", async (url) => {
      const res = await vendorImage.DELETE(remove({ url }));
      expect(res).toEqual({ body: { error: "Image URL is required" }, status: 400 });
    });

    it("answers 404 when the file is already gone, and 500 for an error without a message", async () => {
      del.mockRejectedValue(new Error("Blob not found"));
      expect(await vendorImage.DELETE(remove({ url: BLOB }))).toEqual({
        body: { error: "Image not found or already deleted" },
        status: 404,
      });
      del.mockRejectedValue({});
      const res = await vendorImage.DELETE(remove({ url: BLOB }));
      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Failed to delete vendor image");
    });
  });
});