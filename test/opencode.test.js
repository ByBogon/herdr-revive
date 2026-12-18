// OpenCode's TUI plugin against a fake V2 TUI API and a fake engine that logs
// what it is sent. OpenCode has no hook files: the plugin runs in the local TUI
// process and follows the selected root session.

import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ID = "ses_d77f5f535ffefGFtR0SCfZQgVN";
const CHILD = "ses_child0000000000000000000";
const OTHER = "ses_other0000000000000000000";
let copies = 0;

/** The plugin and a fake engine in a mod folder of its own, loaded into a fake V2 TUI API. */
async function load(t, { terminal = "t1", delayStart = 0, delayEnd = 0 } = {}) {
  const mod = mkdtempSync(join(tmpdir(), "revive-opencode-"));
  mkdirSync(join(mod, "opencode"));
  writeFileSync(join(mod, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(mod, "revive.mjs"), `import fs from "node:fs";
let text = ""; for await (const c of process.stdin) text += c;
const payload = JSON.parse(text);
if (payload.hook_event_name === "SessionStart") await new Promise(r => setTimeout(r, ${delayStart}));
if (payload.hook_event_name === "SessionEnd") await new Promise(r => setTimeout(r, ${delayEnd}));
fs.appendFileSync(${JSON.stringify(join(mod, "log"))}, JSON.stringify([process.argv.slice(2), payload]) + "\\n");
`);
  const file = join(mod, "opencode", `tui-${copies++}.js`);
  copyFileSync("mods/revive/opencode/tui.js", file);
  const plugin = (await import(pathToFileURL(file))).default;
  const state = {
    route: null,
    sessions: new Map(),
    listeners: new Set(),
  };
  const api = {
    ui: { router: { current: () => state.route } },
    data: {
      session: { get: (id) => state.sessions.get(id) },
      listen: (fn) => { state.listeners.add(fn); return () => state.listeners.delete(fn); },
    },
  };
  const saved = process.env.HC_TERMINAL_ID;
  process.env.HC_TERMINAL_ID = terminal;
  let cleanup;
  try {
    cleanup = plugin.setup(api);
  } finally {
    if (saved === undefined) delete process.env.HC_TERMINAL_ID; else process.env.HC_TERMINAL_ID = saved;
  }
  const log = () => (existsSync(join(mod, "log"))
    ? readFileSync(join(mod, "log"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : []);
  const waitFor = async (predicate, timeout = 2000) => {
    const until = Date.now() + timeout;
    while (!predicate()) {
      if (Date.now() > until) throw new Error("timed out waiting for the plugin");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const emit = (event) => {
    for (const listener of [...state.listeners]) listener({ details: event });
  };
  const close = async () => { if (cleanup) await cleanup(); };
  t.after(close);
  return { plugin, api, state, log, waitFor, emit, close, mod };
}

test("OpenCode's TUI plugin exports a plain V2 plugin", async () => {
  const mod = mkdtempSync(join(tmpdir(), "revive-opencode-id-"));
  mkdirSync(join(mod, "opencode"));
  writeFileSync(join(mod, "package.json"), '{ "type": "module" }\n');
  const file = join(mod, "opencode", "tui.js");
  copyFileSync("mods/revive/opencode/tui.js", file);
  const source = readFileSync(file, "utf8");
  assert.match(source.split("\n")[0], /herdr-revive: OpenCode TUI plugin/);
  const plugin = (await import(pathToFileURL(file))).default;
  assert.equal(plugin.id, "herdr.opencode.revive");
  assert.equal(typeof plugin.setup, "function");
});

test("records the selected root session and its folder, not a child session", async (t) => {
  const oc = await load(t);
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.state.sessions.set(CHILD, { id: CHILD, directory: "/w/sub", parentID: ID });
  oc.state.route = { type: "session", sessionID: CHILD };
  await oc.waitFor(() => oc.log().length === 1);
  const [[args, start]] = oc.log();
  assert.deepEqual(args, ["hook", "--agent", "opencode"]);
  assert.equal(start.hook_event_name, "SessionStart");
  assert.equal(start.session_id, ID);
  assert.equal(start.cwd, "/w");
  assert.equal(start.argv[0], "opencode");

  // Selecting another child of the same root keeps the same record.
  oc.state.route = { type: "session", sessionID: ID };
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(oc.log().length, 1, "same root, no new hook");

  // Switching to another root records the new root in its own folder.
  oc.state.sessions.set(OTHER, { id: OTHER, directory: "/other" });
  oc.state.route = { type: "session", sessionID: OTHER };
  await oc.waitFor(() => oc.log().length === 2);
  assert.equal(oc.log()[1][1].hook_event_name, "SessionStart");
  assert.equal(oc.log()[1][1].session_id, OTHER);
  assert.equal(oc.log()[1][1].cwd, "/other");

  await oc.close();
  await oc.waitFor(() => oc.log().length === 3);
  const end = oc.log()[2][1];
  assert.equal(end.hook_event_name, "SessionEnd");
  assert.equal(end.reason, "prompt_input_exit");
  assert.equal(end.session_id, OTHER);
  assert.equal(end.cwd, "/other");
});

test("updates the recorded directory when it arrives after creation", async (t) => {
  const oc = await load(t);
  oc.state.route = { type: "session", sessionID: ID };
  oc.emit({ type: "session.created", data: { sessionID: ID } });
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/project" } } });
  await oc.close();
  assert.equal(oc.log().at(-2)[1].cwd, "/project");
});

test("leaving the session route forgets the active session", async (t) => {
  const oc = await load(t);
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.state.route = { type: "session", sessionID: ID };
  await oc.waitFor(() => oc.log().length === 1);
  oc.state.route = { type: "home" };
  await oc.waitFor(() => oc.log().length === 2);
  const end = oc.log()[1][1];
  assert.equal(end.hook_event_name, "SessionEnd");
  assert.equal(end.reason, "prompt_input_exit");
  assert.equal(end.session_id, ID);
  // Going back records it again.
  oc.state.route = { type: "session", sessionID: ID };
  await oc.waitFor(() => oc.log().length === 3);
  assert.equal(oc.log()[2][1].hook_event_name, "SessionStart");
  assert.equal(oc.log()[2][1].session_id, ID);
});

test("follows session events and forgets a deleted active session", async (t) => {
  const oc = await load(t);
  // A child arrives before its parent is cached: nothing is recorded yet.
  oc.state.sessions.set(CHILD, { id: CHILD, directory: "/w/sub", parentID: ID });
  oc.state.route = { type: "session", sessionID: CHILD };
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(oc.log(), [], "unknown root is ignored for now");
  // The parent arrives in an event; the local cache resolves the root.
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/w" } } });
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  await oc.waitFor(() => oc.log().length === 1);
  assert.equal(oc.log()[0][1].session_id, ID);
  // Deleting the active root ends its record.
  oc.state.sessions.delete(ID);
  oc.emit({ type: "session.deleted", data: { sessionID: ID } });
  await oc.waitFor(() => oc.log().length === 2);
  assert.equal(oc.log()[1][1].hook_event_name, "SessionEnd");
  assert.equal(oc.log()[1][1].session_id, ID);
});

test("an unknown session route sends nothing", async (t) => {
  const oc = await load(t);
  oc.state.route = { type: "session", sessionID: ID };
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(oc.log(), []);
  await oc.close();
  assert.deepEqual(oc.log(), []);
});

test("a clean exit queues SessionEnd behind a pending SessionStart", async (t) => {
  const oc = await load(t, { delayStart: 100 });
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/w" } } });
  oc.state.route = { type: "session", sessionID: ID };
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/w" } } });
  await oc.close();
  await oc.waitFor(() => oc.log().length === 2);
  assert.deepEqual(oc.log().map(([, p]) => p.hook_event_name), ["SessionStart", "SessionEnd"]);
});

test("the plugin preserves default signal termination", { skip: process.platform === "win32" }, () => {
  for (const signal of ["SIGTERM", "SIGHUP"]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import plugin from "./mods/revive/opencode/tui.js";
      plugin.setup({});
      setTimeout(() => process.exit(1), 500);
      process.kill(process.pid, "${signal}");
    `], { env: { ...process.env, HC_TERMINAL_ID: "t1" } });
    assert.equal(result.signal, signal, result.stderr.toString());
  }
});

test("ended by a signal keeps the session", async (t) => {
  for (const signal of ["SIGTERM", "SIGHUP"]) {
    const oc = await load(t);
    oc.state.sessions.set(ID, { id: ID, directory: "/w" });
    oc.state.route = { type: "session", sessionID: ID };
    await oc.waitFor(() => oc.log().length === 1);
    process.once(signal, () => {});
    process.emit(signal, signal);
    await oc.close();
    assert.deepEqual(oc.log().map(([, p]) => p.hook_event_name), ["SessionStart"], signal);
  }
});

test("outside a Herdr terminal sends nothing", async (t) => {
  const oc = await load(t, { terminal: "" });
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.state.route = { type: "session", sessionID: ID };
  await new Promise((r) => setTimeout(r, 150));
  await oc.close();
  assert.deepEqual(oc.log(), []);
});
