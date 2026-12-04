---
title: Schedules
description: Run fresh agents on cron schedules or wake an existing agent with a heartbeat.
nav: Overview
order: 25
category: Schedules
---

# Schedules

A schedule starts a new agent for you on a cron cadence: at this time, run this prompt, in this repo, with these agent settings.

Paseo also has **heartbeats**. A heartbeat sends a recurring prompt back into one existing agent so it can reassess and continue the same conversation.

Both concepts use the same cron engine, but their product surfaces stay separate:

- **Schedules** create a new agent each run. You can inspect, pause, resume, run once, update, or delete them.
- **Heartbeats** target one existing agent. They are intentionally lightweight: create or delete them over MCP; from the CLI you can also update only their cron period.

Cron is the canonical cadence. The CLI accepts simple presets such as `5m` or `1h`, but compiles them to cron rather than storing a separate interval type.

Both run on a cadence you set. To start an agent from an external event instead — a comment, a mention — see [Hub](/docs/hub).

## What it's for

- **Fresh recurring jobs:** start a clean agent for daily triage, reports, or maintenance.
- **Heartbeats:** have the current agent periodically reassess state and keep moving.
- **Build babysitting:** keep one agent checking CI, EAS, Docker, or release builds until they pass.
- **Daily triage:** scan issues, PRs, and failing checks every morning.
- **Maintenance sweeps:** refresh dependencies, audit docs, or clean stale branches.

## Ways to create one

- **In the app** — open the Schedules view and create one with agent settings, a cron cadence, a repo, and a prompt. This is the main way to create and manage schedules.
- **[From chat](/docs/schedules-chat)** — ask the agent in a chat and it sets the schedule up for you.
- **[From the CLI](/docs/schedules-cli)** — `paseo schedule create`, for headless boxes and scripts.
- **[Over MCP](/docs/mcp)** — agents create and manage schedules programmatically.

## Keep run workspaces

Each new-agent schedule run creates a workspace. **Archive on finish** is on by default: when the run ends, Paseo archives that workspace and its agent. With worktree isolation, archiving also removes the worktree after its last active workspace is archived.

While **Archive on finish** is on, a run's workspace stays out of the sidebar. It appears there when the run needs you: its agent waits on a permission prompt, the run fails, a plugin flags it (for example, it left open asks), or you message its agent. The Schedules view lists every run either way.

To keep runs available, open the schedule in the app's Schedules view, turn off **Archive on finish**, and save. Paseo keeps each run's workspace and agent active until you archive them; runs that fail before creating an agent are still cleaned up. This option also applies to **Project directory** isolation; archiving that workspace leaves the project directory in place.

The stored option is `target.config.archiveOnFinish`, a boolean that defaults to `true` when omitted. From the CLI, pass `--no-archive-on-finish` to `paseo schedule create` or `paseo schedule update`; over MCP, pass `archiveOnFinish: false` to `create_schedule` or `update_schedule`. Heartbeats use an existing agent and do not have this option.

## Missed runs

A schedule runs only while its host's daemon is running and the host is awake.

- A run up to 5 minutes late still runs, so a daemon restart for an update misses nothing.
- A later run is missed. The schedule moves on to its next run time and lists the missed run under **Needs you** as **Missed**, with **Run now** and **Skip**. Several runs missed in a row share one entry.
- About 30 seconds after it lists the entry, the host sends a notification: in the Paseo app you used in the last few minutes, otherwise as a push to your phone. Tapping it opens **Schedules**. The notification is not sent if you already answered.
- The entry goes away when you run or skip it, and when the schedule's next run starts. If the next run is less than 5 minutes away, there is no entry.
- Missed runs don't count towards `maxRuns`.
