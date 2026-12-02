# Host load — UI map

Companion to [the spec](./spec-host-load.md). Every view, every change to an existing screen, and how you move
between them.

## Baseline

Paseo FSH fork `fsh` at 9b1de2b16 (2026-12-01), before PR #352. Nothing in the app shows a host's CPU, memory or
disk. Settings → About lists Connected hosts with their versions. The sidebar footer has one configurable row,
Usage (off by default). A host's settings sections are Overview, Projects, Connections, Pair device, Agents,
Metadata, Voice, Workspaces, Providers, Usage, Terminals, Plugins.

## Navigation

A host's settings gain a **Load** section after Usage. Settings → About gains a **Host load** card above
Connected hosts. The sidebar footer gains a **Host load** row, on by default, listed on Settings → Sidebar's
Footer card next to Usage.

## Flow

```mermaid
flowchart TD
  E2[E2 Sidebar footer] -->|click the meter| L1[L1 Load page]
  E1[E1 Settings · About] -->|click a host row| L1
  L1 -->|click a workspace row| WS[Workspace]
  E3[E3 Settings · Sidebar] -.hide or show.-> E2
```

## L — Load

Views: L1 Load page.

## E — Existing screens

Views: E1 Settings · About, E2 Sidebar footer, E3 Settings · Sidebar.

## Later phases (scope only)

- Swap and container (cgroup) limits.
- Worktree folder sizes when disk runs low: skipped (A4).

## Open questions

## Decisions (stage 1–2, 2026-12-02)

1. **Three surfaces: the hosts overview, a per-host page and a sidebar meter** (A1).
2. **Disk plus per-workspace CPU and RAM** (A2). Asked as per agent; grouped by workspace because Codex and
   OpenCode run one shared server for many agents, and tool runs, terminals and dev servers count too.
3. **The sidebar meter is on by default**, so an overloaded host is visible without opening anything (follows A1:
   "see at any time").
4. **No worktree folder sizes** (A4).
