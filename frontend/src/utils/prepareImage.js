// Shrinks a picked photo in the browser before upload. The upload route refuses files over 5MB.
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const SMALL_ENOUGH = 400 * 1024;
const MAX_EDGE = 1600;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export function fitWithin(width, height, max = MAX_EDGE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function shrinkInBrowser(file) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
}

/** { ok: true, file } or { ok: false, message }. Never throws. */
export async function prepareImageFile(file, { shrink = shrinkInBrowser } = {}) {
  if (!file || !TYPES.includes(file.type)) return { ok: false, message: "Use a JPEG, PNG, WebP or GIF image." };
  let chosen = file;
  if (file.type !== "image/gif" && file.size > SMALL_ENOUGH) {
    try {
      const blob = await shrink(file);
      if (blob && blob.size < file.size) {
        const extension = blob.type.split("/")[1];
        chosen = new File([blob], file.name.replace(/\.[^.]+$/, "") + "." + extension, { type: blob.type });
      }
    } catch {
      // Keep the original; the size check below still applies.
    }
  }
  if (chosen.size > MAX_UPLOAD_BYTES) return { ok: false, message: "That image is over 5MB. Please choose a smaller one." };
  return { ok: true, file: chosen };
}
