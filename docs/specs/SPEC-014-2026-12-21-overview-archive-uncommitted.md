# SPEC-014: Archive from Overview when leftover changes remain

**Status**: Draft
**Owner**: Jacek · **Date**: 2026-12-21 · **Upstreamable**: no, Overview's Your move is FSH-only

## TLDR

A workspace whose agent says Done still shows no Archive in Overview when its worktree has
uncommitted changes: Your move says "Uncommitted changes · Commit or discard them to archive"
and offers only Review changes. Overview offers Archive there too. The archive confirmation
that already exists lists what would be lost, so nothing is deleted without a second click.

## Problem Statement

The agent finished, its PR was closed unmerged because the owner made the change by hand, and
the agent reports "nothing left uncommitted". Overview still blocks Archive behind leftovers
(stray screenshots, generated files) and points at Changes. To archive, the owner has to find
Archive in the header's git menu or discard files one by one in Changes. The owner decides
whether leftovers matter; Overview's job is to say they exist and let them archive.

## Design

Atlas in `.ai/prototypes/overview-archive-uncommitted/`, generated from the sections below.

## Baseline

Paseo `fsh` at f5b1c22b6 (2026-12-21). `deriveYourMove` (`packages/app/src/panels/overview/model.ts`)
offers Archive once the work shipped (PR merged or status card Done) and the header's git step is
a sync step (Pull, Push, Update from base, Archive). With Commit as the git step it shows the
Uncommitted changes row (#257); with Create PR it shows nothing. Archive itself
(`packages/app/src/workspace/archive-warnings.ts`) asks first when the worktree has uncommitted
files or unpushed commits, listing them.

## Navigation

Unchanged. Overview is the first tab of the Explorer sidebar; Your move sits under Status.

## Decisions

## Open questions

- **Q1. Which done workspaces get Archive.** The agent's card says Done. Its worktree has
  2 commits that were never pushed (the git step is Create PR), not uncommitted files.
  - **(a) Only uncommitted changes (recommended).** Archive joins the Uncommitted changes
    row; a Create PR or Push step still shows no Your move, as today. *Trade-off:* a done
    workspace with unpushed commits stays quiet with no reason given.
  - **(b) Any leftover git step.** Commit, Push or Create PR: Overview offers Archive whenever
    the work is done and nothing else waits on you. *Trade-off:* the host's archive check names
    uncommitted files but not unpushed commits, so it needs a new warning first.
- **Q2. Which button leads on the row.** Both buttons sit on the row; one is filled.
  - **(a) Archive leads (recommended).** Archive filled, Review changes beside it as a plain
    button. The work is done, so archiving is the likely move. *Trade-off:* the destructive move
    is the prominent one; the confirmation is the guard.
  - **(b) Review changes leads.** Review changes filled, Archive as a plain button. *Trade-off:*
    the usual case, leftovers nobody needs, costs a look at the button row every time.

## A — Overview, Your move

Desktop Explorer sidebar and the mobile workspace sheet alike. Archive here is the same action
as the header's Archive: it runs the host's archive check and asks first when something would be
lost. Archive never shows while an agent runs, an ask is open, or work is still in progress
(unchanged from SPEC-007).

### A1 Ready to archive

- **Change.** Changed — the Uncommitted changes row becomes Ready to archive with an Archive
  button beside Review changes; its line says what is left (files and lines).
- **Edge cases.** Archive asks first: 'Archive "Show warranty badge on product page"?' listing
  "3 uncommitted files will be permanently deleted (468 added lines)". Cancel leaves the row as it was. The host check fails → the confirmation says
  "Couldn't check this workspace: …" and still lets the owner archive. While archiving the button
  reads "Archiving…" and the row stays.
- **Permission.** None: whoever sees the workspace can archive it, as in the header.
- **Get here.** Explorer → Overview, on a workspace whose status card says Done (or whose PR
  merged).
