# Fork Stopped Sessions Implementation Plan

[Reviewed design](../specs/2026-12-21-fork-stopped-sessions-design.md)

**Goal** — Branch a verified stopped conversation into a pane or tab while
keeping Resume primary and preserving the original history. Both sessions
share files. Running forks and worktree creation retain their current rules.

**Environment** — Node.js 22+, ESM, node:test, Herdr mod UI, ESLint.
Work through the checks in order. Use isolated temporary stores. Do not
change agent commands, manual flag policy, automatic resume, persisted
records, snapshots or network behavior.

## 1. Verify stopped records in the focused inventory

Files: `test/hook.test.js`, `mods/revive/revive.mjs`, `mods/revive/lib/sessions.js`.

- [ ] Extend `listSetup` with an optional foreground argument defaulting to
  the existing live Claude object. Serialize it into fake hc's get response
  with `${JSON.stringify(foreground)}`. Keep the existing `transcript()`
  helper for running tests. For stopped tests use a real, owned temporary
  folder, since `/w` may be refused. Import `claudeProject` from
  `../mods/revive/lib/sessions.js`. Start with this integration test.

```js
test("stopped focused session requires matching Claude metadata", POSIX_HARNESS, (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "revive-fork-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const state of ["lost", "interrupted", "failed"]) {
    const extra = state === "lost" ? { "revive.shell": "9999" }
      : state === "failed" ? { "revive.failed": "1" } : {};
    const { list, config } = listSetup(
      { ...remembered, "revive.cwd": cwd, ...extra },
      { pid: 4244, argv: ["sh"], cwd },
    );
    const dir = join(config, "projects", claudeProject(cwd));
    mkdirSync(dir, { recursive: true });
    const path = join(dir, ID + ".jsonl");
    const before = list();
    assert.equal(before[0].state, state);
    assert.equal(before[0].forkable, false);
    writeFileSync(path, JSON.stringify({ sessionId: ID, cwd: "/other" }) + "\n");
    assert.equal(list()[0].forkable, false);
    writeFileSync(path, JSON.stringify({ sessionId: ID, cwd }) + "\n");
    const after = list();
    assert.equal(after[0].forkable, true);
    assert.equal(Object.hasOwn(after[1], "forkable"), false);
  }
});
```

- [ ] Add a stopped Codex case with `revive.agent` set to `codex`, the same
  UUID and an isolated `list({ CODEX_HOME: root })`. Under
  `sessions/2026/12/21/rollout-test-<ID>.jsonl`, write one object per line.
  Start with `{ type: "session_meta", payload: { id: ID, cwd } }` and append
  `{ type: "event_msg", payload: { type: "user_message", message: "try this" } }`.
  Expect false for no file, metadata alone, wrong ID or wrong folder, true
  for a matching file with a message, then false after deletion.
- [ ] Exercise pi, omp and Droid with isolated default stores and valid
  metadata, then remove their files. Test a missing pi/omp transcript label
  without a matching file. Expect null for Grok and opaque legacy IDs,
  absent for Copilot, no focus or no record. Check missing/refused cwd,
  `needs` and a label-supplied config directory cannot enable a fork.
  Keep the existing running true/false/null and untrusted-label tests.
- [ ] Run `node --test --test-name-pattern="stopped" test/hook.test.js`.
  Confirm failure on absent stopped evidence before changing the engine.
- [ ] In `lib/sessions.js`, export a small helper next to `codexConversation`
  to reuse the private `sameFolder` comparison. Do not change the existing
  reader's defaults or return conversation content to the dialog.

```js
export function stoppedCodexAvailable({ session, cwd }) {
  const head = codexConversation(session);
  return Boolean(head?.cwd && isAbsolute(head.cwd) && sameFolder(head.cwd, cwd));
}
```

- [ ] In `revive.mjs`, import that helper and `canFork` from their respective
  modules. Add a stopped-only check beside `snapshotStore`. Reuse the
  record already vetted by `loadRecord`. Skip store reads for blockers.
  Preserve null from unsupported stores. Do not substitute `hasTranscript`,
  which can succeed without a file, or change its resume semantics.

