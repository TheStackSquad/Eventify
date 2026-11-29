//frontend/src/__tests__/api/verificationProof.test.js rateLimit.test.js

/** @jest-environment node */
const crypto = require("node:crypto");
const { signProof, verifyProof } = require("@/utils/server/verificationProof");

const SECRET = "0123456789abcdef0123456789abcdef";
const OTHER_SECRET = "fedcba9876543210fedcba9876543210";
const UID = "11111111-1111-4111-8111-111111111111";
const CLAIMS = { kind: "vnin", uid: UID, fn: "Ada", mn: "Chioma", ln: "Obi", l4: "12CD", env: "live" };

const decode = (token) =>
  JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
const good = () => signProof(CLAIMS);
const flipSignature = (token) => {
  const [payload, sig] = token.split(".");
  return `${payload}.${sig.slice(0, 4)}${sig[4] === "A" ? "B" : "A"}${sig.slice(5)}`;
};

beforeEach(() => {
  process.env.VERIFICATION_PROOF_SECRET = SECRET;
});
afterAll(() => {
  delete process.env.VERIFICATION_PROOF_SECRET;
});

describe("proof format (must match backend/pkg/handlers/vendor/verification.go)", () => {
  it("is two base64url parts without padding", () => {
    expect(signProof(CLAIMS)).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("carries version 1, every claim and a 2 hour lifetime", () => {
    const payload = decode(signProof(CLAIMS));
    expect(payload).toMatchObject({ v: 1, ...CLAIMS });
    expect(payload.exp - payload.iat).toBe(7200);
  });

  it("honours a custom lifetime", () => {
    const payload = decode(signProof(CLAIMS, 60));
    expect(payload.exp - payload.iat).toBe(60);
  });

  it("signs the payload part with HMAC-SHA256 and the shared secret", () => {
    const [payload, signature] = signProof(CLAIMS).split(".");
    expect(signature).toBe(
      crypto.createHmac("sha256", SECRET).update(payload).digest("base64url"),
    );
  });
});

describe("verifyProof", () => {
  it("returns the claims of a good proof", () => {
    expect(verifyProof(good())).toMatchObject(CLAIMS);
  });

  it("accepts a proof that matches the expected kind and user", () => {
    expect(verifyProof(good(), { kind: "vnin", uid: UID })).not.toBeNull();
  });

  it.each([
    [
      "a tampered payload",
      () => {
        const token = good();
        const forged = Buffer.from(JSON.stringify({ ...decode(token), ln: "Hacker" })).toString("base64url");
        return `${forged}.${token.split(".")[1]}`;
      },
    ],
    ["a tampered signature", () => flipSignature(good())],
    [
      "a proof signed with another secret",
      () => {
        process.env.VERIFICATION_PROOF_SECRET = OTHER_SECRET;
        const token = signProof(CLAIMS);
        process.env.VERIFICATION_PROOF_SECRET = SECRET;
        return token;
      },
    ],
    ["an expired proof", () => signProof(CLAIMS, -60)],
    ["an empty string", () => ""],
    ["a single part", () => "abc"],
    ["three parts", () => `${good()}.extra`],
    ["a number", () => 42],
    ["undefined", () => undefined],
  ])("rejects %s", (_label, make) => {
    expect(verifyProof(make())).toBeNull();
  });

  it("rejects a proof of the wrong kind", () => {
    expect(verifyProof(good(), { kind: "cac" })).toBeNull();
  });

  it("rejects a proof that belongs to another user", () => {
    expect(verifyProof(good(), { uid: "someone-else" })).toBeNull();
  });
});

describe("the shared secret", () => {
  it.each([
    ["missing", undefined],
    ["too short", "short"],
  ])("when it is %s, signing throws and verifying refuses", (_label, value) => {
    const token = signProof(CLAIMS);
    if (value === undefined) delete process.env.VERIFICATION_PROOF_SECRET;
    else process.env.VERIFICATION_PROOF_SECRET = value;
    expect(() => signProof(CLAIMS)).toThrow("VERIFICATION_PROOF_SECRET_MISSING");
    expect(verifyProof(token)).toBeNull();
  });
});