# SPEC-017: Bird view of all workspaces

**Status**: Draft
**Owner**: FSH · **Date**: 2026-12-28 · **Upstreamable**: no, it reads status cards and asks, which are FSH-only

## TLDR

One screen lists every workspace on every connected host, grouped by who has to act or by project, with
one row each: what it is for, what was finished last, what happens now, what is left. Progress is counted in milestones
the agent keeps ("6 of 7"), not in percent, time or PRs, so it fits a PR series and a flight search
alike. Opening a row shows how the work started, how the goal changed, what is done and what is left.

## Problem Statement

With 10–25 workspaces open on three hosts, the owner loses track of what each one is for, what it
has achieved and what remains. The parts exist but don't add up to an overview:

- The Status screen stacks full cards, for the workspaces of one host.
- A card has no measure of progress. Its done list is replaced on every update, so a chat with 131
  merged PRs shows three lines.
- The goal is replaced too, so how the work started and how its scope moved are gone. The old
  cards survive only in chat transcripts: 40 to 297 updates in three of the four chats measured.

## User Stories

1. **"What needs me?"** The owner opens the screen in the morning and sees, on top, the workspaces
   waiting on them, what each wants, and anything with a date first.
2. **"Where is this one?"** They open a row and read in under a minute how it started, what is done
   and what is left, without opening the chat.
3. **"What can I close?"** Finished workspaces sit in their own group.
4. **On the phone**, the same list and details, one column.

Empty, offline and error states are in the views below.

## Proposed Solution

- **Milestones.** `status_set` gains `milestones`: 3–10 results the owner would recognise, each
  done, current or left, with an optional date.
- **History.** paseo-status keeps every update instead of only the last one, and works out the
  start, goal changes, finished milestones and scope changes from it.
- **A Workspaces screen in the app**, because the app is connected to every host and a plugin
  screen sees one.

Units that lost: **percent** suggests precision nobody has; **time** is an agent's guess, and most
of it is waiting; **PRs** don't say what is left and don't fit non-code work; **effort points** are
made up and need learning.

## Design

Atlas in `.ai/prototypes/workspaces-bird-view/`, generated from the sections below.

## Baseline

Paseo `fsh` at 7ca3f729c3 and paseo-status at 4364983 (2026-12-28). No screen covers all hosts.
paseo-status has a Status screen per host (⌘K → "Open status across workspaces") with full cards.
The status pill opens a popover (a sheet on the phone) with a copy of the card; on the phone Overview is
reached through the Explorer drawer. The sidebar groups workspaces by `deriveWorkspaceAttention`; Overview shows one workspace's goal,
status and asks.

## Navigation

A **Workspaces** row joins the sidebar's top rows, under New workspace; on the phone it is the
first item of the More sheet. ⌘K gets "Open all workspaces". The per-host Status screen goes; its
command opens this screen.

## Flow

```mermaid
flowchart LR
  A1[A1 Workspaces] -->|row| A2[A2 Workspace details]
  A2 -->|close| A1
  A2 -->|Open workspace| B2[B2 Status pill]
  B2 -->|press| B1[B1 Overview]
```

## Decisions

1. **Progress is counted in milestones** (owner, 2026-12-28). One segment per milestone and
   "6 of 7" beside them; no percent.
2. **The screen covers every connected host** (owner, 2026-12-28), with the host filter Schedules
   has.
3. **History is kept, and shown as a timeline** (owner, 2026-12-28): the start, goal changes and
   finished milestones. Every single update is one step further.
4. **"Started as" is the first goal the agent wrote**, not the first prompt. A forked chat's first
   prompt is a summary of another chat, and a scheduled run's is a page of instructions.
5. **Scope changes are visible.** Added milestones show as "6 of 9 · was 7", dropped ones stay in
   the timeline struck through. A done milestone can't be removed.
6. **Work without an end shows a count and no total**: "35 done · ongoing".
7. **The groups come from `deriveWorkspaceAttention`**, the rule the sidebar uses, so the two never
   disagree. This screen adds no rule of its own.
8. **The screen is read-only.** To change a milestone you tell the agent, as with the rest of its
   card. [SPEC-018](SPEC-018-2026-12-30-workspaces-list-easier-to-read.md) lets you answer an agent's question in the details.
9. **Details open in a panel beside the list** (Q1 → a, A2). The list stays and the next row is one
   press away; it gets narrower, so what happens now moves under the name. On the phone the details
   fill the screen.
10. **The list groups by status or by project** (Q2 → both, A3). Status, meaning who has to act, is
    the default; a Status / Project switch sits beside the filters, with the sidebar's wording.
    Grouped by project, each row names its status and the project with the most urgent row comes
    first, so what needs the owner stays near the top. The choice is remembered per device,
    separately from the sidebar's.
11. **A row tells the story without opening it, always in one order** (owner, 2026-12-28; restyled
    2026-12-29). Each row is a card. First what it is: name, goal, where it runs, and the milestone
    count once there is one. Then whose move it is, the line to read first: "You" in orange, or "Waits
    for". Then the plan in time order, a line each: Done (the last one), Now, Left (the next one), each
    with a count of the rest. Nothing is said twice: when an agent waits only for
    what it asked you, the row leaves out its Now, and as many steps marked "You:" as it asked. The
    details show the whole card, or the timeline once there are milestones.
