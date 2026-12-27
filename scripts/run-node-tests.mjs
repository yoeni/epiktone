// Runs every tests/*.test.js with the built-in Node test runner.
// Node 20's `node --test` does not expand globs and cmd.exe (npm's shell on
// Windows) does not either, so the file list is built here. tests/browser-audio.js
// is a separate Web Audio preview check and is intentionally not matched.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = readdirSync(join(root, "tests"))
  .filter((name) => name.endsWith(".test.js"))
  .sort()
  .map((name) => join("tests", name));

if (files.length === 0) {
  console.error("No tests/*.test.js files found.");
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", ...files], { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);
