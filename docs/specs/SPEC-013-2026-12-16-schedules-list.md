# Spec: schedules list

Status: design approved (A5, A7, A8); built on `feat/schedules-list-redesign`. Source: owner feedback on the Schedules screen,
2026-12-16.

## Problem

With dozens of schedules across three hosts, the Schedules screen is hard to use. The top
"Needs you" section lists one card per run, so one schedule shows up three times, and every one
of those runs already sits in the sidebar as a workspace (a run that needs you keeps its
workspace and is revealed there). Below it, the list is one flat column sorted by creation date:
four casteo schedules are scattered between unrelated ones, every row says "Active", "Created
2d ago" and a project folder name on its own line, and a one-off run reads as `0 9 22 12 *`. You
can't find "the casteo CI fixer" without reading every row.

## Baseline

The app at `fsh` ba4cd9cea (2026-12-15): `packages/app/src/screens/schedules-screen.tsx`,
`components/schedules/schedules-needs-you.tsx`, `schedule-row.tsx`, `schedule-runs-sheet.tsx`.

## Navigation

Unchanged: the Schedules button in the sidebar footer (phone: the More sheet) opens
`/schedules`. The runs and the editor stay sheets over the list.

## Flow

```mermaid
flowchart LR
  A1[A1 Schedules] -->|row| A3[A3 Edit schedule]
  A1 -->|last run Failed| A2[A2 Runs]
  A1 -->|menu: Runs| A2
  A1 -->|New schedule| A3
```

## Decisions

1. **The Needs you section goes; each row shows its last run** (Q1 → a, A1). Every run that
   needs you already has its workspace in the sidebar; the row's Needs you opens that run's
   agent, Failed opens the run. No Dismiss: archiving the workspace clears it, as today.
2. **Schedules are grouped by project** (Q2 → a, A2). The header comes from the folder the
   schedule runs in; a heartbeat goes under its agent's project. No new field to keep up.
3. **Names show as written** (Q3 → a, A3). The project header carries the context; the list,
   the editor and the sidebar keep the same name.
4. **Desktop rows are one line with columns** (Q4 → a, A4): Name, When, Last run, Next run,
   host, menu. The phone keeps stacked rows. Below about 950px of list width the Host column
   moves to the line under the name; below about 830px rows stack, the host in their meta line
   (owner, A13).
5. **Folders with the same name share a group** (Q5 → a, A6). `~/work/casteo` and
   `~/.local/share/fsh-routines/casteo` both list under "casteo"; the folder shows on hover over
   the name.
