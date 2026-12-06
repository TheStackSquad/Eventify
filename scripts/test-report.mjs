#!/usr/bin/env node
// Refreshes the machine-made parts of frontend/src/__tests__/<domain>/TEST_REPORT.txt:
// the title block, section 1 (vitals) and section 2 (file inventory).
// Text outside the [[AUTO:BEGIN x]] ... [[AUTO:END x]] markers is written by people and never touched.
//   node scripts/test-report.mjs api
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const domain = process.argv[2];
if (!domain) {
  console.error(
    "usage: node scripts/test-report.mjs <domain>   (api, auth, checkout, common, tickets, vendors)",
  );
  process.exit(2);
}

const isWin = process.platform === "win32";
const sh = (cmd, args, cwd) =>
  spawnSync(cmd, args, { cwd, shell: isWin, encoding: "utf8" });
const root = sh("git", ["rev-parse", "--show-toplevel"]).stdout.trim();
const front = path.join(root, "frontend");
const domainDir = path.join(front, "src", "__tests__", domain);
const reportPath = path.join(domainDir, "TEST_REPORT.txt");
if (!existsSync(reportPath)) {
  console.error(`No report at ${reportPath}`);
  process.exit(2);
}

const jsonPath = path.join(
  mkdtempSync(path.join(tmpdir(), "test-report-")),
  "jest.json",
);
const started = Date.now();
sh(
  "npm",
  [
    "run",
    `test:${domain}`,
    "--",
    "--silent",
    "--json",
    `--outputFile=${jsonPath}`,
  ],
  front,
);
const seconds = ((Date.now() - started) / 1000).toFixed(1);
if (!existsSync(jsonPath)) {
  console.error(`Jest did not write a result. Run: npm run test:${domain}`);
  process.exit(1);
}
const r = JSON.parse(readFileSync(jsonPath, "utf8"));

const pad = (s, n) => String(s).padEnd(n);
const rel = (file) => path.relative(domainDir, file).replaceAll("\\", "/");
const status =
  r.numFailedTests > 0 || r.numFailedTestSuites > 0
    ? "RED"
    : r.numPendingTests > 0
      ? "AMBER"
      : "GREEN";
const stamp = new Date().toLocaleString("sv-SE").slice(0, 16);
const branch = sh("git", ["branch", "--show-current"], root).stdout.trim();
const commit = sh("git", ["rev-parse", "--short", "HEAD"], root).stdout.trim();
const jestVersion = sh("npx", ["jest", "--version"], front).stdout.trim();
const project = domain === "api" ? "node" : "jsdom";

const header = [
  `${pad(`TEST REPORT — ${domain}/`, 58)}Status: ${status}`,
  `Generated : ${stamp}   Branch: ${branch}   Commit: ${commit}`,
  `Runner    : Jest ${jestVersion} | Node ${process.version} | Project(s): ${project}`,
  `Command   : npm run test:${domain}`,
].join("\n");

const failing = r.testResults.flatMap((s) =>
  s.assertionResults
    .filter((a) => a.status === "failed")
    .map((a) => `${rel(s.name)}: ${a.fullName}`),
);
const vitals = [
  `Suites : ${r.numPassedTestSuites}/${r.numTotalTestSuites}        Tests : ${r.numPassedTests} passed, ${r.numFailedTests} failed, ${r.numPendingTests} skipped`,
  `Runtime: ${seconds}s (wall clock, including start-up)   Flaky/timeouts observed: not assessed by this script`,
  `Coverage: not measured here (npm run test:coverage)`,
  ...failing.map((f) => `FAILING : ${f}`),
].join("\n");

const inventory = r.testResults
  .map(
    (s) =>
      `${pad(rel(s.name), 34)} ${pad(`${s.assertionResults.length} tests`, 11)} ${s.status === "passed" ? "PASS" : "FAIL"}`,
  )
  .sort()
  .join("\n");

const fill = (text, name, body) => {
  const re = new RegExp(
    `(\\[\\[AUTO:BEGIN ${name}\\]\\][^\\n]*\\r?\\n)[\\s\\S]*?(\\[\\[AUTO:END ${name}\\]\\])`,
  );
  if (!re.test(text))
    throw new Error(`marker "${name}" is missing in ${reportPath}`);
  return text.replace(re, (_all, begin, end) => `${begin}${body}\n${end}`);
};

let text = readFileSync(reportPath, "utf8");
text = fill(
  fill(fill(text, "header", header), "vitals", vitals),
  "inventory",
  inventory,
);
writeFileSync(reportPath, text);
console.log(
  `Updated ${path.relative(root, reportPath)}: ${status}, ${r.numPassedTests}/${r.numTotalTests} tests`,
);
process.exit(status === "RED" ? 1 : 0);
