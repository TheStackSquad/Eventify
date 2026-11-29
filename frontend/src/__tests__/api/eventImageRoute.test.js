/**
 * @file eventImageRoute.test.js
 * Tests for src/app/api/event-image/route.js (E7 and S1), modelled on vendorImageRoute.test.js.
 * @jest-environment node
 */

// ─── Mocks ───────────────────────────────────────────────────────────────────
jest.mock("@vercel/blob", () => ({
  put: jest.fn(),
  del: jest.fn(),
}));

jest.mock("next/server", () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({ body, status: init?.status ?? 200 })),
  },
}));

const mockRequireUser = jest.fn();
jest.mock("@/utils/server/requireUser", () => ({
  requireUser: (...args) => mockRequireUser(...args),
}));

// ─── Imports ──────────────────────────────────────────────────────────────────
const { put, del } = require("@vercel/blob");
const { POST, DELETE } = require("@/app/api/event-image/route");

// ─── Helpers ──────────────────────────────────────────────────────────────────
const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "00000000-0000-4000-8000-000000000002";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";

const ascii = (text) => Array.from(text).map((c) => c.charCodeAt(0));
const MAGIC = {
  "image/jpeg": [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52],
  "image/gif": [...ascii("GIF89a"), 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  "image/webp": [...ascii("RIFF"), 0x24, 0, 0, 0, ...ascii("WEBP")],
};

// A File-like object: size, declared type, name, and slice().arrayBuffer() for the first bytes.
const makeFile = ({ size = 1024 * 1024, type = "image/jpeg", name = "poster.jpg", head = MAGIC[type] || MAGIC["image/jpeg"] } = {}) => ({
  size,
  type,
  name,
  slice: () => ({ arrayBuffer: async () => Uint8Array.from(head).buffer }),
});

const makePostRequest = (fields = {}) => ({
  formData: jest.fn(async () => ({ get: (key) => fields[key] ?? null })),
});
const makeDeleteRequest = (body = {}) => ({ json: jest.fn(async () => body) });

const ownUrl = `https://abc.public.blob.vercel-storage.com/users/${USER_ID}/events/new/poster-AbC123.jpg`;

function withNodeEnv(value, fn) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = value;
  return Promise.resolve(fn()).finally(() => {
    process.env.NODE_ENV = previous;
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireUser.mockResolvedValue({ id: USER_ID });
  put.mockResolvedValue({
    url: "https://abc.public.blob.vercel-storage.com/users/x/poster-abc123.jpg",
    pathname: "users/x/poster-abc123.jpg",
  });
  del.mockResolvedValue(undefined);
});

// ══════════════════════════════════════════════════════════════════════════════
describe("E7: authentication uses requireUser's real shape ({ id })", () => {
  it("POST works for a signed-in user (it used to 401 every request)", async () => {
    const res = await POST(makePostRequest({ file: makeFile() }));
    expect(res.status).toBe(200);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("POST returns 401 and writes nothing without a session", async () => {
    mockRequireUser.mockResolvedValue(null);
    const res = await POST(makePostRequest({ file: makeFile() }));
    expect(res.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("a spoofed x-user-id header does not authenticate", async () => {
    mockRequireUser.mockResolvedValue(null);
    const req = { ...makePostRequest({ file: makeFile() }), headers: new Headers({ "x-user-id": USER_ID }) };
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("DELETE returns 401 and deletes nothing without a session", async () => {
    mockRequireUser.mockResolvedValue(null);
    const res = await DELETE(makeDeleteRequest({ url: ownUrl }));
    expect(res.status).toBe(401);
    expect(del).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe("POST: storage path", () => {
  it("scopes uploads to the signed-in user and the 'new' event folder by default", async () => {
    await POST(makePostRequest({ file: makeFile() }));
    expect(put).toHaveBeenCalledWith(`users/${USER_ID}/events/new/poster.jpg`, expect.anything(), expect.anything());
  });

  it("treats the 'new' and 'new-event' markers as a new event", async () => {
    await POST(makePostRequest({ file: makeFile(), eventId: "new" }));
    await POST(makePostRequest({ file: makeFile(), eventId: "new-event" }));
    expect(put.mock.calls[0][0]).toBe(`users/${USER_ID}/events/new/poster.jpg`);
    expect(put.mock.calls[1][0]).toBe(`users/${USER_ID}/events/new/poster.jpg`);
  });

  it("uses a real event id as the folder (lowercased)", async () => {
    await POST(makePostRequest({ file: makeFile(), eventId: EVENT_ID.toUpperCase() }));
    expect(put.mock.calls[0][0]).toBe(`users/${USER_ID}/events/${EVENT_ID}/poster.jpg`);
  });

  it("rejects an event id that is not a UUID (no path tricks)", async () => {
    const res = await POST(makePostRequest({ file: makeFile(), eventId: "../../x" }));
    expect(res.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it("a traversal filename cannot escape the user's folder", async () => {
    await POST(makePostRequest({ file: makeFile({ name: "../../etc/passwd.jpg" }) }));
    const pathname = put.mock.calls[0][0];
    expect(pathname).toBe(`users/${USER_ID}/events/new/_._etc_passwd.jpg`);
    expect(pathname).not.toMatch(/\.\./);
  });

  it("lowercases and cleans the file name", async () => {
    await POST(makePostRequest({ file: makeFile({ name: "My Poster@2x!.JPG" }) }));
    expect(put.mock.calls[0][0]).toBe(`users/${USER_ID}/events/new/my_poster_2x_.jpg`);
  });

  it("sets the extension from the real image type, never from the name", async () => {
    await POST(makePostRequest({ file: makeFile({ name: "shell.php" }) }));
    expect(put.mock.calls[0][0]).toBe(`users/${USER_ID}/events/new/shell.jpg`);
    await POST(makePostRequest({ file: makeFile({ type: "image/png", name: "a.html" }) }));
    expect(put.mock.calls[1][0]).toBe(`users/${USER_ID}/events/new/a.png`);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe("POST: validation", () => {
  it("400 when no file or a plain string is sent", async () => {
    const none = await POST(makePostRequest({ file: null }));
    const text = await POST(makePostRequest({ file: "not-a-file" }));
    expect(none.status).toBe(400);
    expect(text.status).toBe(400);
    expect(none.body).toMatchObject({ error: "No image file provided." });
    expect(put).not.toHaveBeenCalled();
  });

  it("400 for an empty file", async () => {
    const res = await POST(makePostRequest({ file: makeFile({ size: 0 }) }));
    expect(res.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it("limits size to 5MB (the boundary is allowed)", async () => {
    const over = await POST(makePostRequest({ file: makeFile({ size: 5 * 1024 * 1024 + 1 }) }));
    expect(over.status).toBe(400);
    expect(over.body.error).toContain("5MB");
    const exact = await POST(makePostRequest({ file: makeFile({ size: 5 * 1024 * 1024 }) }));
    expect(exact.status).toBe(200);
  });

  it("rejects types outside JPEG, PNG, WebP and GIF", async () => {
    for (const type of ["application/pdf", "image/svg+xml", "text/html", "image/jpg", ""]) {
      const res = await POST(makePostRequest({ file: makeFile({ type }) }));
      expect(res.status).toBe(400);
    }
    expect(put).not.toHaveBeenCalled();
  });

  it("accepts each allowed type when the bytes match", async () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif"]) {
      const res = await POST(makePostRequest({ file: makeFile({ type }) }));
      expect(res.status).toBe(200);
      expect(res.body.contentType).toBe(type);
    }
  });

  it("rejects a file whose bytes do not match its declared type", async () => {
    const pngAsJpeg = await POST(makePostRequest({ file: makeFile({ type: "image/jpeg", head: MAGIC["image/png"] }) }));
    const html = await POST(makePostRequest({ file: makeFile({ type: "image/png", head: ascii("<html><script>") }) }));
    expect(pngAsJpeg.status).toBe(400);
    expect(html.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe("POST: upload and errors", () => {
  it("passes public access, a random suffix and the sniffed content type to put()", async () => {
    await POST(makePostRequest({ file: makeFile() }));
    expect(put).toHaveBeenCalledWith(expect.any(String), expect.anything(), {
      access: "public",
      addRandomSuffix: true,
      contentType: "image/jpeg",
    });
  });

  it("returns url, filename, size and contentType", async () => {
    const res = await POST(makePostRequest({ file: makeFile({ size: 204800, type: "image/png" }) }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      url: expect.stringContaining("blob.vercel-storage.com"),
      filename: expect.any(String),
      size: 204800,
      contentType: "image/png",
    });
  });

  it("429 for a rate limit, 507 for quota, 500 otherwise", async () => {
    put.mockRejectedValueOnce(new Error("rate limit exceeded"));
    expect((await POST(makePostRequest({ file: makeFile() }))).status).toBe(429);
    put.mockRejectedValueOnce(new Error("storage quota exceeded"));
    expect((await POST(makePostRequest({ file: makeFile() }))).status).toBe(507);
    put.mockRejectedValueOnce(new Error("Unknown storage error"));
    const res = await POST(makePostRequest({ file: makeFile() }));
    expect(res.status).toBe(500);
    expect(res.body.error).toContain("Failed to upload");
  });

  it("includes error details only in development", async () => {
    put.mockRejectedValue(new Error("dev error detail"));
    await withNodeEnv("development", async () => {
      expect((await POST(makePostRequest({ file: makeFile() }))).body.details).toBe("dev error detail");
    });
    await withNodeEnv("production", async () => {
      expect((await POST(makePostRequest({ file: makeFile() }))).body.details).toBeUndefined();
    });
  });

  it("500 when formData() throws", async () => {
    const res = await POST({ formData: jest.fn().mockRejectedValue(new Error("Parse error")) });
    expect(res.status).toBe(500);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe("S1: DELETE only removes the caller's own images", () => {
  it("deletes the user's own file", async () => {
    const res = await DELETE(makeDeleteRequest({ url: ownUrl }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ message: "Image deleted successfully", url: ownUrl });
    expect(del).toHaveBeenCalledWith(ownUrl);
  });

  it("refuses another user's file", async () => {
    const url = `https://abc.public.blob.vercel-storage.com/users/${OTHER_ID}/events/new/poster.jpg`;
    const res = await DELETE(makeDeleteRequest({ url }));
    expect(res.status).toBe(400);
    expect(del).not.toHaveBeenCalled();
  });

  it("refuses a look-alike host, a plain http URL, a bare-host trick and other folders", async () => {
    const urls = [
      `https://evil.com/blob.vercel-storage.com/users/${USER_ID}/events/new/a.jpg`,
      `https://evil.com/?x=blob.vercel-storage.com/users/${USER_ID}/a.jpg`,
      `https://blob.vercel-storage.com.evil.com/users/${USER_ID}/a.jpg`,
      `http://abc.public.blob.vercel-storage.com/users/${USER_ID}/events/new/a.jpg`,
      `https://abc.public.blob.vercel-storage.com/vendor-images/${USER_ID}/a.jpg`,
      `https://abc.public.blob.vercel-storage.com/users/${USER_ID}evil/a.jpg`,
      "https://s3.amazonaws.com/bucket/file.jpg",
    ];
    for (const url of urls) {
      const res = await DELETE(makeDeleteRequest({ url }));
      expect(res.status).toBe(400);
    }
    expect(del).not.toHaveBeenCalled();
  });

  it("400 when the url is missing, not a string, or not a URL", async () => {
    for (const body of [{}, { url: 12345 }, { url: null }, { url: "not a url" }]) {
      expect((await DELETE(makeDeleteRequest(body))).status).toBe(400);
    }
    expect(del).not.toHaveBeenCalled();
  });

  it("400 when the body is not valid JSON", async () => {
    const res = await DELETE({ json: jest.fn().mockRejectedValue(new Error("Malformed JSON")) });
    expect(res.status).toBe(400);
  });

  it("404 when the blob is already gone, 500 for other failures, details only in development", async () => {
    del.mockRejectedValueOnce(new Error("blob not found in storage"));
    expect((await DELETE(makeDeleteRequest({ url: ownUrl }))).status).toBe(404);
    del.mockRejectedValue(new Error("Storage unavailable"));
    const res = await DELETE(makeDeleteRequest({ url: ownUrl }));
    expect(res.status).toBe(500);
    expect(res.body.error).toContain("Failed to delete");
    await withNodeEnv("development", async () => {
      expect((await DELETE(makeDeleteRequest({ url: ownUrl }))).body.details).toBe("Storage unavailable");
    });
    await withNodeEnv("production", async () => {
      expect((await DELETE(makeDeleteRequest({ url: ownUrl }))).body.details).toBeUndefined();
    });
  });
});
