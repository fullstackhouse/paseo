# Continue on another host — UI map

> Superseded for stage 1: the Continue on another host sheet and **Move to another host…** were removed. Forking to
> another host and moving a chat both go through Fork in a new workspace; see [the spec](./SPEC-010-2026-12-02-continue-on-another-host.md#stage-1-fork-on-another-host).

Companion to [the spec](./SPEC-010-2026-12-02-continue-on-another-host.md). Every view, every change to an existing screen, and how
you move between them.

## Baseline

Paseo FSH fork `fsh` at 4c419f89d (2026-12-02). An assistant turn's footer has a Fork button with **Fork in a new
tab** and **Fork in a new workspace**, both on the agent's own host. Nothing starts an agent on another host from
the app except opening that host and starting one by hand. Agents reach other hosts only through hosts saved on
their own daemon (`create_agent` with `serverId`).

## Navigation

No new menu entry or settings page. The feature appears in two places: the Fork menu of any assistant turn, and a
card an agent puts in its own chat. Both open the same sheet: a bottom sheet on phones, a centered dialog on
desktop. After you start, the app opens the new agent on the destination host.

## Flow

```mermaid
flowchart TD
  E1[E1 Fork menu] -->|Fork on another host…| C1[C1 Continue on another host]
  C2[C2 Suggestion card] -->|Continue on another host| C1
  C1 -->|Start agent| AG[New agent on the destination]
  C1 -.Started on MacBook.-> C2
  C2 -->|Not now| C2
```

## C — Continue on another host

Views: C1 Continue on another host, C2 Suggestion card.

## E — Existing screens

Views: E1 Fork menu.

## Later phases (scope only)

- Moving uncommitted work or git state with the agent: push a branch first.
- Host-to-host grants so trusted hosts start agents on each other without a confirm (daemon-side, separate spec).

## Open questions

## Decisions

1. **After Start agent the app opens the new agent on the destination** (A3). Back returns to the chat you
   started from.
2. **With no project matching the source's git remote, Project starts unselected** (A4). It reads "Choose a
   project" and Start agent stays disabled until you pick one.
