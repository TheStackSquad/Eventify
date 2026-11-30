//frontend/src/__tests__/api/providerClients.test.js;

/** @jest-environment node */
const { lookupVnin, isSandbox, ProviderError } = require("@/utils/server/dojah");
const { verifyBusiness, isTestKey } = require("@/utils/server/fastcac");

const ENV = ["DOJAH_BASE_URL", "DOJAH_APP_ID", "DOJAH_SECRET_KEY", "FASTCAC_API_KEY"];
const saved = {};
const VNIN = "AB012345678910YZ";

const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const failure = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
};

beforeEach(() => {
  ENV.forEach((k) => {
    saved[k] = process.env[k];
    delete process.env[k];
  });
  global.fetch = jest.fn();
});

afterEach(() => {
  ENV.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  });
});

describe("Dojah: isSandbox", () => {
  it.each([
    [undefined, true],
    ["https://sandbox.dojah.io/", true],
    ["https://api.dojah.io", false],
  ])("DOJAH_BASE_URL=%s gives %s", (url, expected) => {
    if (url) process.env.DOJAH_BASE_URL = url;
    expect(isSandbox()).toBe(expected);
  });
});

describe("Dojah: lookupVnin", () => {
  beforeEach(() => {
    process.env.DOJAH_APP_ID = "app";
    process.env.DOJAH_SECRET_KEY = "secret";
  });

  it("refuses to run without credentials", async () => {
    delete process.env.DOJAH_APP_ID;
    const error = await failure(lookupVnin(VNIN));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ code: "PROVIDER_NOT_CONFIGURED", status: 503 });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("sends a GET with the credentials, and returns only the names", async () => {
    global.fetch.mockResolvedValue(
      reply(200, {
        entity: {
          firstname: "ADA", middlename: "CHIOMA", surname: "OBI",
          photo: "base64...", date_of_birth: "1990-01-01", gender: "F", mobile: "0801",
        },
      }),
    );
    const holder = await lookupVnin(VNIN);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe(`https://sandbox.dojah.io/api/v1/kyc/vnin?vnin=${VNIN}`);
    expect(init).toMatchObject({ method: "GET", cache: "no-store", headers: { AppId: "app", Authorization: "secret" } });
    expect(holder).toEqual({ firstName: "ADA", middleName: "CHIOMA", lastName: "OBI" });
  });

  it("uses the live base URL when configured, without a double slash", async () => {
    process.env.DOJAH_BASE_URL = "https://api.dojah.io/";
    global.fetch.mockResolvedValue(reply(200, { entity: { firstname: "A", surname: "B" } }));
    await lookupVnin(VNIN);
    expect(global.fetch.mock.calls[0][0]).toBe(`https://api.dojah.io/api/v1/kyc/vnin?vnin=${VNIN}`);
  });

  it("returns an empty middle name when there is none", async () => {
    global.fetch.mockResolvedValue(reply(200, { entity: { firstname: "A", surname: "B" } }));
    expect((await lookupVnin(VNIN)).middleName).toBe("");
  });

  it("rejects a record with no name", async () => {
    global.fetch.mockResolvedValue(reply(200, { entity: { firstname: "", surname: "" } }));
    expect(await failure(lookupVnin(VNIN))).toMatchObject({ code: "PROVIDER_REJECTED", status: 422 });
  });

  it("rejects a 200 answer with no entity", async () => {
    global.fetch.mockResolvedValue(reply(200, {}));
    expect(await failure(lookupVnin(VNIN))).toMatchObject({ code: "PROVIDER_REJECTED", status: 422 });
  });

  it.each([
    [404, "NOT_FOUND", 404],
    [401, "PROVIDER_ACCOUNT", 503],
    [402, "PROVIDER_ACCOUNT", 503],
    [403, "PROVIDER_ACCOUNT", 503],
    [429, "PROVIDER_ACCOUNT", 503],
    [400, "PROVIDER_REJECTED", 422],
    [500, "PROVIDER_REJECTED", 502],
  ])("HTTP %i becomes %s (status %i) and never repeats the vNIN", async (httpStatus, code, status) => {
    global.fetch.mockResolvedValue(reply(httpStatus, { error: "x" }));
    const error = await failure(lookupVnin(VNIN));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ code, status });
    expect(error.message).not.toContain(VNIN);
  });

  it("maps a network failure to PROVIDER_UNREACHABLE", async () => {
    global.fetch.mockRejectedValue(new Error("ECONNRESET"));
    expect(await failure(lookupVnin(VNIN))).toMatchObject({ code: "PROVIDER_UNREACHABLE", status: 502 });
  });
});

