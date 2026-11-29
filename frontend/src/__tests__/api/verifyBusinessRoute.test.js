//frontend/src/__tests__/api/verifyBusinessRoute.test.js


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

const mockVerifyBusiness = jest.fn();
let mockTestKey = false;
jest.mock("@/utils/server/fastcac", () => ({
  verifyBusiness: (...args) => mockVerifyBusiness(...args),
  isTestKey: () => mockTestKey,
}));

const { ProviderError } = require("@/utils/server/dojah");
const { signProof, verifyProof } = require("@/utils/server/verificationProof");
const { POST } = require("@/app/api/verify-business/route");

const SECRET = "0123456789abcdef0123456789abcdef";
let counter = 0;
const newUser = () => ({ id: `33333333-3333-4333-8333-${String(++counter).padStart(12, "0")}` });

const identity = (uid, over = {}, ttl) =>
  signProof({ kind: "vnin", uid, fn: "Ada", mn: "", ln: "Obi", l4: "12CD", env: "live", ...over }, ttl);
const bodyFor = (user, over = {}) => ({
  cacNumber: "RC1234567",
  businessName: "Ada Kitchen",
  vninProof: identity(user.id),
  ...over,
});
const req = (body) => ({ json: jest.fn(async () => body) });
const badJsonReq = () => ({
  json: jest.fn(async () => {
    throw new SyntaxError("bad");
  }),
});

const PRE = { found: true, active: true, status: "ACTIVE", registeredName: "ADA FOODS LIMITED", officers: [] };
const withOfficer = (over = {}) => ({ ...PRE, officers: [{ matched: true, roles: ["director"] }], ...over });
// The free call has no officers; the paid call has one.
const registry = async ({ officers }) => (officers ? withOfficer() : PRE);

let user;
let errorSpy;

