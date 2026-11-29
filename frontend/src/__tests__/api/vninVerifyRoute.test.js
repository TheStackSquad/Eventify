//frontend/src/__tests__/api/vninVerifyRoute.test.js

/** @jest-environment node */

jest.mock("next/server", () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({ body, status: init?.status ?? 200 })),
  },
}));

const mockRequireUser = jest.fn();
jest.mock("@/utils/server/requireUser", () => ({
  requireUser: (...args) => mockRequireUser(...args),
}));

const mockLookupVnin = jest.fn();
let mockSandbox = false;
jest.mock("@/utils/server/dojah", () => {
  const actual = jest.requireActual("@/utils/server/dojah");
  return { ...actual, lookupVnin: (...args) => mockLookupVnin(...args), isSandbox: () => mockSandbox };
});

const { ProviderError } = jest.requireActual("@/utils/server/dojah");
const { verifyProof } = require("@/utils/server/verificationProof");
const { POST } = require("@/app/api/vnin-verify/route");

const SECRET = "0123456789abcdef0123456789abcdef";
const VNIN = "AB012345678910YZ";
let counter = 0;
const newUser = () => ({ id: `22222222-2222-4222-8222-${String(++counter).padStart(12, "0")}` });
const req = (body) => ({ json: jest.fn(async () => body) });
const badJsonReq = () => ({
  json: jest.fn(async () => {
    throw new SyntaxError("Unexpected token");
  }),
});

let user;
let errorSpy;
let logSpy;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.VERIFICATION_PROOF_SECRET = SECRET;
  mockSandbox = false;
  user = newUser();
  mockRequireUser.mockResolvedValue(user);
  mockLookupVnin.mockResolvedValue({ firstName: "ADA", middleName: "CHIOMA", lastName: "OBI" });
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
  logSpy.mockRestore();
});

describe("authentication and rate limit", () => {
  it("answers 401 and never calls the provider without a session", async () => {
    mockRequireUser.mockResolvedValue(null);
    const res = await POST(req({ vnin: VNIN }));
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, verified: false, code: "AUTH_REQUIRED" });
    expect(mockLookupVnin).not.toHaveBeenCalled();
  });

  it("allows 5 attempts in ten minutes and refuses the 6th", async () => {
    for (let i = 0; i < 5; i += 1) expect((await POST(req({ vnin: VNIN }))).status).toBe(200);
    const res = await POST(req({ vnin: VNIN }));
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RATE_LIMITED");
    expect(mockLookupVnin).toHaveBeenCalledTimes(5);
  });

  it("counts attempts per user", async () => {
    for (let i = 0; i < 5; i += 1) await POST(req({ vnin: VNIN }));
    mockRequireUser.mockResolvedValue(newUser());
    expect((await POST(req({ vnin: VNIN }))).status).toBe(200);
  });
});

describe("input validation", () => {
  it("rejects a body that is not JSON", async () => {
    const res = await POST(badJsonReq());
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("BAD_REQUEST");
    expect(mockLookupVnin).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", ""],
    ["too short", "AB1234"],
    ["digits only", "0123456789012345"],
    ["letters only", "ABCDEFGHIJKLMNOP"],
    ["one character too long", `${VNIN}X`],
    ["null", null],
    ["undefined", undefined],
  ])("rejects %s without calling the provider", async (_label, vnin) => {
    const res = await POST(req({ vnin }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("BAD_FORMAT");
    expect(mockLookupVnin).not.toHaveBeenCalled();
  });

  it("normalizes case, spaces and hyphens before the lookup", async () => {
    const res = await POST(req({ vnin: "ab-012345678910-yz" }));
    expect(res.status).toBe(200);
    expect(mockLookupVnin).toHaveBeenCalledWith(VNIN);
  });
});

describe("a successful verification", () => {
  it("returns the verified names and only the last 4 characters of the vNIN", async () => {
    const res = await POST(req({ vnin: VNIN }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true, verified: true, firstName: "ADA", middleName: "CHIOMA", lastName: "OBI", last4: "10YZ",
    });
    expect(JSON.stringify(res.body)).not.toContain(VNIN);
  });

  it("issues a proof for this user with the names and last 4", async () => {
    const res = await POST(req({ vnin: VNIN }));
    expect(verifyProof(res.body.proof, { kind: "vnin", uid: user.id })).toMatchObject({
      fn: "ADA", mn: "CHIOMA", ln: "OBI", l4: "10YZ", env: "live",
    });
  });

  it("issues a proof that is useless to anyone else", async () => {
    const res = await POST(req({ vnin: VNIN }));
    expect(verifyProof(res.body.proof, { kind: "vnin", uid: "someone-else" })).toBeNull();
    expect(verifyProof(res.body.proof, { kind: "cac", uid: user.id })).toBeNull();
  });

  it("marks the proof as sandbox when the provider is in sandbox mode", async () => {
    mockSandbox = true;
    const res = await POST(req({ vnin: VNIN }));
    expect(verifyProof(res.body.proof).env).toBe("sandbox");
  });

  it("never puts the vNIN inside the proof", async () => {
    const res = await POST(req({ vnin: VNIN }));
    const payload = Buffer.from(res.body.proof.split(".")[0], "base64url").toString("utf8");
    expect(payload).not.toContain("AB012345678910");
  });
});

describe("provider failures", () => {
  it("answers 404 when the vNIN is unknown or expired", async () => {
    mockLookupVnin.mockRejectedValue(new ProviderError("NOT_FOUND", "no record", 404));
    const res = await POST(req({ vnin: VNIN }));
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/72 hours/);
  });

  it("answers 422 when the provider rejects the lookup", async () => {
    mockLookupVnin.mockRejectedValue(new ProviderError("PROVIDER_REJECTED", "bad", 422));
    expect((await POST(req({ vnin: VNIN }))).status).toBe(422);
  });

  it.each([["PROVIDER_ACCOUNT"], ["PROVIDER_UNREACHABLE"], ["PROVIDER_NOT_CONFIGURED"]])(
    "answers 503 with a generic message for %s",
    async (code) => {
      mockLookupVnin.mockRejectedValue(new ProviderError(code, "Dojah 402 wallet empty", 503));
      const res = await POST(req({ vnin: VNIN }));
      expect(res.status).toBe(503);
      expect(JSON.stringify(res.body)).not.toMatch(/dojah|wallet|402/i);
    },
  );

  it("answers 503 when the proof secret is missing", async () => {
    delete process.env.VERIFICATION_PROOF_SECRET;
    expect((await POST(req({ vnin: VNIN }))).status).toBe(503);
  });

  it("never writes the vNIN to the logs, on success or failure", async () => {
    await POST(req({ vnin: VNIN }));
    mockLookupVnin.mockRejectedValue(new ProviderError("PROVIDER_ACCOUNT", "boom", 503));
    await POST(req({ vnin: VNIN }));
    const logged = JSON.stringify([...errorSpy.mock.calls, ...logSpy.mock.calls]);
    expect(logged).not.toContain("AB012345678910");
  });
});