describe("FastCAC: isTestKey", () => {
  it.each([
    ["fc_test_abc", true],
    ["fc_live_abc", false],
    [undefined, false],
  ])("key %s gives %s", (key, expected) => {
    if (key) process.env.FASTCAC_API_KEY = key;
    expect(isTestKey()).toBe(expected);
  });
});


describe("FastCAC: verifyBusiness", () => {
  const base = {
    number: "1234567",
    type: "RC",
    name: "Ada Kitchen",
    idempotencyKey: "k1",
  };
  const registry = (over = {}) => ({
    checks: {
      number_found: true,
      active: true,
      status: "ACTIVE",
      name: { registered_name: "ADA FOODS LIMITED" },
      officers: [
        {
          matched: true,
          roles: ["director", "shareholder"],
          name: "ADA CHIOMA OBI",
          address: "1 Marina, Lagos",
          date_of_birth: "1990-01-01",
        },
      ],
      ...over,
    },
  });

  beforeEach(() => {
    process.env.FASTCAC_API_KEY = "fc_test_abc";
  });

  it("refuses to run without a key", async () => {
    delete process.env.FASTCAC_API_KEY;
    const error = await failure(verifyBusiness(base));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({
      code: "PROVIDER_NOT_CONFIGURED",
      status: 503,
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("posts to the verification endpoint with the key and the idempotency key", async () => {
    global.fetch.mockResolvedValue(reply(200, registry()));
    await verifyBusiness(base);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("https://api.fastcac.com/v1/businesses/verifications");
    expect(init.method).toBe("POST");
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeDefined();
    expect(init.headers).toMatchObject({
      Authorization: "Bearer fc_test_abc",
      "Content-Type": "application/json",
      "Idempotency-Key": "k1",
    });
  });

  it("sends only number, type and name for the free call", async () => {
    global.fetch.mockResolvedValue(reply(200, registry()));
    await verifyBusiness(base);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      number: "1234567",
      type: "RC",
      name: "Ada Kitchen",
    });
  });

  it("adds officers only when they are asked for (that is the charged call)", async () => {
    global.fetch.mockResolvedValue(reply(200, registry()));
    await verifyBusiness({ ...base, officers: ["Ada Obi"] });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).officers).toEqual([
      "Ada Obi",
    ]);
  });

  it("treats an empty officers list as the free call", async () => {
    global.fetch.mockResolvedValue(reply(200, registry()));
    await verifyBusiness({ ...base, officers: [] });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).not.toHaveProperty(
      "officers",
    );
  });

  it("returns the registry facts", async () => {
    global.fetch.mockResolvedValue(reply(200, registry()));
    expect(await verifyBusiness(base)).toMatchObject({
      found: true,
      active: true,
      status: "ACTIVE",
      registeredName: "ADA FOODS LIMITED",
    });
  });

  it("keeps only the match and the roles, and drops officer personal details", async () => {
    global.fetch.mockResolvedValue(reply(200, registry()));
    const result = await verifyBusiness({ ...base, officers: ["Ada Obi"] });
    expect(result.officers).toEqual([
      { matched: true, roles: ["director", "shareholder"] },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/MARINA|1990|CHIOMA/i);
  });

  it("reports a number that was not found", async () => {
    global.fetch.mockResolvedValue(
      reply(200, { checks: { number_found: false } }),
    );
    expect(await verifyBusiness(base)).toEqual({
      found: false,
      active: false,
      status: "",
      registeredName: "",
      officers: [],
    });
  });

  it("treats an answer with no checks object as not found", async () => {
    global.fetch.mockResolvedValue(reply(200, {}));
    expect((await verifyBusiness(base)).found).toBe(false);
  });

  it("only believes real booleans and real role lists", async () => {
    global.fetch.mockResolvedValue(
      reply(200, {
        checks: {
          number_found: "yes",
          active: 1,
          officers: [{ matched: "true", roles: "director" }],
        },
      }),
    );
    expect(await verifyBusiness(base)).toMatchObject({
      found: false,
      active: false,
      officers: [{ matched: false, roles: [] }],
    });
  });

  it.each([
    [400, "PROVIDER_REJECTED", 422],
    [401, "PROVIDER_ACCOUNT", 503],
    [402, "PROVIDER_ACCOUNT", 503],
    [403, "PROVIDER_ACCOUNT", 503],
    [429, "PROVIDER_ACCOUNT", 503],
    [500, "PROVIDER_ACCOUNT", 503],
    [503, "PROVIDER_ACCOUNT", 503],
  ])(
    "HTTP %i becomes %s (status %i) and never repeats what was searched",
    async (httpStatus, code, status) => {
      global.fetch.mockResolvedValue(
        reply(httpStatus, { error: { code: "some_code" } }),
      );
      const error = await failure(verifyBusiness(base));
      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ code, status });
      expect(error.message).not.toMatch(/Ada Kitchen|1234567/);
    },
  );

  it("puts the provider's error code in the message, for the logs", async () => {
    global.fetch.mockResolvedValue(
      reply(402, { error: { code: "insufficient_balance" } }),
    );
    expect((await failure(verifyBusiness(base))).message).toBe(
      "FastCAC 402 insufficient_balance",
    );
  });

  it("uses 'unknown' when an error body is not JSON", async () => {
    global.fetch.mockResolvedValue({
      status: 500,
      ok: false,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    });
    const error = await failure(verifyBusiness(base));
    expect(error).toMatchObject({
      code: "PROVIDER_ACCOUNT",
      message: "FastCAC 500 unknown",
    });
  });

  it("maps a network failure to PROVIDER_UNREACHABLE", async () => {
    global.fetch.mockRejectedValue(new Error("ECONNRESET"));
    expect(await failure(verifyBusiness(base))).toMatchObject({
      code: "PROVIDER_UNREACHABLE",
      status: 502,
    });
  });

  it("maps a timeout to PROVIDER_UNREACHABLE", async () => {
    const timeout = new Error("The operation was aborted due to timeout");
    timeout.name = "TimeoutError";
    global.fetch.mockRejectedValue(timeout);
    expect(await failure(verifyBusiness(base))).toMatchObject({
      code: "PROVIDER_UNREACHABLE",
      status: 502,
    });
  });

  it("fails closed when a 200 answer cannot be read", async () => {
    global.fetch.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    });
    const error = await failure(verifyBusiness(base));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ code: "PROVIDER_UNREACHABLE", status: 502 });
  });
});