```js
function stoppedForkable(rec) {
  if (unresumable(rec) || !snapshotFolder(rec.cwd)) return false;
  if (!snapshotId(rec.session, rec.agent)) return null;
  try {
    return rec.agent === "codex" ? stoppedCodexAvailable(rec) : snapshotStore(rec);
  } catch {
    return null;
  }
}
```

- [ ] In `list`, immediately after building `entries`, add the following.
  Keep the running check in `describe` and narrow its comment to running
  sessions. This avoids new reads in other callers of `describe`.

```js
  const focused = focus && entries.find(e => e.address === focus);
  if (focused?.rec && !focused.unrecorded && !focused.native &&
      ["lost", "interrupted", "failed"].includes(focused.state) && canFork(focused.rec.agent)) {
    focused.forkable = stoppedForkable(focused.rec);
  }
```

- [ ] Run `node --test test/hook.test.js`. Confirm only the focused record
  is checked and no conversation body is included in list output.

## 2. Share card and shortcut eligibility

Files: `test/dialog.test.js` and `mods/revive/main.js`.

- [ ] Add the following test near the existing worktree and native tests.
  Mount a fresh dialog per action. The existing fixture carries a preview
  ID, which deliberately exercises a stale worktree preview.

```js
test("stopped forks check again before opening exactly one destination", async () => {
  for (const state of ["lost", "interrupted", "failed"]) {
    const source = { ...entry, state, pid: 42, forkable: true };
    for (const [key, place] of [["f", "right"], ["d", "down"], ["t", "tab"]]) {
      for (const viaKey of [false, true]) {
        const ui = mount(Revive, [source]);
        assert.ok(ui.get("resume-here").pointer);
        assert.ok(ui.get("fork-" + place).pointer);
        assert.equal(find(ui.render(), "fork-worktree"), undefined);
        ui.key("w");
        assert.ok(!ui.view.worktreeView);
        if (viaKey) ui.key(key);
        else ui.click("fork-" + place);
        ui.key("f");
        ui.key("enter");
        assert.deepEqual(ui.host.actions, []);
        await ui.settle({ entries: [source] });
        assert.deepEqual(ui.host.calls, [["list", "--focus", "t1"]]);
        assert.deepEqual(ui.host.actions, [["terminal.open", {
          argv: ["codex", "fork", rec.session], folder: rec.cwd, place,
        }]]);
      }
    }
  }
});
```

- [ ] Cover each case below before editing the dialog. For disabled forks
  assert all three pointers are false, click each and send all three keys.
  Check both `host.calls` and `host.actions` stay empty before trying Resume.

| Input | Required assertions |
| --- | --- |
| false, null, omitted field, or truthy non-boolean | Disabled with the design's verification note. Enter still sends only `["resume", "t1"]` after settling, then focuses the pane. |
| `cwd: null`, `cwdRefused: "/repo"` or `needs: ["API_KEY"]` | Disabled even with true evidence. Use a path for cwdRefused. With false evidence show the specific blocker once. Keep Copy command for needs. |
| Stopped Copilot | No fork row or unsupported-agent note. Enter still resumes. |
| Saved review without preview ID | Existing review button and W still open the saved result. Keep the running-session requirement note. |
| Running with null or omitted evidence | Ordinary fork opens directly. Keep existing native, busy, remote and worktree tests. |
| Recheck returns no entry, changed address/PID/state/agent/session/cwd/effective flags, new blocker, native/unrecorded entry or lost evidence | No open, dialog remains visible, refresh guidance, busy cleared. Test a rejected request and a successful retry too. |

- [ ] Run `node --test --test-name-pattern="stopped" test/dialog.test.js`.
  Expect missing controls or skipped actions on the current implementation.
- [ ] Add a shared predicate beside `NEEDS_YOU`. Keep the existing busy
  check separate so fresh evidence can be evaluated while checking.

