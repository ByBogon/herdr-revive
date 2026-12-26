// An `hc` that hangs or fails (#134): `check`, `list` and the hooks of pi's and
// omp's extension ask again, a write is sent once and doesn't land on a newer
// session's record, and what couldn't be done is said.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, realpathSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import { revive } from "../mods/revive/lib/extension.js";
import { POSIX_HARNESS } from "./helpers/platform.js";

const ENGINE = resolve("mods/revive/revive.mjs");
const BEFORE = "0190f3a2-7c41-7b5e-9d2a-3e6f1c8b4a17";
const AFTER = "0190f3a2-0000-7b5e-9d2a-3e6f1c8b4a18";

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (done) => { for (let i = 0; !done(); i++) { if (i > 600) throw new Error("waited 30 seconds"); await pause(50); } };

/**
 * A stand-in `hc` for a terminal, t1, whose program is this process. It notes
 * every call, keeps the labels it is given, and does what `behave` says for the
 * nth call of a command: "hang" (never answers), "fail" (exit code 1), "gone"
 * (exit code 3, hc's "no such terminal") or a number of ms to answer after. One
 * that hangs or is slow doesn't end at SIGTERM, and notes that it got one.
 */
function world({ labels = {}, behave = {}, argv = ["omp"], terminals = 1 } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "revive-unanswered-")));
  const file = (name) => join(dir, name);
  const hc = file("hc");
  writeFileSync(file("labels.json"), JSON.stringify(labels));
  writeFileSync(file("behave.json"), JSON.stringify(behave));
  writeFileSync(file("calls.log"), "");
  writeFileSync(hc, `#!/usr/bin/env node
const fs = require("fs");
const [cmd, t, ...rest] = process.argv.slice(2);
const read = (name) => JSON.parse(fs.readFileSync(${JSON.stringify(dir)} + "/" + name, "utf8"));
const calls = ${JSON.stringify(file("calls.log"))};
fs.appendFileSync(calls, cmd + " " + process.pid + "\\n");
const nth = fs.readFileSync(calls, "utf8").split("\\n").filter((c) => c.startsWith(cmd + " ")).length;
const how = read("behave.json")[cmd]?.[nth - 1];
const answer = () => {
  if (cmd === "ls") console.log(JSON.stringify({ terminals: Array.from({ length: ${terminals} }, (_, i) => ({ address: "t" + (i + 1) })) }));
  if (cmd === "get") console.log(JSON.stringify({ address: t, state: "live", pid: ${process.pid}, cwd: ${JSON.stringify(dir)}, labels: read("labels.json"), foreground: { pid: ${process.pid}, argv: ${JSON.stringify(argv)} } }));
  if (cmd === "label") {
    const labels = read("labels.json");
    for (const a of rest) { const i = a.indexOf("="), v = a.slice(i + 1); if (v) labels[a.slice(0, i)] = v; else delete labels[a.slice(0, i)]; }
    fs.writeFileSync(${JSON.stringify(file("labels.json"))}, JSON.stringify(labels));
  }
};
if (how === "hang" || how > 0) process.on("SIGTERM", () => fs.appendFileSync(calls, "SIGTERM " + process.pid + "\\n"));
if (how === "hang") setTimeout(() => {}, 60_000);
else if (how === "fail") process.exit(1);
else if (how === "gone") process.exit(3);
else setTimeout(answer, how ?? 0);
`);
  chmodSync(hc, 0o755);
  const env = { ...process.env, HC_TERMINAL_ID: "t1", REVIVE_HC: hc };
  for (const k of ["HC_TERMINAL_SOCKET", "REVIVE_SHELL", "REVIVE_DEBUG", "REVIVE_RESUME", "REVIVE_AUTO"]) delete env[k];
  const pids = (cmd) => readFileSync(file("calls.log"), "utf8").split("\n").filter((c) => c.startsWith(`${cmd} `)).map((c) => Number(c.split(" ")[1]));
  return {
    dir, env,
    labels: () => JSON.parse(readFileSync(file("labels.json"), "utf8")),
    calls: (cmd) => pids(cmd).length,
    /** Resolves when no call of `cmd` runs any more, not even one whose hook was stopped. */
    over: (cmd) => until(() => !pids(cmd).some(alive)),
    behave: (next) => { writeFileSync(file("behave.json"), JSON.stringify(next)); writeFileSync(file("calls.log"), ""); },
    session: (id) => { const path = file(`${id}.jsonl`); writeFileSync(path, "{}\n"); return path; },
  };
}

/** A terminal whose omp session lost its shell to a restart. */
function restarted(behave, more = {}) {
  const w = world({ behave });
  writeFileSync(join(w.dir, "labels.json"), JSON.stringify({
    "revive.agent": "omp", "revive.session": BEFORE, "revive.shell": "1", "revive.cwd": w.dir, "revive.transcript": w.session(BEFORE), ...more,
  }));
  return w;
}

