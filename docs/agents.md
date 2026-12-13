# Agent compatibility

[README](../README.md) · [Setup](setup.md) · [Sessions](sessions.md) · [Windows](#windows) · [WSL](setup.md#wsl)

Use the table to check which agents can fork a conversation from the Revive
dialog. For version-specific behavior, see [Limits](#limits).

| Agent | Status | Resumes with | Forks with | Recorded by |
| --- | --- | --- | --- | --- |
| Claude Code | supported | `claude --resume <id>` | `claude --resume <id> --fork-session` | hooks |
| Codex | experimental | `codex resume <id>` | `codex fork <id>` | hooks |
| [pi](https://pi.dev) | experimental, community-maintained (tested with pi 1.4; pi issues: ping @llehouerou) | `pi --session <id>` | `pi --fork <id>` | extension |
| [oh-my-pi](https://github.com/can1357/oh-my-pi) (`omp`) | experimental (tested with omp 18.16) | `omp --resume <id>` | `omp --fork <id>` | extension |
| [Factory Droid](https://docs.factory.com) (`droid`) | experimental | `droid --resume <id>` | `droid --fork <id>` | hooks |
| [Cursor CLI](https://cursor.com/docs/cli/overview) (`cursor-agent`) | experimental | `cursor-agent --resume <id>` | no fork | hooks |
| [GitHub Copilot CLI](https://github.com/github/copilot-cli) (`copilot`) | experimental (tested with copilot 1.0.109 and 1.0.111) | `copilot --resume <id>` | no fork (use `/fork` inside) | hooks |
| Antigravity CLI (`agy`) | experimental (tested with agy 1.5.13 on Windows) | `agy --conversation <id>` | no fork | hooks |
| Grok CLI (`grok`) | experimental (tested with grok 1.0.92 on macOS) | `grok --resume <id>` | `grok --resume <id> --fork-session` | Claude Code's hooks |
| Muse (`muse`) | experimental (tested with muse 1.4.24 on macOS; not on Windows) | `muse resume <id>` | no fork | plugin |

## Limits

### General

- Local only. Terminals on another machine are not remembered yet.
- Sessions started before Revive was installed have no record. The dialog still finds a
  running one from the files its agent writes (Claude Code: `sessions/<pid>.json`; Droid:
  the newest `~/.factory/sessions/<folder, dashed>/<id>.jsonl` written since it started;
  Cursor: the newest `~/.cursor/chats/<md5 of the folder>/<id>/`; Copilot CLI: the
  `~/.copilot/session-state/<id>/` holding an `inuse.<pid>.lock` for its process; Codex: see
  [Codex](#codex)), so it can be forked where the agent forks.
  A running Claude Code, Codex or Grok session can be remembered with **Remember** in the dialog
  or with `revive.mjs adopt`. Grok is matched by its PID in `~/.grok/active_sessions.json`.
  Any other agent comes back by itself only after it has been restarted once:
  Droid's and Cursor's newest file is a guess, good enough to show but not to keep.
- An agent that died while its shell lived on is not resumed automatically, since nothing
  told the shell. Use **Resume** in the dialog.
- Shells: zsh and bash, and PowerShell on Windows. Other shells can run
  `revive.mjs check --shell $$` from their own rc file and evaluate what it prints.

### Codex

Its hooks follow the same format as Claude Code's, and Codex behind a wrapper (npm's
`node …/bin/codex`, a launcher script) is recognized, but Revive can't check whether a
Codex session can be resumed before trying. Codex 0.163.0 also runs its sessions in a
shared background daemon, which Revive was not built for:

- `SessionEnd` always reports reason `other`, so Revive can't tell a session you ended from
  one a crash or a restart ended. A session you left with `/quit` stays remembered, shows
  as *Interrupted*, and comes back at the next restart. To stop that, turn automatic resume
  off for that terminal in the dialog.
- `/quit` sends no `SessionEnd`. When the daemon stops (its pane closes), it sends one for
  every session it held.
- The daemon, not the terminal's Codex process, runs the hooks, so they can't tell which
  terminal a session is in, and a session it runs is not recorded. The dialog still shows
  the running Codex, without Fork. To have Codex sessions recorded, run Codex without the
  daemon: `daemon_auto_start = false` under `[features]` in `~/.codex/config.toml`. Codex
  warns that this can turn off features for other apps that share the daemon.
- Codex fires `SessionStart` at a session's first message, so a session is recorded only
  from then.
- A Codex session its hooks didn't record (started before Revive was installed, or with
  `-c features.hooks=false`, as agents launching Codex in the background do to skip the
  hook trust prompt) is found only when its first message was given on the command line
  (`codex [options] "…"`): the one `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` (or under
  `CODEX_HOME`) for its folder, started since its process, whose first message is that
  prompt. Codex writes nothing that ties a session to its process, so anything less is not
  found: a command line whose prompt can't be told for sure (a subcommand, `-i`, an option
  Revive doesn't know), two such sessions with the same message in the same folder, or
  another session started there at the same time that has no first message yet (found
  once it has one). It is the session Codex started with: one switched to later (`/new`,
  `/resume`) is not followed.

### pi and omp

Both are recorded through Revive's extension, only for an interactive session in a Herdr
terminal (not `-p`, `--mode json|rpc` (omp also `rpc-ui`), `--no-session`, omp's
`--export`, or the subagents they start). The two extensions share their engine code
(`mods/revive/lib/extension.js`).

- Both rename their process (`pi`, `omp`), so `ps` and Herdr no longer see their flags; the
  extension sends the command line with the hook.
- Both keep sessions where their flags, environment or settings say, so the record names
  the session file, and the transcript check looks only at that file.
- A pi or omp started before the extension was installed is not recorded (for pi: or
  before `/reload`).

**pi** is community-maintained, tested with pi 1.4.0; a new pi release may change its
flags, `--session`/`--fork` or how it ends on a signal.

- pi reports `quit` for every end, `/quit` and a reboot alike. The extension tells them
  apart by listening for the SIGTERM and SIGHUP a reboot, a core restart or a `kill`
  sends: a session a signal ended stays remembered; one you quit is forgotten.

**omp** is tested with omp 18.16.0 on Linux.

- omp's `session_shutdown` carries no reason. The extension tells a reboot, core restart
  or `kill` (SIGTERM, SIGHUP: kept) from `/exit`, Ctrl+C or Ctrl+D (forgotten).
- An intentional exit is recorded locally before clearing the terminal's labels, so a
  slow shutdown hook cannot bring the session back after a restart. Manually starting
  or resuming that session in omp makes it eligible for recovery again. After updating
  Revive, restart omp to load the updated extension.
- `/new`, `/resume` and `/fork` inside omp report `session_switch`; the new session is
  recorded in place of the old one.
- omp also reads `PI_CODING_AGENT_DIR`. Revive assumes that variable belongs to pi and
  links omp's extension into omp's default folder (`~/.omp/agent/extensions`). Named
  profiles (`--profile`) have their own extension folder and are not installed into.
- **Continue** (off by default) brings an omp session back with `omp … --restore <id>`
  instead of `--resume <id>`, for that terminal and the sessions after it, automatic and
  manual resumes alike (`revive.mjs restore T on|off` does the same). `--restore` reopens
  the session as `--resume` does, then goes on with what the last process left
  unfinished: the interrupted turn and the subagents it was running. That is work, not
  only the conversation: a batch of tool calls that was cut off **runs again**, and the
  model carries on without asking you first. Nothing is continued when the last turn had
  finished or you interrupted it. An automatic resume still leaves out the flags that lift
  approvals (`--auto-approve`, `--approval-mode`, `--plan-yolo`), so tools that need
  approval still ask. The resumed pane says it is continuing. Needs omp 18.16 or later.

### Droid and Cursor

- Droid (1.1.0) and the Cursor CLI (2026.10.22) were checked by hand: the hooks record the
  session and flags, and resume (and Droid's fork) reopen the conversation. Not checked
  yet: a real reboot with either. Like Codex, neither is checked for a resumable session
  before trying: a failed resume is marked *Resume failed*.
- Cursor sends `completed` for `/exit` and Ctrl+C twice (forgotten), `aborted` when it is
  killed with SIGTERM (kept), and no `sessionEnd` at all when its terminal closes (kept).
- Cursor installs as `cursor-agent` and `agent`. `agent` is a common name, so it counts as
  Cursor only under a path that says so (`…/cursor-agent/…`) or when it reports itself as
  Cursor to Herdr. Cursor's hooks also run for the Cursor editor's chats; outside a Herdr
  terminal they do nothing.

### Copilot CLI

- Checked by hand with copilot 1.0.109 and 1.0.111 on macOS: the hooks record the session
  and flags, and `copilot --resume <id>` reopens it. A core restart (`hc server restart`)
  and a real reboot (macOS 26.7) with a Copilot session open each brought it back.
- Copilot fires `SessionStart` at a session's first message, not when it opens: a session
  you never sent a message has no record (and nothing to resume).
- Its `SessionEnd` says `user_exit` for `/exit` and Ctrl+C, and also when it is killed
  with SIGTERM or SIGHUP, as on a reboot or core restart. So Revive waits a moment
  (`REVIVE_SETTLE_MS`, 1.5 s) and forgets the session only if herdr-core is up and the
  terminal still has the same, living shell, as after `/exit`. A reboot or core restart
  takes the shell with it, and the session is kept. A `kill` of `copilot` alone, with its
  shell left alive, looks like `/exit` and is forgotten.
- On a reboot, interactive zsh and bash ignore SIGTERM. If herdr-core is still answering
  1.5 s after Copilot got its SIGTERM, the shell may still be alive at its prompt, which
  looks like `/exit`: the session would be forgotten and not come back. It didn't happen
  on the reboot checked by hand, but nothing rules it out; use **Resume** in the dialog if
  it does.
- `/clear` also says `user_exit`, with `copilot` still running. Revive forgets the cleared
  session when the same `copilot` process is still in the terminal's foreground after the
  wait; the new session records itself at its first message.
- Quitting and starting `copilot` again within the wait keeps the old session on record
  (the new run may be resuming it). If you then quit that run before sending a message, a
  restart brings back the earlier session.
- A resumed Copilot session keeps its own model, mode and approvals: dropping
  `--allow-all` from an automatic resume does not take back approvals the session itself
  already holds.
- `COPILOT_HOME` is recorded by name, like the other agents' config folders.
- No fork from the dialog: Copilot CLI has no fork flag. Use `/fork` inside the session.
- `gh copilot` (gh's own command) is not recognized; the `copilot` CLI is, also as
  `node …/copilot` from npm.

### Grok

- `install` writes Grok's Claude-compatible hooks to `~/.claude/settings.json`.
  Grok reads that file even when Claude Code uses `CLAUDE_CONFIG_DIR`. The hook
  input names the session `sessionId` alongside `hook_event_name`. The hooks
  require Claude hook compatibility in Grok's configuration.
- Grok runs those hooks only in a folder it trusts: a session in a folder you haven't trusted
  isn't recorded.
- Its `SessionEnd` reasons aren't documented, so a session end is settled the way Muse's is:
  kept when the terminal goes too (a reboot, a core restart), forgotten when the shell outlives
  Grok (`/exit`, or Grok alone killed).
- Checked by hand with grok 1.0.92 on macOS: recorded at start, kept after a hangup of Grok and
  its shell, and resumed into the same conversation, including after a reboot.

### Muse

- Checked by hand with muse 1.4.24 on macOS: the plugin's hooks get Claude Code's input.
  `SessionStart` comes at a session's first answer (`source: "startup"`) and again at the
  first message after `muse resume <id>` (`source: "resume"`), so a session you never sent
  a message has no record. Not yet checked: a real reboot with a Muse session open.
- Muse runs its hooks with a reduced environment, without `HC_TERMINAL_ID` or
  `HC_TERMINAL_SOCKET`. The hook installed for Muse (`--agent muse`) finds its terminal
  instead: the live terminal whose foreground process is the hook's nearest ancestor,
  checked by the same walk every hook makes. A terminal further up the process tree (one
  you started herdr-core from by hand, say) never takes the record.
- Before asking `hc`, that hook checks the default core's socket,
  `${XDG_STATE_HOME:-~/.local/state}/herdr-core/default/default.sock`: the one an `hc`
  without `HC_TERMINAL_SOCKET` talks to. While that core is down it does nothing, since
  `hc` would start a new core. A Muse session in a terminal of another core isn't
  recorded. `REVIVE_DEBUG=1` in Muse's environment says `herdr-core is not up` then.
- `/exit` sends `SessionEnd` with reason `other`, and a hangup (a reboot, a core restart)
  sends none. Revive settles `other` as it does Copilot's `user_exit`: after
  `REVIVE_SETTLE_MS` it forgets the session only if the terminal still has the same, living
  shell. The trade-off: if Muse alone crashes or is killed and still reports `other`, its
  shell outlives it as after `/exit`, and the session is forgotten. (Claude Code keeps
  one in that case.) Muse's reason for a crash hasn't been captured yet.
- The `muse` launcher execs a versioned binary (`muse-bin-<version>`), which is what the
  terminal's foreground shows; both names count, only as the program itself.
- A running Muse session started before Revive was installed is not found from its files:
  `muse sessions --json` lists no process ids. It records itself at its next start.

### Antigravity CLI

- Checked by hand with `agy` 1.5.13 and 1.5.16 on Windows: `SessionStart` and `Stop` fire in
  `~/.gemini/config/hooks.json` with camelCase fields (`hookEventName`, `conversationId`,
  `workspacePaths`, `transcriptPath`), and `agy --conversation <id>` resumes the
  conversation after a restart or reboot.
- Antigravity CLI has no `SessionEnd` event: `/exit` fires nothing. Instead, the hook
  starts a detached waiter (`revive.mjs watch`, at most one active waiter per `agy`
  process under `~/.local/state/herdr-revive/watch`) that waits for the `agy` process to
  exit and then runs the same `outlived` check as Copilot's `user_exit` (confirmed on
  Windows: `/exit` clears `revive.session`, while closing the terminal or restarting the
  core keeps it).
- `Stop` also records a session if the terminal has no record yet (a conversation started
  before installing Revive, or whose `SessionStart` timed out), and returns early right
  after reading terminal labels once recorded.
- `hasTranscript` returns `true` for `agy`: because `SessionStart` only fires on a
  conversation's first message, any recorded session already has messages to resume.
- No fork: `agy` has no fork flag.

### Windows

Checked by hand on Windows 11 with herdr-app 0.1.16, herdr-core 0.1.21, Node 24, PowerShell
7.6 and Windows PowerShell 5.1: Claude Code 2.1.325 and pi 1.4.0 are recorded, forgotten on
`/exit`, and come back with their conversation after a core restart and after a real reboot.
Copilot CLI 1.0.112, run as winget's `copilot.exe` and as npm's (through its node loader),
was checked the same way after a core restart, and winget's after a real reboot. A resumed
Copilot first asks whether you trust the folder, unless you chose *Yes, and remember this
folder* before; the conversation is behind that question. Codex, omp,
Droid and Cursor are covered by unit tests only.

- The shell is PowerShell, the one herdr-core starts there. A Herdr shell set to Git Bash,
  `cmd` or WSL gets no block.
- There is no `ps`: the process table comes from `Get-CimInstance Win32_Process`, through one
  PowerShell call per hook or dialog refresh (about half a second).
- Claude Code runs its hooks through Git Bash, so the hook's chain is
  `node ← bash ← bash ← claude.exe ← pwsh`; the bash steps are passed over like any wrapper.
  Its hook command names the engine by its absolute path.
- Copilot CLI runs a hook's `powershell` command on Windows and ignores its `bash` one, so
  Revive's entries have both. The process that settles a `user_exit` runs without a window.
- pi's and omp's extension is a two-line file that loads Revive's, not a link (see
  [What `install` changes](setup.md#what-install-changes)).
- Herdr may still show a killed agent as the terminal's program for up to a second; the
  dialog checks the process table and treats it as gone.
