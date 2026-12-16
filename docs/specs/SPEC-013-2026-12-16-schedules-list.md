# Spec: schedules list

Status: design (atlas stage 2, edge cases). Stage 1 approved (A5). Source: owner feedback on the Schedules screen,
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
   host, menu. The phone keeps two-line rows.

## Open questions

- **Q5. Folders with the same name.** Jacek's casteo schedules run in `~/work/casteo`, and two
  digests run in `~/.local/share/fsh-routines/casteo`. Neither routines folder is a project.
  - **(a) One group per name (recommended).** Both folders read "casteo", so they share one
    group; the folder shows on hover over the name. *Trade-off:* two unrelated repos that happen
    to share a name are listed together.
  - **(b) One group per folder.** "casteo" and "fsh-routines/casteo" are separate groups.
    *Trade-off:* the casteo digests sit apart from the casteo fixers, under a name that only
    says where they live.

## A — Schedules (`/schedules`)

Desktop and phone; the same list, with two-line rows on the phone (name, then When · Last run ·
Next run). Every host the app is connected to contributes its schedules; the host filter narrows
to one. A group's header is the project's name, then the count ("casteo · 4"); groups sort A–Z,
rows by next run, paused and never-scheduled rows last.

### A1 Schedules

- **Change.** Changed — the Needs you section goes; schedules are grouped under a header per
  project, sorted by next run within a group; a Search field (name, prompt, project) joins the host filter; each row
  shows When (cadence in words; a one-off reads "Once, Dec 22 09:00"), Last run (Succeeded,
  Failed, Needs you, Running, Never) and Next run; the Active badge and "Created …" leave Active
  rows (Paused keeps its badge).
- **Edge cases.**
  - No schedules on any host → "No active schedules. Schedules run agents on a cadence." with
    See docs and New schedule, as today.
  - Search finds nothing → "No schedules match "flake"." and Clear search.
  - Several runs of one schedule need you → Last run reads "Needs you · 3" and opens the newest
    one's agent; the rest are in the sidebar and in Runs.
  - An older run needs you, the newest succeeded → Last run still reads Needs you: what waits on
    you wins over the newest outcome.
  - The last run failed before its agent started → Last run reads Failed in red, the reason on
    hover ("Daemon restarted before the scheduled run completed"); it opens that run in A2 and
    clears at the next run.
  - A run is going now → Last run reads Running; Next run keeps the following one.
  - Paused → Paused badge in place of Next run; Last run as usual.
  - A heartbeat whose agent is gone → "Agent gone" badge in place of Next run; it stays in its
    project's group, or under "No project" when the agent's folder is unknown.
  - A folder that is not a project → the group is named after the folder.
  - A cadence the app can't put in words → the expression as is, in mono (`*/7 9-17 * * 1-5`).
  - A schedule in another time zone than the device → "Mon 10:00 Warsaw"; the device's own
    zone is not printed.
  - A host on an older version → Last run shows the time only ("2h ago"), no outcome.
  - A host still connecting or failing → the banner above the list, as today ("home-mac: Still
    connecting", "home-mac: Could not load schedules"); its rows appear when it loads.
  - One host only → no host column and no host filter.
  - A long name → cut with "…", the full name on hover.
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

- **Change.** Unchanged.
- **Edge cases.** As today.
- **Permission.** `automation.manage`
- **Get here.** A1 row, or New schedule.

## Implementation notes

- The row's Last run needs the last run's status on `ScheduleSummary`: an optional
  `lastRun: { status, error, agentId, workspaceId, needsYou }` (protocol stays backward
  compatible; an old host shows Last run as the time only).
- A failed run whose agent never started has no workspace, so today it lives only in Needs you.
  After decision 1 it shows as Failed on its row until the next run; its attention record is resolved
  by the next run.
- `useScheduleAttention` (`hooks/use-schedules.ts`) has no callers; remove it with the section.
