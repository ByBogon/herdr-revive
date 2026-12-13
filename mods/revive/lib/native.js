// Herdr Core 0.1.23 exposes the foreground via hc, but keeps OSC 7577 resume
// records in private state. Treat that format as optional, read-only evidence.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { agentKey, canonicalSession, isOneShot, PREFIX } from "./core.js";
import { defaultSocket } from "./extension.js";
import { codexConversation } from "./sessions.js";
import { snapshotId, terminalAddress } from "./snapshots.js";

const privateToUser = stat => stat.uid === process.getuid() && !(stat.mode & 0o077);

function coreRecords() {
  const rows = new Map();
  const socket = defaultSocket();
  const { HC_TERMINAL_SOCKET, HC_SOCKET, HC_SESSION } = process.env;
  if (!isAbsolute(socket) || (HC_SESSION && HC_SESSION !== "default") ||
      [HC_TERMINAL_SOCKET, HC_SOCKET].some(s => s && s !== socket)) return rows;
  try {
    const dir = dirname(socket);
    const parent = lstatSync(dir);
    if (!parent.isDirectory() || !privateToUser(parent)) return rows;
    const fd = openSync(join(dir, "terminals.json"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const file = fstatSync(fd);
      if (!file.isFile() || !privateToUser(file) || file.size > 16 * 1024 * 1024) return rows;
      const { terminals } = JSON.parse(readFileSync(fd, "utf8"));
      for (const row of Object.values(terminals)) {
        if (terminalAddress(row?.address)) rows.set(row.address, rows.has(row.address) ? null : row);
      }
    } finally { closeSync(fd); }
  } catch { return new Map(); }
  return rows;
}

// One read per inventory. Never return Core's token, command, flags or text.
export function nativeCodexLookup(vetFolder) {
  let rows;
  return (t, proc) => {
    if (!process.getuid) return null;
    const fg = t.foreground;
    const started = Date.parse(proc?.since);
    if (!terminalAddress(t.address) || t.state !== "live" || t.keep !== true ||
        !Number.isSafeInteger(t.created_ms) || !Number.isFinite(started) || started + 1000 < t.created_ms ||
        agentKey(null, proc.argv) !== "codex" || isOneShot("codex", fg.argv)) return null;
    rows ??= coreRecords();
    const saved = rows.get(t.address);
    if (saved?.state !== "live" || saved.keep !== true || saved.created_ms !== t.created_ms ||
        saved.pid !== t.pid || saved.foreground?.pid !== fg.pid || saved.foreground.cwd !== fg.cwd) return null;
    const { root, user, words } = saved.resume ?? {};
    const word = words?.[fg.pid];
    const record = word?.record;
    if (user !== String(process.getuid()) || root?.pid !== t.pid || !Number.isSafeInteger(root.start) ||
        record?.owner?.pid !== fg.pid || !Number.isSafeInteger(record.owner.start) || record.gone_since !== null ||
        !Number.isSafeInteger(word.time) || word.time < started / 1000 || word.time > Date.now() / 1000) return null;
    if (fg.pid === t.pid ? record.owner.start !== root.start :
      proc.ppid !== t.pid || !Array.isArray(record.ancestors) ||
      !record.ancestors.some(a => a?.pid === root.pid && a.start === root.start)) return null;
    const argv = record.argv;
    if (!Array.isArray(argv) || argv.length !== 3 || typeof argv[0] !== "string" ||
        basename(argv[0]) !== "codex" || argv[1] !== "resume" || !snapshotId(argv[2], "codex")) return null;
    const session = canonicalSession("codex", argv[2]);
    if (t.labels?.[PREFIX + "forgotten." + session] === "1") return null;
    const cwd = vetFolder(fg.cwd);
    if (!cwd || vetFolder(record.owner_cwd) !== cwd || vetFolder(record.reported_cwd) !== cwd ||
        vetFolder(codexConversation(session)?.cwd) !== cwd) return null;
    return { session, cwd };
  };
}
