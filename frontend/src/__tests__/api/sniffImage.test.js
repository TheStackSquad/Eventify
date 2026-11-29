/** @jest-environment node */
// frontend/src/__tests__/api/sniffImage.test.js
import { sniffImageType, readImageHead, EXTENSION_FOR_TYPE } from "@/utils/server/sniffImage";

const bytes = (...values) => Uint8Array.from(values);
const ascii = (text) => Array.from(text).map((c) => c.charCodeAt(0));

describe("sniffImageType", () => {
  it("recognises the four allowed image formats by their first bytes", () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toBe("image/jpeg");
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0))).toBe("image/png");
    expect(sniffImageType(bytes(...ascii("GIF87a"), 1, 0))).toBe("image/gif");
    expect(sniffImageType(bytes(...ascii("GIF89a"), 1, 0))).toBe("image/gif");
    expect(sniffImageType(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")))).toBe("image/webp");
  });

  it("rejects look-alikes, text, scripts and empty input", () => {
    expect(sniffImageType(bytes(...ascii("<html><body>")))).toBeNull();
    expect(sniffImageType(bytes(...ascii("<svg xmlns=")))).toBeNull();
    expect(sniffImageType(bytes(...ascii("%PDF-1.7")))).toBeNull();
    expect(sniffImageType(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WAVE")))).toBeNull(); // RIFF but not WebP
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull(); // PNG signature cut short
    expect(sniffImageType(bytes())).toBeNull();
    expect(sniffImageType(null)).toBeNull();
    expect(sniffImageType(undefined)).toBeNull();
  });
});

describe("readImageHead", () => {
  it("reads the first bytes of a file-like object", async () => {
    const file = { slice: (start, end) => ({ arrayBuffer: async () => Uint8Array.from([255, 216, 255, 1, 2]).slice(start, end).buffer }) };
    const head = await readImageHead(file, 3);
    expect(Array.from(head)).toEqual([255, 216, 255]);
  });
});

describe("EXTENSION_FOR_TYPE", () => {
  it("maps every sniffable type to a safe extension", () => {
    expect(EXTENSION_FOR_TYPE).toEqual({ "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" });
  });
});
