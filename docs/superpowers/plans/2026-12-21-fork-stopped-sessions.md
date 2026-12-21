# Fork Stopped Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the Revive dialog fork stopped recorded sessions (`lost`, `interrupted`, `failed`) for fork-capable agents whose conversation is available on disk.

**Architecture:** The engine's focused-session inventory reports transcript availability as `forkable` for stopped as well as running sessions. The dialog reuses its existing fork buttons, shortcuts, command builder, and `terminal.open` flow behind a single eligibility guard, keeping worktree forks running-only.

**Tech Stack:** Node.js 22 ESM, node:test, Herdr mod UI (`mods/revive/main.js`), ESLint.

**Spec:** `docs/superpowers/specs/2026-12-21-fork-stopped-sessions-design.md`

## Global Constraints

- No new engine command, label, storage field, snapshot schema, network access, daemon, or automatic action.
- Fork-capable agents and their fork commands stay unchanged.
- Manual forks keep the existing flag policy; automatic resume rules are unchanged.
- Worktree forks remain running-only; saved worktree reviews stay accessible.
- Stopped fork eligibility requires `forkable === true`; unknown/false/missing is disabled.
- New UI copy is exactly: `Its conversation isn't available on disk, so there is nothing to fork.`
- Tests: `node --test test/*.test.js`. Lint: `npm run lint`.

## Review Focus

1. Each stopped state (`lost`, `interrupted`, `failed`) shows active fork controls and opens the right/down/tab destination, without a worktree button.
2. A stopped session with missing, false, or unknown transcript availability disables clicks and `F`/`D`/`T` and explains why.
3. A stopped session blocked by `needs` or `cwdRefused` stays disabled even when a transcript exists and never opens a terminal.
4. A stopped session for a non-fork agent hides the fork row without a "can't fork" note, while `Enter` still resumes resumable sessions.
5. Running worktree forks are unchanged; a stopped card hides the worktree fork button even with a preview, while a saved review remains accessible.

---

### Task 1: Engine reports transcript availability for stopped focused sessions

**Files:**
- Modify: `mods/revive/revive.mjs` (around line 891, `describe`)
- Test: `test/hook.test.js` (around lines 411-461, `listSetup` and forkability tests)

**Interfaces:**
- Consumes: existing `hasTranscript(rec)` and `forkable(rec, fgPid)` in `mods/revive/revive.mjs`.
- Produces: focused `list --focus <address>` entries now include `forkable: boolean` for stopped recorded sessions; running focused entries keep `true`/`false`/`null`; unfocused entries omit it.

- [ ] **Step 1: Write the failing test**

In `test/hook.test.js`, extend `listSetup` to accept an optional foreground object:

```js
function listSetup(labels, foreground = { pid: 4243, argv: ["claude"], cwd: "/w" }) {
```

Replace the hard-coded foreground in the fake `hc` `get` response with:

```js
  foreground: ${JSON.stringify(foreground)} }));
```

Add this test after the existing "the focused session can be forked only once it has a transcript" test:

```js
test("a stopped focused session is forkable when its transcript exists", POSIX_HARNESS, () => {
  for (const state of ["lost", "interrupted", "failed"]) {
    const extra = state === "lost" ? { "revive.shell": "9999" }
      : state === "failed" ? { "revive.failed": "1" } : {};
    const { list, transcript } = listSetup(
      { ...remembered, "revive.cwd": "/w", ...extra },
      { pid: 4244, argv: ["sh"], cwd: "/w" },
    );
    assert.equal(list()[0].state, state);
    assert.equal(list()[0].forkable, false);
    transcript();
    assert.equal(list()[0].forkable, true);
    assert.equal(list()[1].forkable, undefined);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern="stopped focused session" test/hook.test.js`

Expected: FAIL because the stopped entry has `forkable === undefined` instead of `false`, then `true` after the transcript exists.

- [ ] **Step 3: Implement stopped focusing forkability in `mods/revive/revive.mjs`**

Replace the focused-session block in `describe` (around line 891) with:

```js
  // Only the focused terminal's card offers Fork, so only it is checked.
  // A stopped session is forkable only when its transcript is on disk; a
  // running one also checks the live Claude Code config folder.
  if (entry.rec && t.address === focus) {
    entry.forkable = entry.state === "running"
      ? forkable(entry.rec, t.foreground?.pid)
      : hasTranscript(entry.rec);
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/hook.test.js`

Expected: PASS, including the existing running-session `forkable` tests (`false`, `true`, `null`, unfocused undefined, and untrusted config label).

- [ ] **Step 5: Commit**

