import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// cmd.exe leaves globs untouched, and scanning all of test/ also runs helpers.
const files = readdirSync("test")
  .filter((name) => name.endsWith(".test.js"))
  .sort()
  .map((name) => `test/${name}`);

if (!files.length) throw new Error("No test/*.test.js files found");
const result = spawnSync(process.execPath, ["--test", ...process.argv.slice(2), ...files], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
