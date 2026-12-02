# Continue on another host — UI map

Companion to [the spec](./spec-continue-on-another-host.md). Every view, every change to an existing screen, and how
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

- **Q1. Where you land after Start agent.** Story: from the phone, Jan starts the Shelfwise teardown suggested by the
  work-box agent on the MacBook.
  - **Steps.**
    - Jan presses Start agent in the sheet.
    - A moment later.
  - **(a) Open the new agent (recommended).** The app switches to the MacBook and opens the new agent's chat, so you
    see it start and can answer its first question. _Trade-off:_ you leave the chat you were in; Back returns to it.
  - **(b) Stay, with a toast.** The sheet closes, the card says "Started on MacBook", and a toast offers **Open**.
    _Trade-off:_ the first thing the new agent asks waits until you go there.
- **Q2. Which project the sheet preselects on a host with no match.** Story: the work-box agent's workspace is in
  `shelfwise-teardown`, which the MacBook doesn't have.
  - **Steps.**
    - Jan opens the sheet with MacBook preselected.
    - He looks at the Project field.
  - **(a) Nothing selected (recommended).** Project reads "Choose a project" and Start agent stays disabled until he
    picks one. _Trade-off:_ one more tap every time.
  - **(b) The last project used on that host.** Start agent is ready at once. _Trade-off:_ easy to start the agent in
    the wrong repository without noticing.

## Decisions