```bash
git add test/hook.test.js mods/revive/revive.mjs
git commit -m "report forkability for stopped focused sessions"
```

---

### Task 2: Dialog offers guarded forks for stopped sessions

**Files:**
- Modify: `mods/revive/main.js` (constants around lines 103-105, `fork` at 379-406, `key` at 1180-1222, `focusedCard` at 1323-1389, `forkActions` at 1391-1405)
- Test: `test/dialog.test.js` (add near fork/worktree tests, around line 276)

**Interfaces:**
- Consumes: `forkable` from Task 1; existing `canFork`, `unforkable`, `command`, `unresumable`, `NEEDS_YOU`, `forkActions`-triggered `terminal.open`.
- Produces: module-level `canForkFromCard(entry)` used by `fork()` and key handling; `forkActions(t, entry, blocked, worktree = true)` where `worktree = false` hides the worktree button for stopped cards.

- [ ] **Step 1: Write the failing tests**

Add these tests to `test/dialog.test.js` after the worktree test:

```js
test("stopped forkable sessions offer F/D/T forks but not a worktree fork", () => {
  for (const state of ["lost", "interrupted", "failed"]) {
    const { get, click, render, host } = mount(Revive, [{ ...entry, state, forkable: true }]);
    for (const id of ["fork-right", "fork-down", "fork-tab"]) assert.ok(get(id).pointer);
    assert.equal(find(render(), "fork-worktree"), undefined);
    click("fork-right");
    assert.deepEqual(host.actions.at(-1), ["terminal.open", {
      argv: ["codex", "fork", rec.session], folder: rec.cwd, place: "right",
    }]);
  }
});

test("stopped session shortcuts fork right, below and to a new tab", () => {
  for (const [k, place] of [["f", "right"], ["d", "down"], ["t", "tab"]]) {
    const { key, host } = mount(Revive, [{ ...entry, state: "lost", forkable: true }]);
    key(k);
    assert.deepEqual(host.actions.at(-1), ["terminal.open", {
      argv: ["codex", "fork", rec.session], folder: rec.cwd, place,
    }]);
  }
});

test("stopped sessions without local conversation data disable forks and explain", () => {
  for (const forkable of [false, undefined, null]) {
    const ui = mount(Revive, [{ ...entry, state: "interrupted", forkable }]);
    assert.equal(ui.get("fork-right").pointer, false);
    assert.match(labels(ui.render()), /conversation isn't available on disk/);
    ui.click("fork-right");
    ui.key("f");
    ui.key("d");
    ui.key("t");
    assert.deepEqual(ui.host.actions, []);
    assert.deepEqual(ui.host.calls, []);
  }
});

test("stopped sessions blocked by folder or needs stay unforkable", () => {
  for (const [patch, pattern] of [
    [{ cwdRefused: true }, /writable by others/],
    [{ needs: ["API_KEY"] }, /ran with API_KEY/],
  ]) {
    const ui = mount(Revive, [{ ...entry, state: "lost", forkable: true, rec: { ...rec, ...patch } }]);
    assert.equal(ui.get("fork-right").pointer, false);
    assert.match(labels(ui.render()), pattern);
    ui.click("fork-tab");
    ui.key("t");
    assert.deepEqual(ui.host.actions, []);
    assert.deepEqual(ui.host.calls, []);
  }
});

test("stopped non-fork agents hide forks while stopped sessions still resume", async () => {
  const copilot = { ...entry, state: "lost", forkable: true, rec: { ...rec, agent: "copilot" } };
  const ui = mount(Revive, [copilot]);
  assert.equal(find(ui.render(), "fork-right"), undefined);
  assert.doesNotMatch(labels(ui.render()), /can't fork a session/);
  assert.ok(ui.get("resume-here").pointer);
  ui.key("f");
  ui.key("t");
  assert.deepEqual(ui.host.actions, []);

  const codex = mount(Revive, [{ ...entry, state: "interrupted", forkable: true }]);
  codex.key("enter");
  assert.deepEqual(codex.host.calls, [["resume", "t1"]]);
  await codex.settle({});
  assert.deepEqual(codex.host.actions, [["pane.focus", { terminal: "t1" }]]);
  assert.equal(codex.host.closed, true);
});

test("running sessions with unknown fork availability still fork", () => {
  const { key, host } = mount(Revive, [{ ...entry, state: "running", forkable: null }]);
  key("f");
  assert.deepEqual(host.actions, [["terminal.open", {
    argv: ["codex", "fork", rec.session], folder: rec.cwd, place: "right",
  }]]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test --test-name-pattern="stopped|unknown fork availability" test/dialog.test.js`

