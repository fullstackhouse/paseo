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

None open.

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
  After decision 1 it shows as Failed on its row until the next run; its attention record is resolved
  by the next run.
- `useScheduleAttention` (`hooks/use-schedules.ts`) has no callers; remove it with the section.
