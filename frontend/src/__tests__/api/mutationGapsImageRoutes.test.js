// frontend/src/__tests__/api/mutationGapsImageRoutes.test.js

/** @jest-environment node */
// Closes the gaps Stryker found in the event-image and feedback-image routes.
// The next/server stand-in has no default status, so a response built without one
// fails a test instead of passing as a free 200.

jest.mock("next/server", () => ({
  NextResponse: { json: (body, init) => ({ body, status: init?.status }) },
}));

const mockRequireUser = jest.fn();
jest.mock("@/utils/server/requireUser", () => ({
  requireUser: (...args) => mockRequireUser(...args),
}));

jest.mock("@vercel/blob", () => ({ put: jest.fn(), del: jest.fn() }));

const { put, del } = require("@vercel/blob");
const eventImage = require("@/app/api/event-image/route");
const feedbackImage = require("@/app/api/feedback-image/route");

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "00000000-0000-4000-8000-000000000002";
const EVENT_UUID = "550e8400-e29b-41d4-a716-446655440000";
const MB = 1024 * 1024;
const STORED = { url: "https://abc.public.blob.vercel-storage.com/stored.jpg", pathname: "users/x/stored.jpg" };

// ── Files with real magic bytes, so the real sniffImage runs ─────────────────
const ascii = (text) => Array.from(text, (c) => c.charCodeAt(0));
const pad = (head) => [...head, ...new Array(16 - head.length).fill(0)];
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0]);
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF = pad(ascii("GIF89a"));
const WEBP = pad([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP")]);
const TEXT = pad(ascii("<svg xmlns"));

const makeFile = ({ size = MB, type = "image/jpeg", name = "photo.jpg", head = JPEG } = {}) => ({
  size,
  type,
  name,
  slice: () => ({ arrayBuffer: async () => Uint8Array.from(head).buffer }),
});

const formRequest = (fields) => ({ formData: jest.fn(async () => ({ get: (key) => fields[key] ?? null })) });
const jsonRequest = (body) => ({ json: jest.fn(async () => body) });
const brokenJson = () => ({
  json: jest.fn(async () => {
    throw new SyntaxError("Unexpected token");
  }),
});
const feedbackDeleteRequest = (target) => ({
  url:
    target === undefined
      ? "http://localhost/api/feedback-image"
      : `http://localhost/api/feedback-image?url=${encodeURIComponent(target)}`,
});
const blobUrl = (path, { host = "abc.public.blob.vercel-storage.com", proto = "https" } = {}) =>
  `${proto}://${host}/${path}`;

let errorSpy;
beforeEach(() => {
  jest.clearAllMocks();
  mockRequireUser.mockReset();
  mockRequireUser.mockResolvedValue({ id: USER });
  put.mockReset();
  put.mockResolvedValue(STORED);
  del.mockReset();
  del.mockResolvedValue(undefined);
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

// ═════════════════════════════════════════════════════════════════════════════
describe("event-image POST", () => {
  const post = (fields) => eventImage.POST(formRequest(fields));
  const uploaded = () => put.mock.calls[0][0];

  it("answers 401 with the message when signed out", async () => {
    mockRequireUser.mockResolvedValue(null);
    expect(await post({ file: makeFile() })).toEqual({ body: { error: "Authentication required." }, status: 401 });
    expect(put).not.toHaveBeenCalled();
  });

  it.each([[null], ["just text"]])("needs a real file (got %p)", async (value) => {
    expect(await post({ file: value })).toEqual({ body: { error: "No image file provided." }, status: 400 });
  });

  describe("event id", () => {
    it.each([
      ["a prefix before the id", `x${EVENT_UUID}`],
      ["a suffix after the id", `${EVENT_UUID}x`],
      ["a path climbing out", `../${EVENT_UUID}`],
      ["a path going deeper", `${EVENT_UUID}/../x`],
      ["a trailing newline", `${EVENT_UUID}\n`],
      ["a word", "my-event"],
    ])("refuses an id with %s", async (_label, eventId) => {
      expect(await post({ file: makeFile(), eventId })).toEqual({ body: { error: "Invalid event id." }, status: 400 });
      expect(put).not.toHaveBeenCalled();
    });

    it.each([[undefined], [""], ["new"], ["new-event"]])("stores a new event under 'new' (eventId %p)", async (eventId) => {
      await post({ file: makeFile(), eventId });
      expect(uploaded()).toBe(`users/${USER}/events/new/photo.jpg`);
    });

    it("stores a saved event under its lower-case id", async () => {
      await post({ file: makeFile(), eventId: EVENT_UUID.toUpperCase() });
      expect(uploaded()).toBe(`users/${USER}/events/${EVENT_UUID}/photo.jpg`);
    });
  });

  describe("file checks", () => {
    it("refuses an empty file", async () => {
      expect(await post({ file: makeFile({ size: 0 }) })).toEqual({ body: { error: "The image file is empty." }, status: 400 });
    });

    it("refuses a file over 5MB and accepts exactly 5MB", async () => {
      expect(await post({ file: makeFile({ size: 5 * MB + 1 }) })).toEqual({
        body: { error: "Image exceeds the 5MB limit." },
        status: 400,
      });
      expect((await post({ file: makeFile({ size: 5 * MB }) })).status).toBe(200);
    });

    it("names the allowed types when the declared type is not allowed", async () => {
      expect(await post({ file: makeFile({ type: "image/svg+xml" }) })).toEqual({
        body: { error: "Invalid file type. Use JPEG, PNG, WebP or GIF." },
        status: 400,
      });
      expect(put).not.toHaveBeenCalled();
    });

    it.each([
      ["png label on jpeg bytes", { type: "image/png" }],
      ["jpeg label on text bytes", { head: TEXT }],
      ["gif label on png bytes", { type: "image/gif", head: PNG }],
    ])("refuses %s", async (_label, over) => {
      expect(await post({ file: makeFile(over) })).toEqual({
        body: { error: "The file is not a valid image of the type it claims to be." },
        status: 400,
      });
      expect(put).not.toHaveBeenCalled();
    });
  });

  describe("stored name", () => {
    it.each([
      ["Photo.JPG", "photo.jpg"],
      ["-.-a.jpg", "a.jpg"],
      ["my.photo.jpg", "my.photo.jpg"],
      ["my banner (1).jpeg", "my_banner__1_.jpg"],
      ["...", "upload.jpg"],
      ["", "upload.jpg"],
      ["../../etc/passwd.jpg", "_._etc_passwd.jpg"],
    ])("stores %p as %p", async (name, expected) => {
      await post({ file: makeFile({ name }) });
      expect(uploaded()).toBe(`users/${USER}/events/new/${expected}`);
    });

    it("copes with a file that has no name at all", async () => {
      await post({ file: { ...makeFile(), name: undefined } });
      expect(uploaded()).toBe(`users/${USER}/events/new/upload.jpg`);
    });

    it.each([
      ["photo.png", JPEG, "image/jpeg", "photo.jpg"],
      ["picture.jpg", PNG, "image/png", "picture.png"],
      ["pic", GIF, "image/gif", "pic.gif"],
      ["pic.bmp", WEBP, "image/webp", "pic.webp"],
    ])("takes the extension from the real bytes (%p)", async (name, head, type, expected) => {
      await post({ file: makeFile({ name, head, type }) });
      expect(uploaded()).toBe(`users/${USER}/events/new/${expected}`);
    });

    it("keeps at most 80 characters of the name", async () => {
      await post({ file: makeFile({ name: `${"a".repeat(120)}.jpg` }) });
      expect(uploaded()).toBe(`users/${USER}/events/new/${"a".repeat(80)}.jpg`);
    });
  });

  it("answers 200 with the stored file and uploads with the real type", async () => {
    const file = makeFile();
    expect(await post({ file })).toEqual({
      body: { url: STORED.url, filename: STORED.pathname, size: MB, contentType: "image/jpeg" },
      status: 200,
    });
    expect(put).toHaveBeenCalledWith(`users/${USER}/events/new/photo.jpg`, file, {
      access: "public",
      addRandomSuffix: true,
      contentType: "image/jpeg",
    });
  });

  describe("storage errors", () => {
    it.each([
      ["rate limit hit", 429, "Upload rate limit exceeded. Please try again later."],
      ["quota exceeded", 507, "Storage quota exceeded. Please contact support."],
      ["boom", 500, "Failed to upload image. Please try again."],
    ])("%p becomes HTTP %i", async (message, status, error) => {
      put.mockRejectedValue(new Error(message));
      expect(await post({ file: makeFile() })).toEqual({ body: { error }, status });
      expect(errorSpy).toHaveBeenCalledWith("Vercel Blob Upload Error (Event):", message);
    });

    it.each([[undefined], [{}], [null]])("does not crash when the error is %p", async (rejection) => {
      put.mockRejectedValue(rejection);
      expect((await post({ file: makeFile() })).status).toBe(500);
    });

    it("adds details only in development", async () => {
      const original = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = "development";
        put.mockRejectedValue(new Error("boom"));
        expect((await post({ file: makeFile() })).body.details).toBe("boom");
        put.mockRejectedValue(undefined);
        expect((await post({ file: makeFile() })).body.details).toBeUndefined();
        process.env.NODE_ENV = "production";
        put.mockRejectedValue(new Error("boom"));
        expect((await post({ file: makeFile() })).body.details).toBeUndefined();
      } finally {
        process.env.NODE_ENV = original;
      }
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("event-image DELETE", () => {
  const remove = (body) => eventImage.DELETE(jsonRequest(body));
  const mine = blobUrl(`users/${USER}/events/new/photo.jpg`);

  it("answers 401 with the message when signed out", async () => {
    mockRequireUser.mockResolvedValue(null);
    expect(await remove({ url: mine })).toEqual({ body: { error: "Authentication required." }, status: 401 });
    expect(del).not.toHaveBeenCalled();
  });

  it("refuses a body that is not JSON", async () => {
    expect(await eventImage.DELETE(brokenJson())).toEqual({ body: { error: "Invalid request body." }, status: 400 });
  });

  it.each([[null], [undefined], [{}], [{ url: "" }], [{ url: 42 }], [{ url: ["x"] }], [{ url: {} }], [{ url: true }]])(
    "needs a url string (body %p)",
    async (body) => {
      expect(await remove(body)).toEqual({ body: { error: "Image URL is required" }, status: 400 });
      expect(del).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["text that is not a url", "not a url"],
    ["another host with the right folder", blobUrl(`users/${USER}/a.jpg`, { host: "evil.com" })],
    ["a host that only ends the same way", blobUrl(`users/${USER}/a.jpg`, { host: "evilblob.vercel-storage.com" })],
    ["plain http", blobUrl(`users/${USER}/a.jpg`, { proto: "http" })],
    ["another user's folder", blobUrl(`users/${OTHER}/a.jpg`)],
    ["a folder that is not users/", blobUrl(`vendor-images/${USER}/a.jpg`)],
    ["a path climbing out", blobUrl(`users/${USER}/../${OTHER}/a.jpg`)],
  ])("refuses %s", async (_label, url) => {
    expect(await remove({ url })).toEqual({ body: { error: "Invalid Vercel Blob URL" }, status: 400 });
    expect(del).not.toHaveBeenCalled();
  });

  it("deletes the caller's own file, on a subdomain or on the bare host", async () => {
    expect(await remove({ url: mine })).toEqual({ body: { message: "Image deleted successfully", url: mine }, status: 200 });
    expect(del).toHaveBeenCalledWith(mine);
    const bare = blobUrl(`users/${USER}/events/new/photo.jpg`, { host: "blob.vercel-storage.com" });
    expect((await remove({ url: bare })).status).toBe(200);
  });

  describe("storage errors", () => {
    it("answers 404 when the file is already gone", async () => {
      del.mockRejectedValue(new Error("Blob not found"));
      expect(await remove({ url: mine })).toEqual({ body: { error: "Image not found or already deleted" }, status: 404 });
      expect(errorSpy).toHaveBeenCalledWith("Vercel Blob Delete Error (Event):", "Blob not found");
    });

    it("answers 500 for any other error", async () => {
      del.mockRejectedValue(new Error("boom"));
      expect(await remove({ url: mine })).toEqual({ body: { error: "Failed to delete image" }, status: 500 });
    });

    it.each([[undefined], [{}], [null]])("does not crash when the error is %p", async (rejection) => {
      del.mockRejectedValue(rejection);
      expect((await remove({ url: mine })).status).toBe(500);
    });

    it("adds details only in development", async () => {
      const original = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = "development";
        del.mockRejectedValue(new Error("boom"));
        expect((await remove({ url: mine })).body.details).toBe("boom");
        del.mockRejectedValue(undefined);
        expect((await remove({ url: mine })).body.details).toBeUndefined();
        process.env.NODE_ENV = "production";
        del.mockRejectedValue(new Error("boom"));
        expect((await remove({ url: mine })).body.details).toBeUndefined();
      } finally {
        process.env.NODE_ENV = original;
      }
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("feedback-image POST", () => {
  const post = (fields) => feedbackImage.POST(formRequest(fields));

  it("answers 401 with the message when signed out", async () => {
    mockRequireUser.mockResolvedValue(null);
    expect(await post({ file: makeFile() })).toEqual({ body: { error: "Unauthorized" }, status: 401 });
    expect(put).not.toHaveBeenCalled();
  });

  it.each([["no file", null], ["an empty file", makeFile({ size: 0 })]])("answers 200 with an empty url for %s", async (_label, file) => {
    expect(await post({ file })).toEqual({ body: { url: "" }, status: 200 });
    expect(put).not.toHaveBeenCalled();
  });

  it("refuses a file with no name", async () => {
    expect(await post({ file: { ...makeFile(), name: "" } })).toEqual({
      body: { error: "No valid image file provided." },
      status: 400,
    });
  });

  it("refuses a type that is not an image the app accepts", async () => {
    expect(await post({ file: makeFile({ type: "image/svg+xml" }) })).toEqual({
      body: { error: "Unsupported image format." },
      status: 400,
    });
    expect(put).not.toHaveBeenCalled();
  });

  it.each(["image/jpeg", "image/png", "image/webp", "image/gif"])("accepts %s", async (type) => {
    const file = makeFile({ type });
    expect((await post({ file })).status).toBe(200);
    expect(put).toHaveBeenCalledWith(`feedback-images/${USER}/photo.jpg`, file, {
      access: "public",
      addRandomSuffix: true,
      contentType: type,
    });
  });

  it("refuses a file over 5MB with 413 and accepts exactly 5MB", async () => {
    expect(await post({ file: makeFile({ size: 5 * MB + 1 }) })).toEqual({
      body: { error: "Image size exceeds 5MB limit." },
      status: 413,
    });
    expect((await post({ file: makeFile({ size: 5 * MB }) })).status).toBe(200);
  });

  it("stores a hostile name safely, under the user's folder", async () => {
    await post({ file: makeFile({ name: "../../etc/passwd.jpg" }) });
    expect(put.mock.calls[0][0]).toBe(`feedback-images/${USER}/_._etc_passwd.jpg`);
  });

  it("answers 200 with the stored file", async () => {
    expect(await post({ file: makeFile() })).toEqual({
      body: { url: STORED.url, filename: STORED.pathname },
      status: 200,
    });
  });

  it("answers 500 with a generic message and logs the error", async () => {
    const failure = new Error("boom");
    put.mockRejectedValue(failure);
    expect(await post({ file: makeFile() })).toEqual({
      body: { error: "Failed to upload image. Please try again." },
      status: 500,
    });
    expect(errorSpy).toHaveBeenCalledWith("Feedback Image Upload Error:", failure);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("feedback-image DELETE", () => {
  const remove = (target) => feedbackImage.DELETE(feedbackDeleteRequest(target));
  const mine = blobUrl(`feedback-images/${USER}/photo.jpg`);

  it("answers 401 with the message when signed out", async () => {
    mockRequireUser.mockResolvedValue(null);
    expect(await remove(mine)).toEqual({ body: { error: "Unauthorized" }, status: 401 });
    expect(del).not.toHaveBeenCalled();
  });

  it("needs a url", async () => {
    expect(await remove(undefined)).toEqual({ body: { error: "No URL provided for deletion." }, status: 400 });
  });

  it.each([
    ["another host", blobUrl(`feedback-images/${USER}/a.jpg`, { host: "evil.com" })],
    ["plain http", blobUrl(`feedback-images/${USER}/a.jpg`, { proto: "http" })],
    ["another user's folder", blobUrl(`feedback-images/${OTHER}/a.jpg`)],
    ["a different top folder", blobUrl(`users/${USER}/a.jpg`)],
  ])("refuses %s", async (_label, target) => {
    expect(await remove(target)).toEqual({ body: { error: "Invalid image URL." }, status: 400 });
    expect(del).not.toHaveBeenCalled();
  });

  it("deletes the caller's own file", async () => {
    expect(await remove(mine)).toEqual({ body: { message: "Orphaned image cleaned up successfully." }, status: 200 });
    expect(del).toHaveBeenCalledWith(mine);
  });

  it("answers 500 with a generic message and logs the error", async () => {
    const failure = new Error("boom");
    del.mockRejectedValue(failure);
    expect(await remove(mine)).toEqual({ body: { error: "Failed to cleanup orphaned image." }, status: 500 });
    expect(errorSpy).toHaveBeenCalledWith("Atomic Cleanup Error (Feedback):", failure);
  });
});