/** The engine, which has to end by itself: a shell waits for `check`, the dialog for `list`. */
const runEngine = (w, args) => {
  const r = spawnSync("node", [ENGINE, ...args], { encoding: "utf8", env: w.env, timeout: 30_000 });
  assert.equal(r.error, undefined);
  return r;
};

const check = (w) => {
  const r = runEngine(w, ["check", "--shell", String(process.pid)]);
  // A note is a printf for the shell to run; a resume is only read here.
  const said = /--resume/.test(r.stdout) ? "" : spawnSync("sh", ["-c", r.stdout], { encoding: "utf8" }).stdout;
  return { out: r.stdout, said, code: r.status };
};

/** One SessionStart hook, as another agent runs it, or with `--report` as the extension does. Resolves with its exit code. */
const hook = (w, id, { report = false } = {}) => new Promise((done) => {
  const args = report ? ["--report", String(Date.now() + 30_000)] : [];
  const child = spawn("node", [ENGINE, "hook", ...args, "--agent", "omp"], { env: w.env, stdio: ["pipe", "ignore", "ignore"] });
  child.once("close", done);
  child.stdin.end(JSON.stringify({ hook_event_name: "SessionStart", session_id: id, cwd: w.dir, transcript_path: w.session(id), argv: ["omp"] }));
});

