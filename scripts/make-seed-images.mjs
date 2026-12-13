// frontend/scripts/make-seed-images.mjs
//
// DEV ONLY. Draws 12 soft "event lighting" pictures into public/seed/ so seeded vendors have an image.
// Run from the frontend folder:  node scripts/make-seed-images.mjs
// Remove before production:      delete the public/seed folder (and run dev_unseed.sql).
import { mkdirSync } from "node:fs";
import { join } from "node:path";

let sharp;
try {
  ({ default: sharp } = await import("sharp"));
} catch {
  console.error(
    "sharp is not installed. Run: npm i -D sharp   (then run this script again)",
  );
  process.exit(1);
}

const palettes = [
  ["#E26B00", "#F54A00"],
  ["#4B2BE8", "#EC3A9B"],
  ["#0E8F6B", "#0B5FA5"],
  ["#C2185B", "#7B1FA2"],
  ["#F5A300", "#E26B00"],
  ["#1D4ED8", "#0891B2"],
  ["#B91C1C", "#F59E0B"],
  ["#4338CA", "#0EA5E9"],
  ["#047857", "#65A30D"],
  ["#9D174D", "#F97316"],
  ["#6D28D9", "#DB2777"],
  ["#0F766E", "#2563EB"],
];

// the same pictures every time
let state = 7;
const rand = () => {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
};

const dots = () =>
  Array.from({ length: 14 }, () => {
    const r = 30 + rand() * 90;
    return `<circle cx="${Math.round(rand() * 1200)}" cy="${Math.round(rand() * 800)}" r="${Math.round(r)}" opacity="${(0.15 + rand() * 0.35).toFixed(2)}"/>`;
  }).join("");

const svg = ([
  a,
  b,
]) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="f"><feGaussianBlur stdDeviation="14"/></filter></defs>
<rect width="1200" height="800" fill="url(#g)"/><g filter="url(#f)" fill="#fff">${dots()}</g></svg>`;

const out = join(process.cwd(), "public", "seed");
mkdirSync(out, { recursive: true });
for (const [i, palette] of palettes.entries()) {
  await sharp(Buffer.from(svg(palette)))
    .jpeg({ quality: 82 })
    .toFile(join(out, `vendor-${i + 1}.jpg`));
}
console.log(`Wrote ${palettes.length} pictures to ${out}`);
