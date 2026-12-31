# SPEC-018: Workspaces shows where each one stands

**Status**: In review
**Date**: 2026-12-30, reworked 2026-12-31 · **Amends**: [SPEC-017](SPEC-017-2026-12-28-workspaces-bird-view.md), decision 8
(read-only); the list keeps decision 11

The Workspaces screen is a look at where every workspace stands. Today you have to work that out yourself: a row
gives a goal, a count, and fragments under You, Done, Now and Left, across the whole width of the window. The one
sentence that says it, which every agent writes in its status card, shows only in the details.

That sentence is also the most dependable thing there is. Every saved status card has it, and most are short
enough for a few lines on a card. Few agents list milestones, so a card can't lean on "4 of 7".

## Baseline

The app at `fsh` bbed4dd6f (2026-12-30): `packages/app/src/workspaces-screen` and
`packages/app/src/screens/workspaces-screen.tsx`. Each workspace is a card as wide as the window, with what it is on
the left (two fifths) and its plan on the right (three fifths).

## Navigation

Unchanged: Workspaces in the sidebar, More → Workspaces on the phone, "Open all workspaces" in ⌘K.

## Flow

```mermaid
flowchart LR
  A1[A1 Workspaces] -->|row or card| A2[A2 Workspace details]
  A2 -->|close| A1
```

## Decisions

1. **The screen is a look at where each workspace stands** (owner, 2026-12-31, A1). Answering is possible too, but the
   screen isn't built around it.
2. **The view is yours to pick: List or Board** (Q3 → owner, 2026-12-31). The list stays exactly as it was and stays the
   default. Each device remembers its pick.
3. **A card says it in the agent's own sentence** (Q1 → replaced, A1). It takes the place of the goal, Done, Now and Left,
   which stay in the details. No new data: the sentence is the status card's `summary`.
4. **Facts sit at the bottom of a card, each with its icon** (owner, 2026-12-31): date, count and age, then project and host.
5. **You answer in the details, not on the card** (proposed). They show the question with its buttons, drawn by the component
   Overview uses, in both views.
6. **The board needs about 860 px** (Q2 → replaced). Narrower windows and the phone show the list, without the switch.

## Open questions

None.

## A — Workspaces (`/workspaces`)

Desktop and phone. Groups, their order, sorting, filters and search stay as SPEC-017 has them.

### A1 Workspaces

- **Change.** Changed:
  - a View switch, List or Board, next to the filters;
  - the board has a column per status and a card per workspace, in the list's order;
  - a card has the name, the sentence that says where the work stands, and what it asks of you;
  - its last lines are the date, count and age, then the project and host, each with an icon;
  - the board has no Group by, because its columns are the statuses;
  - the list is unchanged.
- **Edge cases.**
  - The sentence is longer than six lines → it is cut with "…"; the details have all of it.
  - A status has no workspaces → its column stays, with "None", so the others don't move.
  - One column is longer than the window → the whole page scrolls, not the column.
  - Several questions wait → the first one and "+2 more".
  - It needs you but no ask says what for → no question line; the sentence says it.
  - No status card → "This agent hasn't said what it is doing." and Ask for status.
  - No milestones → no count.
  - The date has passed → "Dec 22 · overdue" in red.
  - You replied after the card was written → "may be out of date" in orange, after the age.
  - A host is offline → its cards are dimmed, as rows are.
  - One host → cards don't name it, as rows don't.
  - The window gets too narrow → the list shows; the board returns with the room.
- **Permission.** `workspace.read`, unchanged.
- **Get here.** Sidebar → Workspaces; phone: More → Workspaces.

### A2 Workspace details

- **Change.** Changed:
  - Your move shows the question with its buttons instead of its title alone;
  - the goal shows under the name, because a card doesn't have it;
  - over the board they cover the right-hand columns; beside the list they stay as today.
- **Edge cases.**
  - Several questions → the first one is open, the others are one line each and open on a press.
  - The host is offline → the question shows without buttons: "studio-mac is offline."
  - No goal → the name and where it runs, as today.
- **Permission.** `workspace.read` to see it; answering needs what it needs in Overview.
- **Get here.** Workspaces → a row or a card.
