# Fork Stopped Sessions Design

**Date** 2026-12-21
**Status** Reviewed for implementation

## User outcome

After a restart, interruption or failed resume, someone may want to try a
different approach without adding messages to the original conversation.
Today they must first get that conversation running to use Revive's fork
controls. Let them branch directly from the focused terminal's recorded
session. Keep Resume as the primary action for people continuing their work.

This is a retention hypothesis. A short demo can also show prospective users
why recovery and branching belong together. Validate it by asking users to
branch after a restart, then resume the original. Check whether they can do
both without guidance and whether they understand that both histories share
the same files. Ask whether this replaces a workaround they use regularly.
These observations alone cannot establish growth in installs.

## Scope and trade-offs

- Only the local focused card gets new actions. Include recorded `lost`,
  `interrupted` and `failed` sessions. A failed resume alone says nothing
  about whether a fork can succeed.
- Preserve running forks, native Codex revalidation, manual flag filtering,
  Remember, Resume, automatic recovery and saved worktree reviews. Creating a
  worktree still requires a running session.
- Reuse `list --focus`, the shared command builder and `terminal.open`.
  Keep store checks in the engine. No new command, persisted state, new
  label, snapshot format, network request, telemetry or automatic launch.
- Prefer a conservative check over guessing from a label. The existing
  `hasTranscript` returns true by default for Codex, Droid and Grok and can
  accept pi/omp without a transcript path. It cannot prove availability.
  Reuse local store readers without creating or restoring a snapshot.

## Inventory contract

Only the focused entry in the ordinary list is eligible for the new check.
Leave running `forkable` semantics unchanged, including permissive unknown.
Leave the field absent on unfocused entries, entries without a record and
stopped agents without a fork command. Skip stopped checks in snapshot,
recovery and worktree source discovery.

For eligible stopped states, require a recorded session, a supported fork
command, a vetted absolute working folder, no `cwdRefused` or `needs`, and
a structured session ID before looking in any store. Never trust store or
environment overrides from labels. Return only the existing `forkable` field.

| Stopped result | Meaning |
| --- | --- |
| `true` | Local evidence satisfies the agent check below and launch prerequisites pass. |
| `false` | A prerequisite failed or the local check found no usable match. |
| `null` | The format or store cannot be verified, or the check raised an error. |
| absent | No result, including an older engine. Never enables a stopped fork. |

| Agent | Evidence for a stopped fork |
| --- | --- |
| Codex | Use `codexConversation` with its message requirement. Match the recorded folder against the absolute metadata folder using the existing platform comparison. |
| Claude Code, pi, omp, Factory Droid | Require `snapshotStore` to return exactly true for the vetted record. This checks local session metadata to the extent supported by each format. |
| Grok CLI | No verifier in the current store reader. Keep stopped forks disabled. Running forks remain available. |
| Agents without a fork command | Hide the row and skip lookup. |

These checks can exclude moved folders, custom stores, older opaque IDs and
conversations outside the reader's limits. A positive result does not
guarantee CLI success. Never report an unverified conversation as deleted.
The dialog refreshes every four seconds. Bound lookups to one eligible
focused entry per list and measure Codex history traversal before release.

## Card and keys

Keep the existing Resume and Copy command row first on stopped cards.
`Enter` continues to follow `unresumable` independently of fork availability.
Show secondary outline actions **Fork right** (`F`), **Below** (`D`) and
**New tab** (`T`) for fork-capable stopped sessions. Keep the running layout
and styles. Use one eligibility predicate for buttons and keyboard actions.

- When enabled, show “Fork starts a separate conversation in the same folder. File changes are shared.”
- If folder or launch requirements block the action, use the existing
  explanation once. If no folder was recorded and no other explanation
  applies, show “Fork needs a recorded working folder.”
- Otherwise, for any result except true, show “Revive couldn't verify this conversation locally. Fork is unavailable.”
- Hide the row and fork-specific notes for stopped agents without fork.
  Keep the existing worktree explanation and saved review control. A stale
  preview ID must never allow creation by button or `W`.
- Preserve busy, remote, dashboard and other page guards. Disabled controls
  and shortcuts perform no engine calls or terminal actions.

## Launch and compatibility

A stopped card can become stale between refreshes. On click or shortcut,
use the existing checking state and request a fresh `list --focus <address>`.
Require the same terminal address, PID, stopped state, agent, session, folder
and effective fork command, plus fresh eligibility. On change, missing data
or failure keep the dialog open, clear busy state and offer a refresh.
On success open exactly one terminal in the checked folder and requested
place. Never send Resume, change the original record or create a worktree.
This reduces the stale-data window without guaranteeing an atomic launch.

An older dialog ignores the extra stopped field. With an older engine the
new dialog keeps stopped forks disabled. Running behavior remains compatible.

See the [implementation plan](../plans/2026-12-21-fork-stopped-sessions.md)
for fixtures, regression tests and release checks.
