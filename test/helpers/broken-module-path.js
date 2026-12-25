// A PSModulePath as Windows PowerShell 5.1 inherits it from a pwsh 7 shell
// through Node: its own modules are found there first, in versions 5.1 can't
// load. The folder is made here, so it needs no PowerShell 7 on the machine.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Sets it for the rest of test `t`, then puts the old one back. */
export function breakModulePath(t) {
  const modules = mkdtempSync(join(tmpdir(), "revive-modules-"));
  for (const [name, cmdlet] of [["Microsoft.PowerShell.Security", "Get-Acl"], ["Microsoft.PowerShell.Management", "Get-Process"]]) {
    mkdirSync(join(modules, name));
    writeFileSync(join(modules, name, `${name}.psd1`), `@{ ModuleVersion = '7.0.0.0'; PowerShellVersion = '7.0'; CmdletsToExport = @('${cmdlet}') }\n`);
  }
  const before = process.env.PSModulePath;
  process.env.PSModulePath = modules;
  t.after(() => {
    if (before === undefined) delete process.env.PSModulePath;
    else process.env.PSModulePath = before;
    rmSync(modules, { recursive: true, force: true });
  });
}
