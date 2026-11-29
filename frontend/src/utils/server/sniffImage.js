// frontend/src/utils/server/sniffImage.js
// Server-only. Identify an image by its first bytes instead of trusting the
// browser-declared type or the file name.

const startsWith = (bytes, signature, offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);

const ascii = (text) => Array.from(text).map((c) => c.charCodeAt(0));

/** Returns "image/jpeg" | "image/png" | "image/gif" | "image/webp", or null when the bytes are not one of those. */
export function sniffImageType(bytes) {
  if (!bytes || typeof bytes.length !== "number") return null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))) return "image/gif";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  return null;
}

/** Reads the first `length` bytes of a File/Blob. */
export async function readImageHead(file, length = 16) {
  const buffer = await file.slice(0, length).arrayBuffer();
  return new Uint8Array(buffer);
}

export const EXTENSION_FOR_TYPE = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};
