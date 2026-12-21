// Preloaded by the Microsoft Store PowerShell test in a fresh Node process.
// Simulates Windows where the Store's App Execution Alias is visible to
// lstat but not stat/exists, and a PowerShell 7 shell leaks PSModulePath into
// Windows PowerShell 5.1.
import child from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

Object.defineProperty(process, "platform", { value: "win32" });
process.getuid = undefined;

const aliasDir = process.env.STORE_PS_ALIAS_DIR;
const alias = join(aliasDir, "pwsh.exe").toLowerCase();
const hasAlias = process.env.STORE_PS_ALIAS === "1";
const logPath = process.env.CALL_LOG;
const originalExists = fs.existsSync;
const originalLstat = fs.lstatSync;
const appendFileSync = fs.appendFileSync.bind(fs);

fs.existsSync = (path) => (hasAlias && String(path).toLowerCase() === alias ? false : originalExists(path));
fs.lstatSync = (path, options) => (hasAlias && String(path).toLowerCase() === alias
  ? { isDirectory: () => false, isFile: () => false, isSymbolicLink: () => true }
  : originalLstat(path, options));

process.env.PATH = aliasDir;
process.env.PATHEXT = ".COM;.EXE;.BAT;.CMD";
process.env.HOME = process.env.TEST_HOME;
process.env.USERPROFILE = process.env.TEST_HOME;
process.env.REVIVE_PWSH_PROFILE = join(process.env.TEST_HOME, "pwsh-profile.ps1");
process.env.REVIVE_POWERSHELL_PROFILE = join(process.env.TEST_HOME, "powershell-profile.ps1");
process.env.PSModulePath = process.env.POLLUTED_PSMODULEPATH;
delete process.env.REVIVE_PS;

const hasModulePath = (env) => Object.keys(env).some((key) => key.toLowerCase() === "psmodulepath");

child.execFileSync = (bin, args, options = {}) => {
  const env = options.env ?? {};
  const polluted = hasModulePath(env);
  appendFileSync(logPath, JSON.stringify({ bin, polluted }) + "\n");
  const base = String(bin).split(/[\\/]/).pop().toLowerCase();
  if ((base === "powershell" || base === "powershell.exe") && polluted) {
    throw new Error("Get-ExecutionPolicy : The 'Get-ExecutionPolicy' command was found in the module 'Microsoft.PowerShell.Security', but the module could not be loaded.");
  }
  if (env.REVIVE_PATHS) {
    const asked = JSON.parse(env.REVIVE_PATHS);
    return JSON.stringify(Object.fromEntries(asked.map((path) => [path, true])));
  }
  return "Bypass\n";
};
syncBuiltinESMExports();