12. **Rows use plain words, never PR or ask numbers.** A milestone names a result ("Products and
    their prices"); its number goes in `ref`, shown in the details only.

13. **Overview shows the same plan** (owner, 2026-12-28). Its status card gains the count, Done, Now and
    Left, and "From start to finish" unfolds the timeline in their place. Whose move it is stays in Your
    move, right below, with the buttons to answer. One component draws the plan everywhere.
14. **The status pill opens Overview; its popover goes** (owner, 2026-12-28; desktop: A4). On the phone Overview opens
    in a sheet over the chat, one press instead of drawer, then tab. On the desktop the same press opens
    the tab beside the chat, and closes it again. The popover repeated the card without the asks.
15. **The pill counts** (owner, A4): "waiting on you · 6 of 7". The age moves into Overview.
16. **A project category narrows the list, starting with the sidebar's** (owner, 2026-12-29).
    Categories belong to the device and follow a project across hosts, so one filter covers every host and
    combines with the host filter. A pick on this screen stays here, until the sidebar's category changes
    or the app restarts.

## Open questions

None.

## A — Workspaces (`/workspaces`)

Desktop and phone. Every connected host contributes its open workspaces; archived ones and the ones
scheduled runs create in the background don't show, as in the sidebar.
Several agents in one workspace give one row, with the newest milestones any of them sent, as
Overview does with the goal. Grouped by status, the groups are, in order: **Needs you**, **Moving**, **Waiting** (on someone
else, a date, snoozed, or nothing running) and **Ready to close**; an empty group doesn't show. Within a
group, rows with a date come first by date, then the one that has waited longest. Grouped by
project, a group's rows follow the status order first.

### A1 Workspaces

- **Change.** New.
- **Edge cases.**
  - The agent never sent milestones → no count and no segments; Done, Now and Left come from the
    card's own `done`, `now` and `next`, so the row is useful before agents change.
  - No status card at all → the name, "This agent hasn't said what it is doing." and Ask for status.
  - You replied after the card was written and the turn ended without a new one → "may be out of date"
    beside its age. Overview uses the same rule.
  - It needs you but nothing says what for → "See what it finished".
  - Several asks are open → the first one's title and "+2 more".
  - A date has passed → it reads "29 Dec · overdue" in red.
  - Nothing needs you → the screen starts with "Nothing needs you right now."
  - A host is offline → its rows stay, dimmed. Only a host with no rows here gets a line above the
    list: "build-box is offline."
  - A host with an older paseo-status → its rows show no count.
  - Nothing is left after the current milestone → no Left line.
  - Everything is done → Now reads "Everything is finished".
  - It waits on someone else or a date → the first line of the plan reads "Waits for", "Sam's review".
  - The goal is long → two lines, then "…".
  - Grouped by project → each row names its status in place of the project: "Moving · build-box · 4m ago".
  - No workspaces → "No open workspaces" and New workspace, no switch.
  - One host only → no host on the rows and no host filter.
  - No project categories → no category filter.
  - The category hides every match → "No workspaces match" and All projects, which shows them.
  - Something outside the category needs you → the "Nothing needs you" line stays away.
- **Permission.** `workspace.read` per host; a host that refuses it shows "build-box: Could not load
  workspaces".
- **Get here.** Sidebar → Workspaces; phone: More → Workspaces; ⌘K → "Open all workspaces".

### A2 Workspace details

- **Change.** New.
- **Edge cases.**
  - The goal never changed → "Started as" alone, no Goal now.
  - No milestones → the timeline shows the start and goal changes, then "This agent hasn't listed milestones."
    with Ask for milestones.
  - Milestones were added or dropped → the timeline says when: "2 milestones added", and a dropped one is
    struck through.
  - Work without an end → finished milestones, newest last, with no list of what is left beyond
    what is current.
  - More than 10 finished → the oldest fold into "Show 28 earlier".
  - History starts later than the workspace (an import found no transcript) → "Earlier updates weren't recorded."
  - The host goes offline while open → the details stay, Open workspace is disabled: "build-box is offline".
- **Permission.** `workspace.read`.
- **Get here.** Workspaces → a row.

## B — One workspace

Overview and the pill answer, inside one workspace, what a row answers from outside: what it is,
the plan, then your move with the buttons to answer.

### B1 Overview

- **Change.** Changed: the status card gains the plan, "From start to finish" and Refresh; a workspace
  with no status says so and offers Ask for status; opened from a pill, the card is that chat's.
  Sections, their order and Your move stay.
- **Edge cases.**
  - No milestones → Done, Now and Left come from the card, with "No milestones yet".
  - No status at all → "This agent hasn't said what it is doing." and Ask for status.
  - You replied after the card was written → "You replied 5m ago. This may be out of date."
  - Several chats in the workspace → the newest card; from a pill, that chat's, with 'From "Page
    captures", one of 2 chats here'.
  - The timeline can't be loaded → "Couldn't load the history." and Try again, in its place.
- **Permission.** `workspace.read`.
- **Get here.** The status pill; desktop: Explorer → Overview; phone: also Explorer → Overview.

### B2 Status pill

- **Change.** Changed: it opens Overview instead of a popover, and shows the milestone count.
- **Edge cases.**
  - No milestones → state and age, as today: "working · 1h".
  - Work without an end → "working · 35 done".
  - Two or more turns ended since the card was written → "· stale" at the end.
  - No status → "No status"; the press still opens Overview, which offers Ask for status.
  - An app without this change → the plugin keeps the popover.
  - Desktop with Explorer hidden → the press shows it on Overview; the next press hides it again.
- **Permission.** `workspace.read`.
- **Get here.** Any chat, above the message box.

## How It Works

```mermaid
sequenceDiagram
  participant Agent
  participant Status as paseo-status (server, per host)
  participant Client as paseo-status (client)
  participant App as Workspaces screen
  Agent->>Status: status_set { …, milestones }
  Status->>Status: replace card, append to history/<workspaceId>.jsonl
  Client->>Status: status.list (poll, as today)
  Client->>App: workspace summary item { status, cards, progress }
  App->>App: deriveWorkspaceAttention per workspace, group, sort
  App->>Status: plugin RPC status.history { workspaceId } when a row opens
  alt host offline
    App->>App: keep the last summary, dim its rows
  end
```

## Protocol and API Contracts

- **`status_set`** gains `milestones?: { id: string; title: string; state: "done" | "current" |
"left"; due?: "YYYY-MM-DD"; ref?: string }[]` (max 40, titles max 80) and `openEnded?: boolean`. Sticky like
  `goal`: leaving it out keeps the previous list. A full list may leave out finished ones, which stay counted. A call that drops a done milestone, or repeats an
  id, is refused with a message saying so. So is a title holding a PR or ask number ("#5213", "A10"):
  the message asks for the result in plain words, with the number in `ref`.
- **`goal`** keeps its shape. Its instructions change: the first sentence says what the work is for,
  without progress, because the row shows it.
- **Plugin contract** (`PluginWorkspaceStatus`): `progress?: { done: number; total?: number; was?:
number; milestones: …; lastProgressAt?: number }`. An app without it ignores the field; an app
  with it shows "No milestones yet" for a plugin without it.
- **Overview can be opened by a plugin**: a public id, `paseo/overview`, with an optional `agentId`, and a
  `compactSheet` rule in its manifest, as files and plugin screens have. The pill's behavior becomes an
  `action` that opens it through `workspaceLayout`; without that id it stays a `popover`.
- **`status.history`** (plugin RPC): the derived timeline, and the raw updates page by page. The plugin
  answers for its host through `client.addStatusHistoryHandler`, so the app never names the plugin.
- **`client.openWorkspaces()`** opens this screen. A plugin with its own list of workspaces checks for
  it and drops that list.
- Agents created before the change keep the old tool and show no milestones until they are asked;
  they can send them in the `paseo-status` reply block.

## Implementation Approach

1. **Overview, one press away**: Paseo opens Overview in a phone sheet and gives it a public id;
   paseo-status then points its pill there. Needs no milestones.
2. **paseo-status: milestones and history.** The field, the append-only history, the derived
   timeline, milestones on the card and the count on the pill. Useful on its own.
3. **paseo-status: one-time import** of older updates from Claude transcripts, so running work has
   a past. Codex chats start their history at the upgrade.
4. **Paseo: the plan and the timeline in Overview.**
5. **Paseo: the Workspaces screen**, on the same components, then remove the per-host Status screen.

Tests: the timeline and the refusals as pure functions with fixtures; grouping by status against
`deriveWorkspaceAttention`, and by project with its order; one browser spec with two hosts, one going offline;
one at phone width where the pill opens Overview and an ask is answered there.

**How we know it works:** after two weeks, at least 80% of open workspaces with a status card have
milestones, and the list changed within two turns of the last merged PR. If not, the instructions
need work before the screen gets more features.

## Key Design Decisions

See Decisions above.

## Risks

- **Vague milestones** ("continue work"). The tool's instructions ask for results the owner would
  recognise, with good and bad examples; the measure above catches drift.
- **Forgotten ticks.** "Last progress" shows age, and the existing stale-card prompt covers
  milestones too.
- **History size.** The longest chat measured has 297 updates in 4 days. At the field limits an
  update is at most about 10 KB. History is removed 30 days after the workspace is gone,
  since archiving can be undone.

## Changelog

| Date       | Change                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------- |
| 2026-12-28 | Initial draft                                                                            |
| 2026-12-29 | Built: the out-of-date rule is Overview's, snoozed rows wait, background ones don't show |
| 2026-12-29 | Rows are cards: whose move it is comes before the plan, and nothing is said twice        |
| 2026-12-29 | The list can be narrowed to a project category, starting with the sidebar's              |
| 2026-12-30 | An offline host with rows gets no line above the list                                    |
