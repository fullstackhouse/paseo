# Spec: host load

Implemented in [PR #352](https://github.com/fullstackhouse/paseo/pull/352). UI: [map](./SPEC-009-2026-12-02-host-load-ui-map.md),
[cards](./SPEC-009-2026-12-02-host-load-ui-load.md).

## Problem

Someone running Paseo on several hosts can't see at a glance whether one of them is overloaded, or which
workspace is the cause.

## Behaviour

- The daemon answers `daemon.get_resource_usage` (`daemon.read`, gated on `server_info.features.hostResourceUsage`)
  with CPU % over the last window, core count, load average, memory used/total, free space per disk holding Paseo's
  home or a workspace, and the processes the daemon and terminal worker started, grouped by the workspace whose
  directory they run in ("Paseo" for the daemon and worker, "Other" for children outside every workspace).
- It samples only when asked: CPU is the delta from the previous call (≤30 s old), otherwise a 1 s window. Calls
  coalesce and results are cached for 1 s.
- macOS memory is counted like Activity Monitor (app + wired + compressed). Linux per-process CPU comes from
  `/proc/<pid>/stat`. Windows reports no per-workspace groups.
- The app polls every 3 s while a surface is visible. Meters turn warning at 80% and danger at 90%. A value the
  daemon could not read shows "—".

## Changelog

- 2026-12-02: written after the implementation (A1: overview + per-host page + sidebar meter; A2: disk + per-agent
  CPU/RAM, delivered per workspace; A4: worktree folder sizes skipped).
- 2026-12-02: sidebar footer meter dropped; About's Connected hosts rows carry the meters and the Hosts menu shows
  each host's CPU and RAM (user feedback on PR #352).
- 2026-12-02: Last hour CPU and Memory charts on the Load page (PR #355).
- 2026-12-02: the Last hour section is folded into Resources: every row, disks included, charts its last hour
  under its reading; bars remain until history exists (user feedback on PR #355).
