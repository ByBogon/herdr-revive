# ↻ Revive

[![CI](https://github.com/dmazlum/herdr-revive/actions/workflows/ci.yml/badge.svg)](https://github.com/dmazlum/herdr-revive/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Restart your machine. Keep your place.**

One agent is refactoring the API. Another is tracking down a failing test.
Then your laptop restarts. **Revive** is a [Herdr](https://herdr.dev) mod that
reopens each recorded conversation in its original pane and project folder.
You can pick up where you left off without searching through session histories.

[Quick start](#quick-start) · [Supported agents](#supported-agents) · [Shortcuts](#keyboard-shortcuts) · [Releases](https://github.com/dmazlum/herdr-revive/releases)

![Revive after a restart, with Claude Code in the focused pane and other restored sessions listed below](preview.png)

## Features

- **[Automatic resume](docs/sessions.md#automatic-resume)** — Choose which terminals reopen their sessions after a reboot or Herdr Core restart.
- **[Recovery dashboard](docs/sessions.md#recovery-dashboard)** — Resume a session, retry a failed launch or forget a stale record.
- **[Session snapshots](docs/sessions.md#session-snapshots)** — Save a group of sessions by name and reopen them in new tabs.
- **[Conversation forks](docs/sessions.md#fork-a-conversation)** — Try another approach from a running session or a verified stopped session. Both conversations share the same files.
- **[Git worktrees](docs/sessions.md#fork-into-worktree)** — Give a fork its own branch and working directory. Uncommitted changes stay in the original checkout.
- **[Launch settings](docs/sessions.md#what-comes-back)** — Keep supported model and sandbox options. Automatic resumes skip flags that bypass approvals or sandboxing.
- **[Remember](docs/sessions.md#remember-an-existing-session)** — Add Claude Code, Codex or Grok sessions already running at install time.
- **[Continue in omp](docs/agents.md#pi-and-omp)** — Opt in to restarting unfinished turns and subagents. Interrupted tool calls may run again.
- **[Update notifications](docs/setup.md#updates)** — Read release notes and copy an update prompt for your agent from the dialog.
- **[Reboot messages](docs/sessions.md#reboot-messages)** — Press `M` to edit a message to send to every agent before a reboot, and an optional first prompt for sessions Revive resumes automatically afterward.

## Quick start

You'll need **Herdr desktop 0.1.9+**, **Node.js 22+** and a [compatible agent](#supported-agents).
Use zsh or bash on macOS and Linux. Windows supports PowerShell 7, Windows PowerShell 5.1
and [WSL](docs/setup.md#wsl).

**1. Ask your agent in Herdr to install Revive.**

```text
Install the Revive mod from github.com/dmazlum/herdr-revive following RECIPE.md.
```

The installer configures detected agents and your shell startup file.
Review [what changes](docs/setup.md#what-install-changes) or [install manually](docs/setup.md#manual-install).

**2. Start an agent** in a new Herdr terminal. Send a message and wait for a reply.

**3. Open Revive** with `Cmd+Shift+R` on macOS or [configure `Ctrl+Shift+R`](docs/setup.md#keyboard-shortcuts)
on Linux and Windows. Check that the dialog shows your agent and project folder.

## Supported agents

Revive supports session recovery for all 11 agents below. The table shows
which actions are available from the Revive dialog.

| Agents | Resume | Fork | Remember an existing session |
| --- | :---: | :---: | :---: |
| Claude Code, Codex¹, Grok CLI¹ | Yes | Yes | Yes |
| Factory Droid¹, pi¹, omp¹ | Yes | Yes | — |
| Antigravity CLI¹, Copilot CLI¹, Cursor CLI¹, Muse¹, OpenCode¹ | Yes | — | — |

¹ Experimental integration. See [agent compatibility](docs/agents.md) for tested versions and platform limits.
Stopped-session forks require local verification and currently exclude Grok CLI. See the
[session guide](docs/sessions.md#fork-a-conversation) for those requirements.
Worktree forks have [additional requirements](docs/sessions.md#fork-into-worktree).

## Keyboard shortcuts

Open Revive with the agent's terminal focused, then use these keys.

| Key | Action |
| --- | --- |
| `Enter` | Resume the interrupted session in this pane |
| `F` / `D` / `T` | Fork to the right, below or in a new tab |
| `W` | Preview the branch, commit and destination for a worktree fork |
| `R` | Refresh the session list |
| `M` | Open [reboot messages](docs/sessions.md#reboot-messages) |
| `S` | On reboot messages, send the pre-reboot message (press twice) |
| `Esc` | Go back or close Revive |

## How recovery works

Revive records the session ID, folder and selected launch options on each local
Herdr terminal. The agent keeps its own conversation history. When a new shell
opens after a restart, Revive uses that record to resume the session.

- **The agent crashed but the shell is still open?** Open **Recovery** and choose **Resume**. If startup fails, review the reason and choose **Retry**.
- **Closing the original terminals?** Save a [snapshot](docs/sessions.md#session-snapshots) first. It can reopen sessions in new tabs as long as the agent still has the conversations.
- **Prefer to resume manually?** Turn off **Auto** for a terminal or set `REVIVE_AUTO=0` in your shell. [Herdr's built-in restore](docs/sessions.md#how-herdrs-own-restore-works) works independently.

On shared Windows machines, check [project folder permissions](docs/sessions.md#working-folder).

## Documentation

[Setup and updates](docs/setup.md) · [Managing sessions](docs/sessions.md) · [Agent compatibility](docs/agents.md) · [Contributing](CONTRIBUTING.md)

[Report a bug](https://github.com/dmazlum/herdr-revive/issues/new?template=bug_report.yml) · [Security policy](SECURITY.md) · [MIT license](LICENSE)
