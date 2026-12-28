---
title: Schedules & heartbeats
description: Run new agent sessions on a cron schedule or wake an existing agent session with a heartbeat.
nav: Schedules & heartbeats
order: 14
category: Features
---

# Schedules & heartbeats

A **schedule** starts a new agent session on a cron cadence: at a set time, run a saved prompt in a project or directory with saved agent settings. A **heartbeat** sends a recurring prompt back into one existing agent session so it can check progress and continue the same conversation.

Both run on a time cadence. To trigger agents from external events such as GitHub comments, Linear issues, Slack or Discord mentions, or webhooks, use [Paseo Hub](/docs/hub).

## Schedules vs heartbeats

Both share the same cron engine, with different scopes and controls:

- **Schedules** support full lifecycle controls across the app, chat, CLI, and MCP: inspect, pause, resume, run once, update, and delete.
- **Heartbeats** stay intentionally narrow so a running job cannot silently change into a different task or target another agent. Over MCP you can only create or delete a heartbeat (to change one, delete it and create a new one). From the CLI you can also update its cron cadence and time zone, while its target session and prompt stay fixed.

## Common uses

- **Daily triage:** start a fresh agent session every weekday morning to scan issues, PRs, and failing checks.
- **Maintenance sweeps:** refresh dependencies, audit documentation, or clean stale branches on a recurring schedule.
- **Build babysitting:** keep one agent session checking CI, EAS, Docker, or release builds until they pass.
- **Self-waking heartbeats:** have a running agent wake itself periodically to verify state and continue long-running work.

## Create and manage from the app or chat

In the app, open the **Schedules** view to create and manage schedules with a project, isolation choice, agent settings, cron cadence, and prompt. Heartbeats for a running agent session appear in the heartbeats pill above its composer.

You can also ask any agent with Paseo tools enabled to manage schedules and heartbeats in chat through [`create_schedule`](/docs/reference/mcp#create_schedule) and [`create_heartbeat`](/docs/reference/mcp#create_heartbeat):

- "Every weekday at 9am, triage new GitHub issues and PRs and summarize what needs attention."
- "Check the release build every 5 minutes until it passes, and fix the cause if it fails."
- "Keep working on this refactor. Wake yourself every 20 minutes and continue where you left off."

The agent chooses the cadence, settings, and prompt from your request and reports back. You can also ask it to pause, run once, update, or delete an existing schedule.

## Create and manage from the CLI

Use [`paseo schedule`](/docs/reference/cli#paseo-schedule) on headless machines and in scripts.

Watch a release build every 5 minutes, stopping after 24 runs:

```bash
paseo schedule create \
  --every 5m \
  --name build-watch \
  --provider claude/opus-4.7 \
  --cwd ~/dev/my-app \
  --max-runs 24 \
  "Check the release build. If it failed, inspect logs, fix the cause, and rerun."
```

Run weekday morning triage at 9:00 AM in New York across daylight saving time changes:

```bash
paseo schedule create \
  --cron "0 9 * * 1-5" \
  --timezone America/New_York \
  --name morning-triage \
  --provider codex/gpt-5.5 \
  --cwd ~/dev/my-app \
  "Review overnight CI failures and summarize anything urgent."
```

Inspect and control existing schedules:

```bash
paseo schedule ls
paseo schedule inspect <id>
paseo schedule pause <id>
paseo schedule resume <id>
paseo schedule run-once <id>
paseo schedule delete <id>
```

Inside a running Paseo agent session, manage a heartbeat for that same conversation with [`paseo heartbeat`](/docs/reference/cli#paseo-heartbeat):

```bash
paseo heartbeat create \
  --cron "*/20 * * * *" \
  --name heartbeat \
  "Check the current task state and continue with the next useful step."

paseo heartbeat update <id> --cron "*/10 * * * *"
paseo heartbeat delete <id>
```

Heartbeat CLI commands require `PASEO_AGENT_ID`, which Paseo sets automatically inside agent sessions, and require a raw `--cron` expression.

When targeting a remote daemon, prefix commands with `paseo --host <target> schedule ...` and pass `--cwd` explicitly so the daemon does not assume your local working directory exists remotely.

## Follow an agent profile {#follow-an-agent-profile}

A schedule can follow an [agent profile](/docs/agent-profiles) instead of storing its own model. Every run starts with what the profile holds at that moment: provider, model, mode, thinking level, options, and system prompt. To move all your schedules to a new model, edit the profile once.

- **In the app:** choose an **Agent profile** in the schedule form. It appears when the host has profiles.
- **In the CLI:** `paseo schedule create --profile "Nightly" ...`, or `paseo schedule update <id> --profile "Nightly"`. `--no-profile` stops following it.
- **Over MCP:** pass `profile` to `create_schedule` or `update_schedule`.

Setting a different model, mode, or thinking level on the schedule also stops it from following the profile. If you switch to another provider, the profile's system prompt and options are dropped too. If you delete the profile, the schedule's runs fail and say which profile is missing. They never fall back to another model.

## Cadence and time zones

Cron is the canonical cadence format (`--cron "<5-field expr>"`). For new-agent schedules, `--every <duration>` accepts common presets such as `5m` or `1h` and compiles them to cron rather than storing a rolling interval anchored to creation time.

Schedules default to UTC. Pass `--timezone <IANA>` (for example `America/New_York`) to evaluate cron fields in a local wall-clock time zone. Paseo stores `nextRunAt` as a UTC instant computed from that time zone so recurring runs stay at the same local time across daylight saving time transitions.

Schedules wait for the next matching cron tick by default. Pass `--run-now` on creation to start one immediate run.

## Keep run workspaces {#keep-run-workspaces}

Each schedule run creates a workspace. **Archive on finish** is on by default: when the run ends, Paseo archives that workspace and its agent session, and removes a Paseo-managed worktree once its last active workspace is archived.

While **Archive on finish** is on, a run's workspace stays out of the sidebar. It appears there when the run needs you: its agent waits on a permission prompt, the run fails, a plugin flags it (for example, it left open asks), or you message its agent. The Schedules view lists every run either way.

To keep run workspaces active until you archive them yourself, turn off **Archive on finish**:

- **In the app:** open the schedule in the **Schedules** view, turn off **Archive on finish**, and save.
- **In the CLI:** pass `--no-archive-on-finish` to `paseo schedule create` or `paseo schedule update`.
- **Over MCP:** pass `archiveOnFinish: false` to [`create_schedule`](/docs/reference/mcp#create_schedule) or `update_schedule`.

Runs that fail before creating an agent session are still cleaned up. With **Project directory** isolation, archiving the workspace leaves the project directory untouched.

The persisted field is `target.config.archiveOnFinish` (boolean, defaults to `true`). Heartbeats reuse an existing session and do not have this option.

## Missed runs

A schedule runs only while its host's daemon is running and the host is awake. A run whose time passed while the host was off or asleep runs once, as soon as the host is back, however late. The run's details show both its scheduled time and when it started.

- Several runs missed in a row run once, not once each. Only that one run counts towards `maxRuns`.
- After the late run, the schedule continues at its next regular run time.
- A schedule whose expiry passed while the host was off ends without running, even if a run time came before the expiry.
- A run time that passes while the schedule's previous run is still going is skipped. It doesn't run after that run ends.