// describe("FastCAC: verifyBusiness", () => {
//   const base = { number: "1234567", type: "RC", name: "Ada Kitchen", idempotencyKey: "k1" };
//   beforeEach(() => {
//     process.env.FASTCAC_API_KEY = "fc_test_abc";
//   });

//   it("refuses to run without a key", async () => {
//     delete process.env.FASTCAC_API_KEY;
//     const error = await failure(verifyBusiness(base));
//     expect(error).toBeInstanceOf(ProviderError);
//     expect(error).toMatchObject({ code: "PROVIDER_NOT_CONFIGURED", status: 503 });
//     expect(global.fetch).not.toHaveBeenCalled();
//   });

//   it("sends a verification request with auth and idempotency headers and normalizes checks", async () => {
//     global.fetch.mockResolvedValue(
//       reply(200, {
//         checks: {
//           number_found: true,
//           active: true,
//           status: "ACTIVE",
//           name: { registered_name: "Ada Kitchen" },
//           officers: [{ matched: true, roles: ["DIRECTOR"], extra: "ignored" }],
//         },
//       }),
//     );

//     const result = await verifyBusiness(base);
//     const [url, init] = global.fetch.mock.calls[0];
//     expect(url).toBe("https://api.fastcac.com/v1/businesses/verifications");
//     expect(global.fetch).toHaveBeenCalledTimes(1);
//     expect(init.method).toBe("POST");
//     expect(init.cache).toBe("no-store");
//     expect(init.headers).toMatchObject({
//       Authorization: "Bearer fc_test_abc",
//       "Content-Type": "application/json",
//       Accept: "application/json",
//       "Idempotency-Key": "k1",
//     });
//     expect(JSON.parse(init.body)).toEqual({
//       number: "1234567",
//       type: "RC",
//       name: "Ada Kitchen",
//     });
//     expect(result).toEqual({
//       found: true,
//       active: true,
//       status: "ACTIVE",
//       registeredName: "Ada Kitchen",
//       officers: [{ matched: true, roles: ["DIRECTOR"] }],
//     });
//   });