Expected: FAIL because stopped cards currently render no fork controls, and shortcuts only fork running sessions.

- [ ] **Step 3: Implement eligibility, card display, and key handling in `mods/revive/main.js`**

Add the constants after `NO_MESSAGE_UNRECORDED`:

```js
const NO_STOPPED_MESSAGE = "Its conversation isn't available on disk, so there is nothing to fork.";
```

Add this helper after the `NEEDS_YOU` definition:

```js
/** Whether the focused card's fork controls may run: agent, folder/flags, state, and local data. */
const canForkFromCard = (entry) => {
  const rec = entry?.rec;
  if (!rec || !canFork(rec.agent) || unforkable(rec)) return false;
  return entry.state === "running" ? entry.forkable !== false
    : NEEDS_YOU.has(entry.state) && entry.forkable === true;
};
```

In `fork(entry, place, cx)`, replace the guard with:

```js
    if (this.busy || !canForkFromCard(entry)) return;
```

In `focusedCard`, replace the `blocked` and `empty` calculations with:

```js
    const showForks = forks && (running || NEEDS_YOU.has(state));
    const blocked = showForks ? unforkable(rec) : null;
    const noForkData = showForks && !blocked && (running ? entry.forkable === false : entry.forkable !== true);
    const empty = showForks && (Boolean(blocked) || noForkData);
```

In the `notes` array, replace the existing fork note line with the two lines:

```js
      running && forks && empty ? blocked ?? (remembers ? NO_MESSAGE_UNRECORDED : NO_MESSAGE) : null,
      showForks && !running && noForkData ? NO_STOPPED_MESSAGE : null,
```

Replace the fork-actions render line with:

```js
      .when(showForks, el => el.child(this.forkActions(t, entry, empty, running)))
```

Change `forkActions`'s signature and worktree condition:

```js
  forkActions(t, entry, blocked, worktree = true) {
```

```js
    const showWorktree = worktree && (AGENTS[entry.rec.agent]?.worktreeFork || entry.worktree?.id);
```

In `key`, replace the running-only fork block with:

```js
    if (k === "f") this.fork(entry, "right", cx);
    else if (k === "d") this.fork(entry, "down", cx);
    else if (k === "t") this.fork(entry, "tab", cx);
    else if (k === "enter" && NEEDS_YOU.has(entry.state) && !unresumable(entry.rec)) this.resume(entry, cx);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/dialog.test.js`

Expected: PASS, including existing running fork/native revalidation and saved worktree review tests.

- [ ] **Step 5: Commit**

```bash
git add test/dialog.test.js mods/revive/main.js
git commit -m "fork stopped sessions from the Revive dialog"
```

---

### Task 3: Document stopped-session forks and verify the branch

**Files:**
- Modify: `README.md` (feature bullet, line 22)
- Modify: `docs/sessions.md` (`Fork a conversation`, lines 108-113)
- Modify: `docs/setup.md` (shortcut table, lines 58-66)

**Interfaces:**
- Consumes: completed behavior from Tasks 1-2.
- Produces: user-facing docs matching the new behavior, with worktree forks still documented as running-only.

- [ ] **Step 1: Update README feature bullet**

Change line 22 to:

```markdown
- **[Conversation forks](docs/sessions.md#fork-a-conversation)** — Try a second approach in a new pane or tab from a running or stopped session. Both conversations share the same files.
```

- [ ] **Step 2: Update `docs/sessions.md` fork section**

Replace the `## Fork a conversation` body with:

```markdown
Focus the agent and open Revive. Press `F` to fork to the right,
`D` to fork below or `T` to fork into a new tab. A running or stopped
session (`lost`, `interrupted`, or `failed`) can be forked when the agent
supports it and its conversation is available on disk. Each conversation has
its own history, but both agents edit files in the same folder. If the
conversation isn't available on disk, Fork is disabled and the card explains
why. Stopped sessions also need a safe recorded folder and no extra launch
requirements, just like Resume. Check [which agents can fork](agents.md) before
you start.
```

Keep `Fork into Worktree` unchanged; it remains running-session only.

- [ ] **Step 3: Update `docs/setup.md` shortcut table**

Change line 60 to:

```markdown
| `F` / `D` / `T` | Fork the focused agent right / below / to a new tab (running or stopped) |
```

- [ ] **Step 4: Run full verification**

Run: `npm test`

Expected: all tests pass.

Run: `npm run lint`

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add README.md docs/sessions.md docs/setup.md
git commit -m "document forking stopped sessions"
```
