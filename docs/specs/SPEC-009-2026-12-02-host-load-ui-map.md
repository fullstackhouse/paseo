# Host load — UI map

Companion to [the spec](./SPEC-009-2026-12-02-host-load.md). Every view, every change to an existing screen, and how you move
between them.

## Baseline

Paseo FSH fork `fsh` at 9b1de2b16 (2026-12-01), before PR #352. Nothing in the app shows a host's CPU, memory or
disk. Settings → About lists Connected hosts with their versions. The sidebar footer has one configurable row,
Usage (off by default). A host's settings sections are Overview, Projects, Connections, Pair device, Agents,
Metadata, Voice, Workspaces, Providers, Usage, Terminals, Plugins.

## Navigation

A host's settings gain a **Load** section after Usage. On Settings → About, each **Connected hosts** row shows
that host's CPU, RAM and fullest disk and opens its Load page. The sidebar's **Hosts menu** (the server icon in
the footer) shows each host's CPU and RAM. The sidebar footer gains no row.

## Flow

```mermaid
flowchart TD
  E1[E1 Settings · About] -->|click a Connected hosts row| L1[L1 Load page]
  E4[E4 Hosts menu] -->|gear button| HS[Host settings] -->|Load| L1
  L1 -->|click a workspace row| WS[Workspace]
```

## L — Load

Views: L1 Load page.

## E — Existing screens

Views: E1 Settings · About, E4 Hosts menu.

E2 Sidebar footer and E3 Settings · Sidebar are retired (decision 5); their ids are not reused.

## Later phases (scope only)

- Swap and container (cgroup) limits.
- Worktree folder sizes when disk runs low: skipped (A4).

## Open questions

## Decisions (stage 1–2, 2026-12-02)

1. **Three surfaces: the hosts overview, a per-host page and a sidebar meter** (A1). The sidebar meter is
   superseded by 5.
2. **Disk plus per-workspace CPU and RAM** (A2). Asked as per agent; grouped by workspace because Codex and
   OpenCode run one shared server for many agents, and tool runs, terminals and dev servers count too.
3. **The sidebar meter is on by default**, so an overloaded host is visible without opening anything (follows A1:
   "see at any time"). Superseded by 5.
4. **No worktree folder sizes** (A4).
5. **Sidebar footer meter dropped; load moved into the Hosts menu** — user feedback on PR #352: the footer row took
   too much space, and About listed the hosts twice (Host load card plus Connected hosts). The Hosts menu shows each
   host's CPU and RAM (E4), and each Connected hosts row in About carries its meters (E1). E2 Sidebar footer and E3
   Settings · Sidebar are retired.