//  it("sends officers in the request body only when non-empty", async () => {
//    global.fetch.mockResolvedValueOnce(reply(200, { checks: {} }));
//    await verifyBusiness({ ...base, officers: [] });
//    expect(
//      JSON.parse(global.fetch.mock.calls[0][1].body).officers,
//    ).toBeUndefined();

//    global.fetch.mockResolvedValueOnce(reply(200, { checks: {} }));
//    await verifyBusiness({ ...base, officers: [{ name: "Ada" }] });
//    expect(JSON.parse(global.fetch.mock.calls[1][1].body).officers).toEqual([
//      { name: "Ada" },
//    ]);
//  });

//   it("sends the live key when FASTCAC_API_KEY starts with fc_live_", async () => {
//     process.env.FASTCAC_API_KEY = "fc_live_abc";
//     global.fetch.mockResolvedValue(reply(200, { checks: { number_found: true, active: true } }));

//     await verifyBusiness(base);
//     expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer fc_live_abc");
//   });

//   it("maps HTTP 400 to PROVIDER_REJECTED (status 422) without leaking idempotencyKey", async () => {
//     global.fetch.mockResolvedValue(reply(400, { error: { code: "parameter_invalid" } }));
//     const error = await failure(verifyBusiness(base));
//     expect(error).toBeInstanceOf(ProviderError);
//     expect(error).toMatchObject({ code: "PROVIDER_REJECTED", status: 422 });
//     expect(error.message).not.toContain(base.idempotencyKey);
//   });

//   it.each([
//     [401, "PROVIDER_ACCOUNT", 503],
//     [403, "PROVIDER_ACCOUNT", 503],
//     [404, "PROVIDER_ACCOUNT", 503],
//     [422, "PROVIDER_ACCOUNT", 503],
//     [429, "PROVIDER_ACCOUNT", 503],
//     [500, "PROVIDER_ACCOUNT", 503],
//   ])("maps HTTP %i to error code %s (status %i) without leaking idempotencyKey", async (httpStatus, code, status) => {
//     global.fetch.mockResolvedValue(reply(httpStatus, { error: { code: "upstream_error" } }));
//     const error = await failure(verifyBusiness(base));
//     expect(error).toBeInstanceOf(ProviderError);
//     expect(error).toMatchObject({ code, status });
//     expect(error.message).not.toContain(base.idempotencyKey);
//   });

//   it("maps a network failure to PROVIDER_UNREACHABLE", async () => {
//     global.fetch.mockRejectedValue(new Error("ECONNRESET"));
//     const error = await failure(verifyBusiness(base));
//     expect(error).toBeInstanceOf(ProviderError);
//     expect(error).toMatchObject({ code: "PROVIDER_UNREACHABLE", status: 502 });
//   });
// });