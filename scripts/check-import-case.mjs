#!/usr/bin/env node
// Finds imports that only resolve because Windows ignores letter case. Linux (CI, Vercel,
// Docker) is case-sensitive, so these work on your machine and fail everywhere else.
//   node scripts/check-import-case.mjs
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();
const tracked = execSync("git ls-files frontend", { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  .split("\n")
  .filter(Boolean);
const exact = new Set(tracked);
const lower = new Map(tracked.map((f) => [f.toLowerCase(), f]));

const SOURCE = /^frontend\/(src|e2e)\/.+\.(js|jsx|mjs)$/;
const EXTENSIONS = ["", ".js", ".jsx", ".mjs", ".json", ".css", "/index.js", "/index.jsx"];
const SPECIFIER =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bjest\.(?:mock|requireActual|requireMock)\s*\(\s*)["']([^"']+)["']/g;

const problems = [];
for (const file of tracked.filter((f) => SOURCE.test(f))) {
  const text = readFileSync(path.join(root, file), "utf8");
  for (const match of text.matchAll(SPECIFIER)) {
    const spec = match[1];
    let base;
    if (spec.startsWith("@/")) base = `frontend/src/${spec.slice(2)}`;
    else if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    else continue; // a package, not a file in this repo
    const candidates = EXTENSIONS.map((ext) => base + ext);
    if (candidates.some((c) => exact.has(c))) continue;
    const wrongCase = candidates.map((c) => lower.get(c.toLowerCase())).find(Boolean);
    if (wrongCase) problems.push(`${file}: imports "${spec}" but the tracked file is ${wrongCase}`);
  }
}

if (problems.length) {
  console.error(`${problems.length} import(s) depend on a case-insensitive file system:\n${[...new Set(problems)].join("\n")}`);
  process.exit(1);
}
console.log("All import paths match the case of the tracked files.");