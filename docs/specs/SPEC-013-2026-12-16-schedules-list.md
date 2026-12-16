# Spec: schedules list

Status: design (atlas stage 1, scope). Source: owner feedback on the Schedules screen,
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

None yet.

## Open questions

- **Q1. What happens to the Needs you section.** Jacek opens Schedules on Monday. Three runs of
  "Casteo main CI" and one of "Nightly session review" need him; all four are already in the
  sidebar under Ready to review.
  - **(a) Remove it; the row shows its last run (recommended).** Each schedule's row says how
    its last run ended: Needs you opens that run's agent, Failed opens the run. No Dismiss: a
    workspace leaves the sidebar when you archive it, as today. *Trade-off:* a run that needs you
    is no longer listed above everything else on this screen; the sidebar is where you see it.
  - **(b) Keep it, one row per schedule.** Runs of the same schedule fold into one row ("3 runs
    need you"). *Trade-off:* still a second list of what the sidebar shows, with its own Dismiss.
  - **(c) Keep it as it is.** One card per run, with Open and Dismiss. *Trade-off:* the duplication and the triple rows stay.
- **Q2. How schedules are grouped.** Jacek has 30 schedules on three hosts and looks for the
  casteo CI fixer.
  - **(a) By project (recommended).** A header per project, from the folder the schedule runs
    in; a heartbeat goes under its agent's project. Nothing to set up. *Trade-off:* two
    schedules that do related work in different folders land in different groups.
  - **(b) By host.** *Trade-off:* the host filter already does this, and a host says where a
    schedule runs, not what it is for.
  - **(c) A group you type per schedule.** A new Group field in the editor. *Trade-off:* a
    field to keep up; every existing schedule starts ungrouped.
- **Q3. Schedule names.** "Casteo main CI: auto-fix flakes and red main" sits under the casteo
  header.
  - **(a) Show names as written (recommended).** The header carries the project; names stay
    what you or the agent typed, so the editor and the sidebar match. *Trade-off:* some names
    repeat their project.
  - **(b) Drop a leading project word under its header.** "Main CI: auto-fix flakes and red
    main". *Trade-off:* the app rewrites names by guess; a name that starts with the project word
    for another reason gets cut.
- **Q4. How a row reads on desktop.** Jacek scans for what runs next and what failed.
  - **(a) One line with columns (recommended).** Name, When, Last run, Next run, host, menu;
    the columns line up down the page. *Trade-off:* the prompt-derived target line goes; the
    group header replaces it.
  - **(b) The current card, trimmed.** Name over a muted line (when · last run · next run).
    *Trade-off:* nothing lines up, so comparing next runs means reading each row.

## A — Schedules (`/schedules`)

Desktop and phone. On the phone the same list, with two-line rows.

### A1 Schedules

- **Change.** Changed — the Needs you section goes; schedules are grouped under a header per
  project, sorted by next run within a group; a Search field joins the host filter; each row
  shows When (cadence in words; a one-off reads "Once, Dec 22 09:00"), Last run (Succeeded,
  Failed, Needs you, Running, Never) and Next run; the Active badge and "Created …" leave Active
  rows (Paused keeps its badge).
- **Get here.** Sidebar footer → Schedules; phone: More → Schedules.

### A2 Runs (sheet)

- **Change.** Changed — opened from a row's Failed, it starts on that run's page; Back goes to
  the run list.
- **Get here.** A1 row menu → Runs, or a row's Failed.

### A3 Edit schedule (sheet)

- **Change.** Unchanged.
- **Get here.** A1 row, or New schedule.

## Implementation notes

- The row's Last run needs the last run's status on `ScheduleSummary`: an optional
  `lastRun: { status, error, agentId, workspaceId, needsYou }` (protocol stays backward
  compatible; an old host shows Last run as the time only).
- A failed run whose agent never started has no workspace, so today it lives only in Needs you.
  With Q1 (a) it shows as Failed on its row until the next run; its attention record is resolved
  by the next run.
- `useScheduleAttention` (`hooks/use-schedules.ts`) has no callers; remove it with the section.