beforeEach(() => {
  process.env.VERIFICATION_PROOF_SECRET = SECRET;
  mockTestKey = false;
  user = newUser();
  mockRequireUser.mockResolvedValue(user);
  mockVerifyBusiness.mockReset();
  mockVerifyBusiness.mockImplementation(registry);
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => errorSpy.mockRestore());

describe("authentication, rate limit and input", () => {
  it("answers 401 without a session", async () => {
    mockRequireUser.mockResolvedValue(null);
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(401);
    expect(mockVerifyBusiness).not.toHaveBeenCalled();
  });

  it("allows 5 attempts an hour and refuses the 6th without calling the provider", async () => {
    for (let i = 0; i < 5; i += 1) expect((await POST(req(bodyFor(user)))).status).toBe(200);
    const before = mockVerifyBusiness.mock.calls.length;
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(429);
    expect(mockVerifyBusiness.mock.calls.length).toBe(before);
  });

  it("rejects a body that is not JSON", async () => {
    expect((await POST(badJsonReq())).status).toBe(400);
  });

  it.each([
    ["too few digits", "RC1234"],
    ["too many digits", "RC123456789"],
    ["an unknown prefix", "XX1234567"],
    ["no prefix", "1234567"],
    ["empty", ""],
  ])("rejects %s", async (_label, cacNumber) => {
    const res = await POST(req(bodyFor(user, { cacNumber })));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("BAD_FORMAT");
    expect(mockVerifyBusiness).not.toHaveBeenCalled();
  });

  it("normalizes the number before asking the registry", async () => {
    await POST(req(bodyFor(user, { cacNumber: "rc-123 4567" })));
    expect(mockVerifyBusiness.mock.calls[0][0]).toMatchObject({ number: "1234567", type: "RC" });
  });

  it.each([
    ["missing", undefined],
    ["blank", "   "],
    ["a single character", "A"],
  ])("needs a business name (%s)", async (_label, businessName) => {
    const res = await POST(req(bodyFor(user, { businessName })));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("NAME_REQUIRED");
    expect(mockVerifyBusiness).not.toHaveBeenCalled();
  });
});

describe("the vNIN proof comes first", () => {
  it.each([
    ["missing", (u) => undefined],
    ["garbage", (u) => "not-a-proof"],
    ["another user's", (u) => identity("someone-else")],
    ["expired", (u) => identity(u.id, {}, -60)],
    ["of the wrong kind", (u) => signProof({ kind: "cac", uid: u.id, rc: "RC1234567", cn: "X", om: true, env: "live" })],
  ])("answers 403 when the proof is %s", async (_label, makeProof) => {
    const res = await POST(req(bodyFor(user, { vninProof: makeProof(user) })));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("IDENTITY_REQUIRED");
    expect(mockVerifyBusiness).not.toHaveBeenCalled();
  });
});

describe("the free check protects the wallet", () => {
  it("stops with 404 when the number is not found, after one free call", async () => {
    mockVerifyBusiness.mockImplementation(async () => ({ ...PRE, found: false, active: false }));
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(404);
    expect(mockVerifyBusiness).toHaveBeenCalledTimes(1);
    expect(mockVerifyBusiness.mock.calls[0][0].officers).toBeUndefined();
  });

  it("stops with 422 when the business is not active, and says what CAC reports", async () => {
    mockVerifyBusiness.mockImplementation(async () => ({ ...PRE, active: false, status: "DISSOLVED" }));
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("NOT_ACTIVE");
    expect(res.body.message).toMatch(/DISSOLVED/);
    expect(mockVerifyBusiness).toHaveBeenCalledTimes(1);
  });

  it("sends no personal names on the free call", async () => {
    await POST(req(bodyFor(user)));
    const free = mockVerifyBusiness.mock.calls[0][0];
    expect(free).toMatchObject({ number: "1234567", type: "RC", name: "Ada Kitchen" });
    expect(free.officers).toBeUndefined();
  });

  it("asks the paid question with the registered name and only the verified person", async () => {
    await POST(req(bodyFor(user)));
    expect(mockVerifyBusiness.mock.calls[1][0]).toMatchObject({
      number: "1234567", type: "RC", name: "ADA FOODS LIMITED", officers: ["Ada Obi"],
    });
  });

  it("uses different idempotency keys for the two calls, with no personal data in them", async () => {
    await POST(req(bodyFor(user)));
    const [free, paid] = mockVerifyBusiness.mock.calls.map((c) => c[0].idempotencyKey);
    expect(free).toMatch(/^cac:.+:RC1234567:free:\d+$/);
    expect(paid).toMatch(/^cac:.+:RC1234567:officers:\d+$/);
    expect(`${free}${paid}`).not.toMatch(/Ada|Obi|Kitchen/);
  });
});

describe("the owner must be on the record", () => {
  it("answers 403 and issues no proof when the person is not listed", async () => {
    mockVerifyBusiness.mockImplementation(async ({ officers }) =>
      officers ? withOfficer({ officers: [{ matched: false, roles: [] }] }) : PRE,
    );
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("OWNER_MISMATCH");
    expect(res.body.proof).toBeUndefined();
  });

  it("does not accept a secretary-only match", async () => {
    mockVerifyBusiness.mockImplementation(async ({ officers }) =>
      officers ? withOfficer({ officers: [{ matched: true, roles: ["secretary"] }] }) : PRE,
    );
    expect((await POST(req(bodyFor(user)))).status).toBe(403);
  });

  it.each(["proprietor", "partner", "trustee", "director", "shareholder", "psc"])(
    "accepts the role %s",
    async (role) => {
      mockVerifyBusiness.mockImplementation(async ({ officers }) =>
        officers ? withOfficer({ officers: [{ matched: true, roles: [role] }] }) : PRE,
      );
      expect((await POST(req(bodyFor(user)))).status).toBe(200);
    },
  );

  it("accepts a person who is both secretary and director", async () => {
    mockVerifyBusiness.mockImplementation(async ({ officers }) =>
      officers ? withOfficer({ officers: [{ matched: true, roles: ["secretary", "director"] }] }) : PRE,
    );
    expect((await POST(req(bodyFor(user)))).status).toBe(200);
  });
});

describe("a successful verification", () => {
  it("returns the registry's name, not the name the user typed", async () => {
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true, verified: true, companyName: "ADA FOODS LIMITED", registrationNumber: "RC1234567", status: "ACTIVE",
    });
  });

  it("issues a proof for this user with the number, the registered name and the roles", async () => {
    const res = await POST(req(bodyFor(user)));
    expect(verifyProof(res.body.proof, { kind: "cac", uid: user.id })).toMatchObject({
      rc: "RC1234567", cn: "ADA FOODS LIMITED", om: true, rl: ["director"], env: "live",
    });
  });

  it("issues a proof that is useless to another user", async () => {
    const res = await POST(req(bodyFor(user)));
    expect(verifyProof(res.body.proof, { kind: "cac", uid: "someone-else" })).toBeNull();
  });

  it("maps the BN prefix to the right register", async () => {
    const res = await POST(req(bodyFor(user, { cacNumber: "BN1234567" })));
    expect(mockVerifyBusiness.mock.calls[0][0]).toMatchObject({ type: "BN" });
    expect(verifyProof(res.body.proof).rc).toBe("BN1234567");
  });
});

describe("test mode", () => {
  it("looks up the fictional officer and marks the proof as sandbox", async () => {
    mockTestKey = true;
    const res = await POST(req({ ...bodyFor(user), vninProof: identity(user.id, { fn: "Chidi", ln: "Eze" }) }));
    expect(mockVerifyBusiness.mock.calls[1][0].officers).toEqual(["Ada Obi"]);
    expect(verifyProof(res.body.proof).env).toBe("sandbox");
  });

  it("uses the verified person's real names in live mode", async () => {
    await POST(req({ ...bodyFor(user), vninProof: identity(user.id, { fn: "Chidi", ln: "Eze" }) }));
    expect(mockVerifyBusiness.mock.calls[1][0].officers).toEqual(["Chidi Eze"]);
  });
});

describe("provider failures", () => {
  it.each([
    ["PROVIDER_REJECTED", 422],
    ["PROVIDER_ACCOUNT", 503],
    ["PROVIDER_UNREACHABLE", 503],
    ["PROVIDER_NOT_CONFIGURED", 503],
  ])("%s becomes HTTP %i with a generic message", async (code, status) => {
    mockVerifyBusiness.mockRejectedValue(new ProviderError(code, "FastCAC 402 insufficient_balance", 503));
    const res = await POST(req(bodyFor(user)));
    expect(res.status).toBe(status);
    expect(JSON.stringify(res.body)).not.toMatch(/fastcac|402|balance/i);
  });

  it("answers 503 for an unexpected error", async () => {
    mockVerifyBusiness.mockRejectedValue(new Error("boom"));
    expect((await POST(req(bodyFor(user)))).status).toBe(503);
  });
});