6. **Nothing hides behind a cut or a hover** (owner's review of the mockups, A8). Names wrap
   in full; a Failed reason and the folder of a row outside its group's project folder show in
   the row. This replaces the hover in decision 5.
7. **A schedule has a Description field** (Q6 → a, A9). One optional sentence under Name,
   written by the agent that creates the schedule; the row shows it under the name, in full.
   Existing schedules show none until filled in.
8. **A heartbeat's Needs you clears once a later turn finishes normally** (owner, A12). A
   still-blocked agent keeps it; there is no Dismiss.

## Open questions

None open.

## A — Schedules (`/schedules`)

Desktop and phone; the same list, with rows of three lines on the phone and on narrow desktop
lists (name, description, then When · Last run · Next run · host; no host column). Every host the app is connected to contributes its schedules; the host filter narrows
to one. A group's header is the project's name, then the count ("casteo · 4"); groups sort A–Z,
rows by next run, paused and never-scheduled rows last; "No project" comes after every
project. While you search, a group shows only its matching rows and counts them.

### A1 Schedules

- **Change.** Changed — the Needs you section goes; each row shows the full name, wrapped,
  with its description under it; schedules are grouped under a header per
  project, sorted by next run within a group; a Search field (name, prompt, project) joins the host filter; each row
  shows When (cadence in words; a one-off reads "Once, Dec 22 09:00"), Last run (Succeeded,
  Failed, Needs you, Running, Never) and Next run; the Active badge and "Created …" leave Active
  rows (Paused keeps its badge); "Target gone" reads "Agent gone".
- **Edge cases.**
  - No schedules on any host → "No active schedules. Schedules run agents on a cadence." with
    See docs and New schedule, as today.
  - Search finds nothing → "No schedules match "zebra"." and Clear search.
  - Several runs of one schedule need you → Last run reads "Needs you · 3" and opens the newest
    one's agent; the rest are in the sidebar and in Runs.
  - An older run needs you, the newest succeeded, failed or is running → Last run still reads
    Needs you: what waits on you wins over any other outcome.
  - A heartbeat's run needs you, then a later heartbeat turn finishes normally → it clears; while
    the agent is still blocked, its next runs fail or stop on the prompt and it keeps Needs you.
  - The last run failed before its agent started → Last run reads Failed in red, the reason in
    full under it ("Daemon restarted before the scheduled run completed"); it opens that run in
    A2 and clears at the next run.
  - A run is going now → Last run reads Running; Next run keeps the following one.
  - Paused → Paused badge in place of Next run; Last run as usual.
  - A heartbeat whose agent is gone → "Agent gone" badge in place of Next run; it stays in its
    project's group, or under "No project" when the agent's folder is unknown. It stays on the
    Active tab.
  - A folder that is not a project → the group is named after the folder, and joins a project
    of the same name.
  - A row whose folder differs from its group's project folder (the folder most of the group's
    rows run in) → its folder after the description (`~/.local/share/fsh-routines/ledger`). A
    run opens a workspace in its folder, which makes the folder a project, so "is it a project"
    can't decide this.
  - No description → the name alone.
  - A cadence the app can't put in words → the expression as is, in mono (`*/7 9-17 * * 1-5`).
  - A schedule in another time zone than the device → "Mon 10:00 Warsaw"; the device's own
    zone is not printed.
  - A host on an older version → Last run shows the time only ("2h ago"), no outcome.
  - A host still connecting or failing → the banner above the list, as today ("home-mac: Still
    connecting", "home-mac: Could not load schedules"); its rows appear when it loads.
  - One host only → no host on the rows and no host filter.
  - A long name or description → wraps; nothing is cut.
  - Ended tab → the same groups; Last run, then Finished or Expired in place of Next run.
- **Permission.** `automation.manage` per host; a host that refuses it shows "home-mac: Could
  not load schedules".
- **Get here.** Sidebar footer → Schedules; phone: More → Schedules.

### A2 Runs (sheet)

- **Change.** Changed — opened from a row's Failed, it starts on that run's page; Back goes to
  the run list.
- **Edge cases.**
  - A run with no agent → its page shows the reason and no Open agent.
  - The run is no longer in the history → the sheet opens on the run list.
  - No runs yet → "No runs yet", as today.
- **Permission.** `automation.manage`
- **Get here.** A1 row menu → Runs, or a row's Failed.

### A3 Edit schedule (sheet)

- **Change.** Changed — a Description field under Name, optional, one sentence.
- **Edge cases.** As today.
- **Permission.** `automation.manage`
- **Get here.** A1 row, or New schedule.

## Implementation notes

- Description: an optional `description` on the stored schedule, on create and update, on the
  MCP `create_schedule`/`update_schedule` tools (their help asks for one sentence on what the
  schedule does, not how it runs) and the CLI. Protocol stays backward compatible.

- The row's Last run needs the last run's status on `ScheduleSummary`: an optional `lastRun`,
  the newest run without its `output` (protocol stays backward compatible; an old host shows
  Last run as the time only).
- A failed run whose agent never started has no workspace, so today it lives only in Needs you.
  After decision 1 it shows as Failed on its row until the next run; its attention record is resolved
  by the next run. Runs with an agent clear when you archive their workspace.
- A heartbeat run that ends with no prompt open and nothing flagged resolves every open
  attention on its schedule's runs, in the same store update that records it (`finishRun`); a
  plugin returning `null` doesn't count while the daemon saw a prompt open, and resolving at the
  claim would hide a prompt the agent is still blocked on. Archiving the heartbeat's agent, or
  finding it gone, resolves them too, also on a heartbeat that had already completed.
