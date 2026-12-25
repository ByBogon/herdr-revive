// Preloaded by the Microsoft Store pwsh prompt-shell test in a fresh Node
// process. Simulates Windows where herdr-core reports the terminal's own shell
// as foreground while the agent (claude.exe) is its direct child.
import child from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";
import assert from "node:assert/strict";

Object.defineProperty(process, "platform", { value: "win32" });
process.getuid = undefined;
process.env.REVIVE_HC = "hc-test";
process.env.REVIVE_PS = "ps-test";
process.env.HOME = process.env.TEST_HOME;
process.env.USERPROFILE = process.env.TEST_HOME;

const work = process.env.TEST_WORK;
const S0 = "2026-01-01T00:00:00.000Z";
const S1 = "2026-01-01T00:00:05.000Z";
const logPath = process.env.CALL_LOG;
const appendFileSync = fs.appendFileSync.bind(fs);
const log = (entry) => appendFileSync(logPath, JSON.stringify(entry) + "\n");
const shellPid = process.env.ALIVE_SHELL === "1" ? process.pid : 800;
const wrapper = process.env.WRAPPER_FOREGROUND === "1";
const foregroundArgv = wrapper
  ? ["C:\\Program Files\\launcher\\launcher.exe"]
  : ["C:\\Program Files\\WindowsApps\\pwsh.exe", "-NoExit", "-Command", "$global:__hc_prompt = $function:prompt"];
const foregroundCommand = wrapper
  ? '"C:\\Program Files\\launcher\\launcher.exe"'
  : '"C:\\Program Files\\WindowsApps\\pwsh.exe" -NoExit -Command "$global:__hc_prompt = $function:prompt"';
const terminal = {
  address: "t1", state: "live", keep: true, created_ms: 1,
  pid: shellPid,
  foreground: { pid: shellPid, argv: foregroundArgv, cwd: work },
  labels: JSON.parse(process.env.TERMINAL_LABELS || "{}"),
};
const childCommand = process.env.CHILD_COMMAND || '"C:\\Users\\me\\.local\\bin\\claude.exe" --model opus';
const rows = [
  { p: shellPid, pp: 1, s: S0, c: foregroundCommand },
  { p: 801, pp: shellPid, s: S1, c: childCommand },
];
if (process.env.HOOK_ANCESTRY === "1") {
  rows.push({ p: process.ppid, pp: 801, s: S1, c: '"node" hook' });
}
const owners = (env) => JSON.stringify(Object.fromEntries(JSON.parse(env.REVIVE_PATHS).map((path) => [path, true])));
const processes = (env) => {
  const asked = env.REVIVE_PIDS ? new Set(env.REVIVE_PIDS.split(",").map(Number)) : null;
  return JSON.stringify(asked ? rows.filter((row) => asked.has(row.p)) : rows);
};

child.execFile = () => assert.fail("unexpected direct execFile");
child.execFile[promisify.custom] = async (bin, args, options = {}) => {
  const env = options.env ?? {};
  if (bin === "hc-test") {
    const [cmd, ...rest] = args;
    log({ bin, cmd, args });
    if (cmd === "ls") return { stdout: JSON.stringify({ terminals: [terminal] }) };
    if (cmd === "get") return { stdout: JSON.stringify(terminal) };
    if (cmd === "label") {
      for (const arg of rest) {
        const at = arg.indexOf("=");
        if (at < 0) continue;
        const key = arg.slice(0, at);
        const value = arg.slice(at + 1);
        if (value === "") delete terminal.labels[key];
        else terminal.labels[key] = value;
      }
      return { stdout: "" };
    }
    if (cmd === "send" || cmd === "keys") return { stdout: "" };
    assert.fail(`unexpected hc command: ${args.join(" ")}`);
  }
  assert.equal(bin, "ps-test");
  log({ bin, pids: env.REVIVE_PIDS ?? null, paths: env.REVIVE_PATHS ?? null });
  if (env.REVIVE_PATHS) return { stdout: owners(env) };
  return { stdout: processes(env) };
};
child.execFileSync = (bin, _args, options = {}) => {
  // The ACL check of the reboot messages file: private.
  // SLOW_ACL: too slow for the usual limit, as when every shell asks at once at boot.
  if (options.env?.REVIVE_SNAPSHOT_PATH) {
    // ACL_MODE: how the reboot messages file's ACL check behaves ("slow-once",
    // "always-timeout", "error"); ACL_LOG gets each attempt's timeout in ms.
    const mode = process.env.ACL_MODE || (process.env.SLOW_ACL === "1" ? "slow-once" : "");
    if (process.env.ACL_LOG) appendFileSync(process.env.ACL_LOG, `${options.timeout}\n`);
    if (mode === "always-timeout" || (mode === "slow-once" && options.timeout <= 15_000)) {
      throw Object.assign(new Error("spawnSync ETIMEDOUT"), { code: "ETIMEDOUT" });
    }
    if (mode === "error") throw Object.assign(new Error("spawnSync EPERM"), { code: "EPERM" });
    return "";
  }
  assert.equal(bin, "ps-test");
  const env = options.env ?? {};
  log({ bin, sync: true, paths: env.REVIVE_PATHS ?? null });
  if (env.REVIVE_PATHS) return owners(env);
  return "Bypass\n";
};
syncBuiltinESMExports();
