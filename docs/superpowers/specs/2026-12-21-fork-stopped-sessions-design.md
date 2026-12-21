# Fork Stopped Sessions Design

**Date:** 2026-12-21
**Status:** Approved design (pending plan review)

## Intent

Revive can fork a conversation while its agent is still running. Once the agent
has stopped, the session card switches to Resume only, even when the agent's
conversation is still on disk and the agent already supports fork. A stopped
session is often exactly where someone wants a fresh branch of the conversation:
the session was interrupted, the app restarted, or a resume failed.

This change lets the focused card and the existing `F` / `D` / `T` shortcuts
fork a **stopped recorded session** (`lost`, `interrupted`, or `failed`), for
agents that can fork, using the same fork commands and terminal-opening flow as
running sessions.

## Goals

- Offer `Fork right`, `Below`, and `New tab` on the focused card for stopped
  recorded sessions when the agent supports fork and its conversation is
  available on disk.
- Let `F`, `D`, and `T` work for those stopped sessions without changing the
  running-session behavior.
- Keep the existing checks: agent capability, local transcript availability,
  safe folder, and launch requirements (`needs`).
- Keep worktree forks running-only. Existing saved worktree reviews stay
  accessible.
- Preserve `Enter` resume on stopped sessions.

## Non-goals

- No fork into worktree for stopped sessions.
- No new engine command, label, storage field, snapshot schema, network access,
  daemon, or automatic action.
- No changes to which agents can fork, how fork commands are built, or which
  flags a manual fork carries.
- No new "can't fork" explanation for stopped sessions of agents that do not
  support fork.

## Approaches Considered

1. **Dialog-only eligibility.** The dialog would guess transcript availability
   from the record. Rejected: transcript lookup belongs in the engine, which
   already resolves each agent's session store (and Claude Code's config folder)
   for running sessions. Duplicating it in the UI would be incomplete and harder
   to trust.
2. **Extend the engine's focused-session inventory and reuse the dialog's fork
   flow.** Chosen. `list` already reports `forkable` for the focused running
   terminal; it can report it for any focused recorded session. The dialog then
   enables its existing fork buttons and keys under explicit stopped-state rules.
3. **Add an engine `fork` command.** Rejected as overengineering. Forking opens
   a terminal running the agent's fork command; the dialog already does that
   through `terminal.open` and the command builder in shared core code. A new
   command would duplicate that path and add a client/server round trip without
   changing behavior.

## Behavior

### Engine inventory

For the focused terminal's recorded entry (`entry.rec` exists and
`entry.address === focus`):

- **Running:** unchanged: `entry.forkable = forkable(rec, foregroundPid)` with
  the existing `true` / `false` / `null` semantics.
- **Stopped (`lost`, `interrupted`, `failed`):** set
  `entry.forkable = hasTranscript(entry.rec)`, a boolean. This answers only
  whether the conversation data is available on disk; the UI applies agent
  capability and folder/launch checks. A missing transcript is `false`.
- Unfocused terminals and terminals without a record remain unchanged
  (`forkable` absent).

Only the focused terminal is checked, matching the existing contract.

### Dialog eligibility

Add a single helper beside `unforkable`:

`canForkFromCard(entry)` returns true only when:

- `entry.rec` exists and `canFork(rec.agent)` is true;
- `unforkable(rec)` is null (no `needs` and no `cwdRefused`);
- for a running entry: `entry.forkable !== false` (preserve unknown `null` as
  allowed);
- for a stopped entry: `entry.state` is one of `lost`, `interrupted`, or
  `failed`, and `entry.forkable === true`.

The fork action uses this guard before building a command or opening a terminal.
Stopped entries are never Core Codex `native` entries, so they open directly;
the existing running native revalidation path is unchanged.

### Focused card

- Show fork buttons when the agent supports fork and the state is running, lost,
  interrupted, or failed.
- Running notes and disabled states remain exactly as they are now.
- Stopped forkable sessions show active `Fork right` / `Below` / `New tab`
  buttons.
- Stopped sessions where the conversation data is unavailable show disabled
  fork buttons and this note: `Its conversation isn't available on disk, so
  there is nothing to fork.`
- Stopped sessions blocked by `needs` or an unsafe/missing folder show disabled
  fork buttons and their existing explanation. Without conversation data and
  with a blocker, the blocker explanation is shown.
- Stopped sessions for agents without fork hide the fork row and do not say the
  agent cannot fork.
- The worktree button is shown in the fork row only for running sessions (and
  only for agents with worktree fork or an existing worktree preview). The
  separate `Review worktree fork` control for a saved review is unchanged.
- Resume remains available on stopped sessions with the existing `Enter` and
  `Resume` behavior.

### Keyboard

`F`, `D`, and `T` call the shared fork action for the focused recorded session
regardless of state; the action's guard decides whether anything happens.
`Enter` continues to resume resumable stopped sessions. Other pages and
shortcut guards remain unchanged.

## Copy

New note for a stopped session without local conversation data:

> Its conversation isn't available on disk, so there is nothing to fork.

## Security and Compatibility

- Reuses the existing agent fork command and manual-fork flag policy.
- Reuses existing folder and `needs` checks before enabling a fork.
- Transcript availability is resolved by the engine using the same local store
  logic as resume.
- Forks share the original session folder and files, exactly as running forks
  already do.
- No persisted data or schema changes; old dialog/engine combinations retain
  their existing behavior.

## Files Touched

- `mods/revive/revive.mjs` — focused stopped `forkable` inventory.
- `mods/revive/main.js` — eligibility helper, card states/notes, fork row,
  keyboard guard.
- `test/hook.test.js` — stopped focused terminal transcript checks.
- `test/dialog.test.js` — stopped fork card, keys, disabled states, non-fork
  agents, resume preservation.
- `README.md`, `docs/sessions.md`, `docs/setup.md` — document stopped-session
  forks while keeping worktree forks running-only.