/** omp's extension as omp runs it, in this process, with the real engine behind it. */
function omp(w) {
  const keys = ["HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "REVIVE_HC", "PATH"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const set = (env) => { for (const k of keys) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; };
  set(w.env);
  const engine = revive({ agent: "omp", args: ["--agent", "omp"] });
  const told = [];
  const start = (id) => {
    const file = w.session(id);
    return engine.send({
      cwd: w.dir,
      sessionManager: { getSessionId: () => id, getSessionFile: () => file },
      ui: { notify: (text, type) => told.push([type, text]) },
    }, { hook_event_name: "SessionStart", source: "new" });
  };
  return { start, told, leave: () => engine.ended(), done: () => set(saved) };
}

test("after a restart, an `hc get` that hangs is asked again and the session resumes", POSIX_HARNESS, () => {
  const w = restarted({ get: ["hang"] });
  assert.match(check(w).out, new RegExp(`omp --resume ${BEFORE}`));
  assert.equal(w.calls("label"), 1);
  assert.equal(w.calls("SIGTERM"), 0, "the call left over is killed: it may ignore SIGTERM, and check would wait for it");
});

test("after /new, an `hc get` that hangs is asked again and the new session is recorded", POSIX_HARNESS, async () => {
  const w = world();
  const { start, told, done } = omp(w);
  try {
    await start(BEFORE);
    assert.equal(w.labels()["revive.session"], BEFORE);
    w.behave({ get: ["hang"] });
    await start(AFTER);
    assert.equal(w.labels()["revive.session"], AFTER);
    assert.equal(w.calls("label"), 1);
    assert.deepEqual(told, []);
  } finally { done(); }
});

test("an older session's write that would complete last doesn't land on the newer session's", POSIX_HARNESS, async () => {
  // /new while the older session's label takes 12 seconds and ignores SIGTERM.
  // The extension gives its hook up after 10 and goes on; the hook's `hc` would
  // still write. On a busy machine node itself takes a while to start.
  const w = world({ behave: { label: [12_000] } });
  writeFileSync(join(w.dir, "node"), `#!/bin/sh\ncase "$1" in *revive.mjs) sleep 2 ;; esac\nexec '${process.execPath}' "$@"\n`);
  chmodSync(join(w.dir, "node"), 0o755);
  w.env.PATH = `${w.dir}:${process.env.PATH}`;
  const { start, told, done } = omp(w);
  try {
    await Promise.all([start(BEFORE), start(AFTER)]);
    await w.over("label");
    assert.equal(w.labels()["revive.session"], AFTER);
    assert.equal(w.calls("label"), 2, "one for each session: a write is never sent again");
    assert.deepEqual(told, []);
  } finally { done(); }
});

test("other agents' hooks ask once: they can overlap, and a late answer could end up over a newer session", POSIX_HARNESS, async () => {
  const w = world({ behave: { get: [4000] } });
  await hook(w, BEFORE);
  assert.equal(w.calls("get"), 1);
  assert.equal(w.labels()["revive.session"], BEFORE);
});

test("a terminal whose `hc get` hangs once stays in the list", POSIX_HARNESS, () => {
  const w = restarted({ get: ["hang"] });
  const { entries } = JSON.parse(runEngine(w, ["list"]).stdout);
  assert.deepEqual(entries.map((e) => e.rec.session), [BEFORE]);
});

test("a list that can't start an `hc` for every terminal still answers", POSIX_HARNESS, () => {
  // Out of file descriptors, node makes a child without pipes.
  const w = world({ terminals: 40 });
  const r = spawnSync("sh", ["-c", `ulimit -n 64; exec node "$0" list`, ENGINE], { encoding: "utf8", env: w.env, timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Array.isArray(JSON.parse(r.stdout).entries));
  assert.ok(w.calls("get") < 40, "the limit was reached");
});

test("a call that is only slow still counts when the one that asked again fails", POSIX_HARNESS, () => {
  assert.match(check(restarted({ get: [4000, "fail"] })).out, new RegExp(`omp --resume ${BEFORE}`));
});

test("a core that stopped meanwhile isn't asked again: hc would start a new one", POSIX_HARNESS, async (t) => {
  const w = world({ behave: { get: [4000] } });
  w.env.HC_TERMINAL_SOCKET = join(w.dir, "s");
  const core = createServer().listen(w.env.HC_TERMINAL_SOCKET);
  t.after(() => core.close());
  await once(core, "listening");
  const recorded = hook(w, BEFORE, { report: true });
  await until(() => w.calls("get") === 1);
  core.close();
  await recorded;
  assert.equal(w.calls("get"), 1);
});

test("herdr-core that never answers: check stops asking, says so, and the record stays", POSIX_HARNESS, () => {
  const w = restarted({ get: ["hang", "hang", "hang", "hang"] });
  const { said, code } = check(w);
  assert.match(said, /couldn't look up this terminal's session in herdr-core\./);
  assert.equal(code, 0, "a shell that starts is never failed");
  assert.equal(w.calls("get"), 3);
  assert.equal(w.labels()["revive.session"], BEFORE);
});

test("an `hc get` that fails at once is an answer: check says so without waiting", POSIX_HARNESS, () => {
  const w = world({ behave: { get: ["fail"] } });
  assert.match(check(w).said, /couldn't look up this terminal's session/);
  assert.equal(w.calls("get"), 1);
});

test("check stays silent where nothing would have resumed", POSIX_HARNESS, () => {
  // hc's "no such terminal", at once or from the call that asked again.
  assert.equal(check(world({ behave: { get: ["gone"] } })).out, "");
  assert.equal(check(world({ behave: { get: ["hang", "gone"] } })).out, "");
  const off = world({ behave: { get: ["fail"] } });
  off.env.REVIVE_AUTO = "0";
  assert.equal(check(off).out, "");
});

test("check leaves a core that stopped alone, and still asks one that is only busy", POSIX_HARNESS, () => {
  // The shell block asks check when its own `hc get` failed, which a core that stops makes it do.
  const gone = restarted({});
  gone.env.HC_TERMINAL_SOCKET = join(gone.dir, "s");
  assert.equal(check(gone).out, "");
  assert.equal(gone.calls("get"), 0, "hc would start a new core");
  const busy = restarted({});
  busy.env.HC_TERMINAL_SOCKET = join(busy.dir, "s");
  writeFileSync(busy.env.HC_TERMINAL_SOCKET, ""); // There, but it refuses.
  assert.match(check(busy).out, new RegExp(`omp --resume ${BEFORE}`));
  busy.behave({ get: ["fail"] });
  assert.match(check(busy).said, /couldn't look up this terminal's session/);
});

test("a write that fails doesn't keep check from saying why a session isn't resumed", POSIX_HARNESS, () => {
  assert.match(check(restarted({ label: ["fail"] })).said, /not resuming omp session 0190f3a2: herdr-core didn't confirm the resume/);
  const needs = restarted({ label: ["fail"] }, { "revive.needs": '["PI_CODING_AGENT_DIR"]' });
  delete needs.env.PI_CODING_AGENT_DIR;
  assert.match(check(needs).said, /not resuming omp session 0190f3a2: it was started with PI_CODING_AGENT_DIR/);
});

test("`hook --report` exits with 1 only when a session couldn't be recorded", POSIX_HARNESS, async () => {
  const report = { report: true };
  assert.equal(await hook(world(), AFTER, report), 0);
  assert.equal(await hook(world({ behave: { get: ["fail"] } }), AFTER, report), 1);
  assert.equal(await hook(world({ behave: { label: ["fail"] } }), AFTER, report), 1);
  assert.equal(await hook(world({ behave: { label: ["fail"] } }), AFTER), 0, "any other agent's hook never fails");
  // HC_TERMINAL_ID outlives its terminal in a program started from it, an editor with terminals of its own.
  assert.equal(await hook(world({ behave: { get: ["gone"] } }), AFTER, report), 0);
  const none = world();
  none.env.REVIVE_HC = join(none.dir, "no-hc");
  assert.equal(await hook(none, AFTER, report), 0);
});

test("the extension tells the person when their session couldn't be recorded, not when they left it", POSIX_HARNESS, async () => {
  const w = world({ behave: { label: ["fail"] } });
  const { start, told, leave, done } = omp(w);
  try {
    await start(BEFORE);
    assert.equal(told.length, 1);
    assert.equal(told[0][0], "warning");
    assert.match(told[0][1], /couldn't confirm that this session was recorded/);
    w.behave({ label: ["fail"] });
    await Promise.all([start(BEFORE), start(AFTER)]);
    assert.equal(w.labels()["revive.session"], AFTER);
    w.behave({ label: ["fail"] });
    await Promise.all([start(BEFORE), leave()]);
    assert.equal(told.length, 1);
  } finally { done(); }
});
