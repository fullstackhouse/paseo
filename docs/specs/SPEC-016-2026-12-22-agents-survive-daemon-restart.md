# SPEC-016: Background work killed by a daemon restart runs again

**Status**: C chosen 2026-12-22 and implemented; A recorded for later
**Owner**: FSH · **Date**: 2026-12-22 · **Upstreamable**: yes, nothing here is FSH-specific

## TLDR

A daemon restart kills every Claude Code process, and with it each agent's background shells,
monitors and subagents. [Restart recovery](../agent-lifecycle.md#daemon-restart-recovery) resumes
the agent with `Resume working.`, but the command it was running is gone. Claude Code can now
take a second SDK client on a process that is already running, so keeping the process alive (A)
is now possible. The owner chose C instead: the resume prompt says the restart may have stopped
the agent's background work, lists each killed shell and monitor with its exact command, and leaves
what to restart to the agent.

## Problem

On the work box every new `fsh-cli` release restarts `paseo.service` (five times on 2026-12-21),
and so does any apply that reruns `install.py`. Each restart killed review subagents,
`gh pr checks --watch` waits and merge-queue waits. The owner typed `Resume working.` by hand
16+ times that day.

Two things kill the work:

1. **The Claude process is the daemon's child.** Background shells and subagents live inside it.
   The daemon closes it on shutdown, and a forced stop's tree-kill reaches it anyway.
2. **systemd kills the whole cgroup.** `paseo.service` on the work box has the default
   `KillMode=control-group`, so a restart kills every process the daemon ever started, detached
   or not. The [terminal worker](../terminal-worker.md) does not survive work-box restarts today
   for the same reason.

## Why it looked like weeks

The 2026-12-21 investigation (PR #494, closed) concluded that the Claude SDK cannot reconnect to a
running process, so surviving a restart meant reimplementing the SDK's control protocol: 3–6
weeks, fragile. That premise no longer holds:

- `Query.reinitialize()` in `@anthropic-ai/claude-agent-sdk` 0.3.326 re-sends `initialize` to an
  already-running CLI "after a transport gap (e.g. reattaching to a daemon …)". The CLI answers
  with the permission and dialog requests it is still blocked on (the SDK redelivers them to
  `canUseTool`), re-registers the host's hooks, and sends a snapshot of live background tasks.
- A fresh `query()` whose `spawnClaudeCodeProcess` returns pipes to the running process does the
  same: its first `initialize` reaches the CLI as a repeated one.

Spike on 2026-12-22 (macOS, Claude Code 2.1.353, SDK 0.3.326): query 1 started
`sleep 40 && echo finished > out.txt` with `run_in_background`, ended its turn, and was abandoned
without closing the process. Query 2 attached to the same process: `initialize` succeeded, the
first frame was `background_tasks_changed` listing the running task, both tasks' `task_notification`
frames arrived on query 2 when they finished, and the model read `finished` from the file. 205
bytes the CLI wrote while nothing was attached were lost, so the host has to buffer them.

## Options

|                                                 | A. Agent host + reattach                                                       | B. Restart only when drained                          | C. Re-run killed work                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------- |
| What survives                                   | The Claude process: shells, subagents, monitors, the running turn              | Nothing; restarts wait until there is nothing to kill | Commands, re-run from scratch; subagents start over      |
| Covers crashes, manual restarts                 | Yes                                                                            | No                                                    | Partly                                                   |
| Size (assumed, from code reading and the spike) | ~2 weeks                                                                       | 2–4 days (the 2026-12-21 estimate)                    | 3–5 days                                                 |
| Main risk                                       | In-flight frames and the in-process Paseo MCP server across the gap (untested) | A busy box never drains; a cap brings the kill back   | Re-running non-idempotent commands; still loses progress |

Rejected without a column: handing the Claude processes' stdio to the new daemon over a socket at
exec time (fd passing). It needs the old daemon to cooperate, so a crash or SIGKILL still loses
everything, and on Windows it does not exist. Socket activation hands over only the listening
socket, not the provider processes.

### A. Agent host (recommended)

- Claude Code runs under a host process launched like the terminal worker (detached, re-parented,
  record + secret + socket in `$PASEO_HOME`, protocol version, runs from its own copy). Either a
  new session kind inside the terminal worker or a sibling worker; the implementation picks
  whichever keeps the terminal worker's protocol rules intact.
- The host owns the CLI's stdin/stdout. With no daemon attached it keeps stdin open and buffers
  stdout (bounded); on attach it replays the buffer.
- The provider spawns through `spawnClaudeCodeProcess`. On startup, restart recovery attaches to
  a live host session instead of reopening the conversation with `Resume working.`; the
  `Resume working.` path stays for processes that died (crash of the host, reboot, Claude exit).
- A daemon stop for an update detaches instead of closing agents (a `keepAgents` stop reason next
  to `keepTerminals`). An explicit stop, archive or close still kills the process.
- Work box: `KillMode=process` (or a separate unit for the hosts) in the unit file, so
  `systemctl restart paseo` stops only the daemon. Terminals start surviving too.
- First step is a gate: repeat the spike across two Node processes on Linux, with a pending
  permission, a running subagent and a Paseo MCP tool call in flight. If any of those can't be
  recovered, stop and come back with B.

## Decision

2026-12-22, ask A1: **C**. The killed work runs again from scratch; the Claude process still dies
with the daemon. A stays here as the path if re-running proves too lossy.

What C changed:

- Each background shell and monitor in `liveWork` / `interruptedWork` carries its command (from
  the Bash or Monitor call; cut at 2,000 characters, the agent's own earlier call has the rest).
- Every restart resume adds a note after the configured prompt: the restart may have stopped
  anything the agent was running (shells, monitors, subagents), here is what was running, restart
  whatever you still need. The owner asked (A2) not to prescribe how or what to re-run: some work
  will have finished, and only the agent knows what it still needs. Limit resume adds the same note
  only when it has killed work to list.
- Subagents are not given their prompt: it is in the resumed agent's own conversation, and copying
  long prompts into every agent record isn't worth it.

Not done here: `KillMode=process` on the work box (only A needs it), and the updater counting idle
agents that wait on background work as free (the host's updater script, a separate fix).
