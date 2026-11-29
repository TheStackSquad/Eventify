// Usage (from anywhere):  node apply-fe-m0.mjs <path-to-eventify-repo> [--force]
// Copies the frontend/ files into the repo, adds the "test:events" npm script, and prints next steps.
// It never overwrites an existing file whose content differs unless you pass --force.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(process.argv[2] || "");
const force = process.argv.includes("--force");
if (!process.argv[2] || !existsSync(join(repo, "frontend", "package.json"))) {
  console.error("Give the path of the Eventify repo (the folder that contains frontend/package.json).");
  process.exit(1);
}
const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
let copied = 0, same = 0; const conflicts = [];
for (const file of walk(join(here, "frontend"))) {
  const rel = relative(here, file);
  const dest = join(repo, rel);
  if (existsSync(dest)) {
    if (readFileSync(dest).equals(readFileSync(file))) { same++; continue; }
    if (!force) { conflicts.push(rel); continue; }
  }
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(file, dest);
  copied++;
}
const pkgPath = join(repo, "frontend", "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
let scriptAdded = false;
if (!pkg.scripts?.["test:events"]) {
  pkg.scripts = { ...pkg.scripts, "test:events": "jest src/__tests__/events --verbose" };
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  scriptAdded = true;
}
console.log(`copied ${copied}, unchanged ${same}, conflicts ${conflicts.length}, npm script added: ${scriptAdded}`);
conflicts.forEach((c) => console.log("  NOT overwritten (differs): " + c));
console.log("\nNext, in the frontend folder (Git Bash):\n  TZ=Africa/Lagos npm run test:events\n  npm run test:events      # 2 Lagos-only tests skip here\n  npm test                 # your existing suite should be unchanged");
