//frontend/src/__tests__/api/requireUser.test.js

/** @jest-environment node */
const ENV_KEYS = ["AUTH_CHECK_URL", "NEXT_PUBLIC_API_URL"];
const saved = {};

beforeEach(() => {
  ENV_KEYS.forEach((k) => {
    saved[k] = process.env[k];
    delete process.env[k];
  });
  global.fetch = jest.fn();
});

afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  });
});

// The module reads its URL once when it loads, so load it fresh after the environment is set.
const load = () => {
  jest.resetModules();
  return require("@/utils/server/requireUser").requireUser;
};
const requestWith = (cookie) => ({
  headers: { get: (name) => (name.toLowerCase() === "cookie" ? cookie : null) },
});
const reply = (body, ok = true) => ({ ok, json: async () => body });

describe("without a usable cookie", () => {
  it.each([
    ["no cookie header", null],
    ["no access token", "theme=dark; csrf_token=c1"],
    ["an empty cookie", ""],
  ])("returns null for %s and never calls the backend", async (_label, cookie) => {
    const requireUser = load();
    expect(await requireUser(requestWith(cookie))).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("the backend call", () => {
  it("forwards only the access token, as a bearer token", async () => {
    global.fetch.mockResolvedValue(reply({ user: { id: "u1" } }));
    const requireUser = load();
    await requireUser(requestWith("refresh_token=refreshvalue; access_token=tok123; csrf_token=csrfvalue"));
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("http://localhost:8081/auth/me");
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer tok123");
    expect(JSON.stringify(init.headers)).not.toMatch(/refreshvalue|csrfvalue/);
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeDefined();
  });

  it("decodes a percent-encoded token and keeps an = inside it", async () => {
    global.fetch.mockResolvedValue(reply({ id: "u1" }));
    const requireUser = load();
    await requireUser(requestWith("access_token=abc%3D%3D"));
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer abc==");
  });

  it("builds the URL from NEXT_PUBLIC_API_URL", async () => {
    process.env.NEXT_PUBLIC_API_URL = "https://api.example.com";
    global.fetch.mockResolvedValue(reply({ id: "u1" }));
    const requireUser = load();
    await requireUser(requestWith("access_token=t"));
    expect(global.fetch.mock.calls[0][0]).toBe("https://api.example.com/auth/me");
  });

  it("prefers AUTH_CHECK_URL", async () => {
    process.env.AUTH_CHECK_URL = "http://backend:8081/api/v1/auth/me";
    global.fetch.mockResolvedValue(reply({ id: "u1" }));
    const requireUser = load();
    await requireUser(requestWith("access_token=t"));
    expect(global.fetch.mock.calls[0][0]).toBe("http://backend:8081/api/v1/auth/me");
  });
});

describe("the answer", () => {
  it.each([
    ["user.id", { user: { id: "u1" } }],
    ["data.user_id", { data: { user_id: "u1" } }],
    ["id", { id: "u1" }],
    ["userId", { userId: "u1" }],
  ])("reads the user id from %s", async (_label, body) => {
    global.fetch.mockResolvedValue(reply(body));
    expect(await load()(requestWith("access_token=t"))).toEqual({ id: "u1" });
  });

  it("returns the id as a string", async () => {
    global.fetch.mockResolvedValue(reply({ user: { id: 42 } }));
    expect(await load()(requestWith("access_token=t"))).toEqual({ id: "42" });
  });

  it("returns null when the body has no id", async () => {
    global.fetch.mockResolvedValue(reply({}));
    expect(await load()(requestWith("access_token=t"))).toBeNull();
  });

  it.each([401, 403, 500])("returns null for HTTP %i", async (status) => {
    global.fetch.mockResolvedValue(reply({ user: { id: "u1" } }, false));
    expect(await load()(requestWith("access_token=t"))).toBeNull();
  });

  it("fails closed when the backend cannot be reached", async () => {
    global.fetch.mockRejectedValue(new Error("connection refused"));
    expect(await load()(requestWith("access_token=t"))).toBeNull();
  });

  it("fails closed when the answer is not JSON", async () => {
    global.fetch.mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError("x"); } });
    expect(await load()(requestWith("access_token=t"))).toBeNull();
  });
});