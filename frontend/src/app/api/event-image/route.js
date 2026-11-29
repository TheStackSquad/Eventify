// frontend/src/app/api/event-image/route.js
//
// Event cover images (Vercel Blob). Fixes S1 and E7:
//  - E7: requireUser returns { id } or null; this route used to read auth.user.id,
//    so every upload and delete was answered 401.
//  - S1: DELETE used url.includes("blob.vercel-storage.com") and had no ownership
//    check, so any signed-in user could delete anyone's image. It now parses the URL,
//    matches the exact host, and only allows files under the caller's own folder.
//  - Uploads are identified by their bytes (not the declared type or file name),
//    stored under users/<userId>/, and the extension is set from the real type.
import { put, del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { requireUser } from "@/utils/server/requireUser";
import {
  sniffImageType,
  readImageHead,
  EXTENSION_FOR_TYPE,
} from "@/utils/server/sniffImage";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEW_EVENT_MARKERS = ["new", "new-event"];

const unauthenticated = () =>
  NextResponse.json({ error: "Authentication required." }, { status: 401 });

function sanitizeStem(originalName) {
  const cleaned =
    String(originalName || "")
      .toLowerCase()
      .replace(/[^a-z0-9.-]/g, "_")
      .replace(/\.{2,}/g, ".") // collapse ".." sequences
      .replace(/^[.-]+/, "") // no leading dots or dashes
      .slice(-100) || "upload";
  return cleaned.replace(/\.[a-z0-9]+$/, "").slice(-80) || "upload"; // the extension is re-added from the real type
}

/**
 * POST /api/event-image   multipart/form-data { file, eventId? }
 */
export async function POST(request) {
  try {
    const user = await requireUser(request);
    if (!user) return unauthenticated();

    const formData = await request.formData();
    const file = formData.get("file");
    const rawEventId = formData.get("eventId");

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No image file provided." }, { status: 400 });
    }

    let eventSegment = "new";
    if (rawEventId && !NEW_EVENT_MARKERS.includes(String(rawEventId))) {
      if (!UUID_PATTERN.test(String(rawEventId))) {
        return NextResponse.json({ error: "Invalid event id." }, { status: 400 });
      }
      eventSegment = String(rawEventId).toLowerCase();
    }

    if (!(file.size > 0)) {
      return NextResponse.json({ error: "The image file is empty." }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `Image exceeds the ${MAX_FILE_SIZE / 1024 / 1024}MB limit.` },
        { status: 400 },
      );
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: "Invalid file type. Use JPEG, PNG, WebP or GIF." },
        { status: 400 },
      );
    }

    // Trust the bytes, not the label.
    const sniffed = sniffImageType(await readImageHead(file));
    if (!sniffed || sniffed !== file.type) {
      return NextResponse.json(
        { error: "The file is not a valid image of the type it claims to be." },
        { status: 400 },
      );
    }

    const filename = `${sanitizeStem(file.name)}.${EXTENSION_FOR_TYPE[sniffed]}`;
    // Uploads live under the uploader's own id, so a URL proves its owner (see DELETE).
    const pathname = `users/${user.id}/events/${eventSegment}/${filename}`;

    const blob = await put(pathname, file, {
      access: "public",
      addRandomSuffix: true,
      contentType: sniffed,
    });

    return NextResponse.json(
      { url: blob.url, filename: blob.pathname, size: file.size, contentType: sniffed },
      { status: 200 },
    );
  } catch (error) {
    console.error("Vercel Blob Upload Error (Event):", error?.message);

    if (error?.message?.includes("rate limit")) {
      return NextResponse.json(
        { error: "Upload rate limit exceeded. Please try again later." },
        { status: 429 },
      );
    }
    if (error?.message?.includes("quota")) {
      return NextResponse.json(
        { error: "Storage quota exceeded. Please contact support." },
        { status: 507 },
      );
    }
    return NextResponse.json(
      {
        error: "Failed to upload image. Please try again.",
        details: process.env.NODE_ENV === "development" ? error?.message : undefined,
      },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/event-image   JSON { url }
 * Only the owner can delete, and only files under users/<userId>/.
 */
export async function DELETE(request) {
  try {
    const user = await requireUser(request);
    if (!user) return unauthenticated();

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    const url = body?.url;
    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "Image URL is required" }, { status: 400 });
    }

    // https, exact Vercel Blob host, and the caller's own folder.
    // (.includes() is bypassable: https://evil.com/blob.vercel-storage.com/x.jpg)
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return NextResponse.json({ error: "Invalid Vercel Blob URL" }, { status: 400 });
    }
    const host = parsed.hostname;
    const isBlobHost = host === "blob.vercel-storage.com" || host.endsWith(".blob.vercel-storage.com");
    if (
      parsed.protocol !== "https:" ||
      !isBlobHost ||
      !parsed.pathname.startsWith(`/users/${user.id}/`)
    ) {
      return NextResponse.json({ error: "Invalid Vercel Blob URL" }, { status: 400 });
    }

    await del(url);
    return NextResponse.json({ message: "Image deleted successfully", url }, { status: 200 });
  } catch (error) {
    console.error("Vercel Blob Delete Error (Event):", error?.message);

    if (error?.message?.includes("not found")) {
      return NextResponse.json({ error: "Image not found or already deleted" }, { status: 404 });
    }
    return NextResponse.json(
      {
        error: "Failed to delete image",
        details: process.env.NODE_ENV === "development" ? error?.message : undefined,
      },
      { status: 500 },
    );
  }
}
