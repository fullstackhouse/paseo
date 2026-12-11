# Continue on another host — cards (C, E)

> Superseded for stage 1: the Continue on another host sheet and **Move to another host…** were removed. Forking to
> another host and moving a chat both go through Fork in a new workspace; see [the spec](./SPEC-010-2026-12-02-continue-on-another-host.md#stage-1-fork-on-another-host).

Map: [SPEC-010-2026-12-02-continue-on-another-host-ui-map.md](./SPEC-010-2026-12-02-continue-on-another-host-ui-map.md). Spec:
[SPEC-010-2026-12-02-continue-on-another-host.md](./SPEC-010-2026-12-02-continue-on-another-host.md).

## Area-wide

- **Who.** Anyone whose Paseo app connects to two or more hosts. With one host none of this appears.
- **Device.** Phone first: the sheet is a bottom sheet, and C2 sits in the chat like any tool card. On desktop the
  sheet is a centered dialog, 520 px wide.
- **Authority.** The app starts the agent over its own connection to the destination. Hosts never connect to each
  other, and the source host learns only the destination's label and the new agent's id.
- **Confirm.** Nothing starts without Start agent in C1. A tap on a card or a menu item only opens the sheet.
- **Permissions.** `workspace.read` on the source (fork context), `workspace.write` and `workspace.manage` on the
  destination (create a worktree workspace and an agent).
- **Old hosts.** A destination too old for the create path is listed with "Update this host"; a source without
  `agentForkContext` shows Fork's existing "Update the host to use this." toast.

## C1 Continue on another host (P1, sheet)

- **Short.** Pick a host, project and agent, read what the new agent gets, and start it there.
- **Change.** New.
- **Extended.** Host lists every host the app connects to except the source, offline ones disabled; the last host
  picked from this source is preselected, else a host whose label matches the agent's hint. Project lists that
  host's projects and preselects one with the same git remote as the source workspace. Where picks a new worktree
  (default) or the project's main checkout. Agent offers the destination's providers and models, preselecting the
  source agent's (Fork) or the hint (C2), else the host's default; the mode is always the destination's default.
  Context is the fork's chat history or the agent's briefing, editable, headed "From <source host>"; the new agent
  gets exactly what the box holds. Start agent creates the workspace and agent with a request id derived from the
  source, so a retry can't start two, then opens the new agent.
- **Feature.** `workspace.write` and `workspace.manage` on the destination
- **Get here.** Fork on another host… in E1; Continue on another host on C2.
- **Shows.** Title "Continue on another host"; Host select with an online dot; Project select; Where (New worktree,
  Main checkout); Agent select (provider · model); "From work-box" label over the context box (scrolls, editable,
  character count near the cap); Cancel and Start agent.
- **Scenarios.** From the phone, start the agent the work-box agent suggested on the MacBook; fork a long debugging
  chat from the laptop to the desktop that has the GPU.
- **Variants.** Ready from a suggestion (host, project, agent preselected); from Fork (chat history as context);
  host picker open with an offline host; no project matched; destination has no projects; starting (spinner on
  Start agent, fields locked); failed; unknown outcome (Start agent stays enabled next to Check again); desktop
  dialog; destination host too old ("Update this host").
- **Edge cases.** Destination goes offline while open → Host shows "MacBook is offline" and Start agent disables.
  Create fails → "Couldn't start the agent on MacBook: <reason>", sheet stays open with your edits. Connection
  drops mid-start → "MacBook didn't answer. It may have started." with **Check again**, which repeats the start
  with the same request id and never creates a second agent. Context over 20,000 characters → the count turns red
  and Start agent disables. A host without projects → "Add a project on MacBook first", Start agent disabled.

## C2 Suggestion card (P2, in the agent's chat)

- **Short.** An agent proposes moving work to another host; you open the sheet from its chat.
- **Change.** New.
- **Extended.** Shown when an agent calls `suggest_continue_on_host`. The card holds the agent's suggested host, if
  any, and the first lines of the briefing, with **Continue on another host** and **Not now**. While open it makes
  the workspace "Needs you" in the sidebar. After a start it reads "Started on MacBook" with **Open**; after Not now
  it reads "Not moved"; either way the agent gets a message saying which. Agents on a host that already has the
  destination saved start the agent there themselves and never show this card.
- **Get here.** The agent's chat, where it called the tool; the workspace's Needs you badge.
- **Shows.** Header "Continue on another host" with the suggested host ("Suggested: MacBook"); three lines of the
  briefing with Show all; buttons Continue on another host and Not now.
- **Scenarios.** The work-box agent needs a browser session and a trial sign-up only the MacBook can do.
- **Variants.** Waiting on you; briefing expanded (Show all, then Show less); started; not moved; app too old to
  start ("Update Paseo to start agents on another host", Continue disabled).
- **Edge cases.** No other host in the app → the card says "Add another host in Settings → Hosts to continue
  there" and keeps Not now. The app can't reach the agent's host to report the result → the card keeps "Started on
  MacBook" and retries telling the agent when the host is back.

## E1 Fork menu (P1)

- **Short.** The Fork menu on an assistant turn gains Fork on another host….
- **Change.** Changed — a third item, Fork on another host…, after Fork in a new workspace; shown only with two or
  more hosts.
- **Extended.** Forks the chat up to that turn (or the running turn, from its footer) as today, then opens C1 with
  the history as context instead of a draft on the same host.
- **Get here.** The Fork button in any assistant turn's footer.
- **Shows.** Fork in a new tab; Fork in a new workspace; Fork on another host….
- **Variants.** Two or more hosts; one host (item hidden, unchanged menu); source host too old ("Update the host to
  use this.").
- **Edge cases.** Building the fork context fails → the existing "Failed to fork chat" toast; C1 doesn't open.