```js
const canForkFromCard = (entry) => {
  const rec = entry?.rec;
  if (!rec || !canFork(rec.agent) || unforkable(rec)) return false;
  if (entry.state === "running") return entry.forkable !== false;
  return NEEDS_YOU.has(entry.state) && !entry.unrecorded && !entry.native &&
    Boolean(rec.cwd) && entry.forkable === true;
};
```

- [ ] In `focusedCard`, show the fork row for `forks && (running || NEEDS_YOU.has(state))`.
  Pass `!canForkFromCard(entry)` as the blocked argument. Keep running notes
  unchanged. Use the [design's copy and precedence](../specs/2026-12-21-fork-stopped-sessions-design.md#card-and-keys)
  for stopped cards, reusing `stuck` to avoid duplicate explanations.
  Place the row after Resume and before Remember. In `forkActions`, require
  running for both solid Fork right styling and the entire worktree
  condition, including preview IDs. Preserve the separate review button.
- [ ] In `key`, keep page guards and the existing W path. After the record
  guard, dispatch F/D/T to `fork` for any state. Preserve Enter's own
  `NEEDS_YOU` and `unresumable` checks.
- [ ] In `fork`, return early for busy, ineligible or missing argv.
  Keep direct open for ordinary running sessions only. Reuse the native
  asynchronous `checking`, `snapshotEngine("list", "--focus", entry.address)`
  and finally cleanup. Keep the existing native validation in its own branch.
  For stopped sources find the fresh entry by address and require all of:
  `canForkFromCard(fresh)`, equal state, PID, agent, session and cwd, and
  identical argv from `command(fresh.rec, "fork")` (compare the arrays of
  strings element by element or via JSON). Reject mismatches before calling
  `open()`. On failure show “Session changed or unavailable. Refresh and try again.”
  Do not fall back to Resume or launch from an unchecked folder.
- [ ] Run `node --test test/dialog.test.js` and verify all cases pass.

## 3. Document, measure and verify

- [ ] In `README.md` update the conversation fork bullet to say “Try another
  approach from a running session or a verified stopped session. Both
  conversations share the same files.” Retain its link. Clarify below the
  agent table that stopped forks require local verification and currently
  exclude Grok. Link to the session guide.
- [ ] In `docs/sessions.md`, replace only the introductory paragraphs under
  “Fork a conversation” with the text below. Keep the worktree subsection
  and explicitly require a running session in its opening sentence.

> Focus the original terminal and open Revive. Use Enter to continue a
> stopped conversation, or fork with F (right), D (below) or T (new tab).
> A fork has its own conversation history. Edits affect the same files.
>
> After a restart, interruption or failed resume, Fork requires a safe
> recorded folder, no extra launch requirements and a local session Revive
> can verify. This works with supported records from Claude Code, Codex,
> Factory Droid, pi and omp. Codex needs a recorded user message. Grok
> forks require a running session. Older IDs, moved folders or custom stores
> may prevent verification. Check the folder and local session, then press
> R to refresh. Resume keeps its own checks. See `[agent support](agents.md)`.

- [ ] In `docs/setup.md` describe F/D/T as “Fork the focused running or
  verified stopped session right / below / into a new tab”. Preserve W's
  saved-review wording.
- [ ] Compare baseline and updated focused list times on the same synthetic
  Codex history, including a missing ID and a late match. Measure repeated
  calls with and without focus. Record history size and timings. If traversal
  approaches the four-second refresh interval, resolve that cost before
  release. Never cache a positive result across the launch recheck.
- [ ] Run `npm test`, `npm run lint` and `git diff --check`. Verify the
  documentation links and check the stopped card at a narrow dialog width.
- [ ] In a disposable local project, stop a recorded conversation with a
  message. Fork, send a distinct follow-up, then resume the source. Confirm
  the follow-up belongs only to the fork, both use the same folder and no
  worktree was created. Repeat with a missing record and confirm no launch.
  Record any agents or platforms that could not be exercised.
- [ ] For release feedback, demo the restart-to-fork workflow. Ask users to
  find both actions and explain what happens to files before using them.
  Track confusion and repeated use through voluntary feedback. Evaluate
  acquisition separately if install or referral data is already available.
