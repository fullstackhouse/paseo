# SPEC-014: Archive from Overview when leftover changes remain

**Status**: Draft
**Owner**: FSH · **Date**: 2026-12-21 · **Upstreamable**: no, Overview's Your move is FSH-only

## TLDR

A workspace whose agent says Done still shows no Archive in Overview when its worktree has
leftovers: uncommitted files give "Uncommitted changes · Commit or discard them to archive" with
only Review changes, and unpushed commits give no Your move at all. Overview offers Archive in
both cases. The existing confirmation lists uncommitted files before deleting them; unpushed
commits stay on the local branch, which archive keeps.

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
(`packages/app/src/workspace/archive-warnings.ts`) asks first when the host's check finds
uncommitted files, listing them. It removes the worktree (`git worktree remove`) and keeps the
local branch, so unpushed commits survive it.

## Navigation

Unchanged. Overview is the first tab of the Explorer sidebar; Your move sits under Status.

## Decisions

1. **Archive shows for any leftover git step** (Q1 → b, A1): Commit, Push or Create PR, once the
   work is done and nothing else waits on you. Archive keeps the local branch, so unpushed commits
   are not lost and the host needs no new warning; the row's line says they stay on the branch.
2. **Archive is the filled button** (Q2 → a, A2); Review changes sits beside it, only when there
   are uncommitted changes.

3. **Archive stays offered over an open PR** (A4): a Merge PR step is a leftover step like the
   others, and archive keeps the branch and the PR. Whether archiving should suggest delivering or
   closing the PR is a separate question, outside this spec.

## Open questions

## A — Overview, Your move

Desktop Explorer sidebar and the mobile workspace sheet alike. Archive here is the same action
as the header's Archive: it runs the host's archive check and asks first when something would be
lost. Archive never shows while an agent runs, an ask is open, or work is still in progress
(unchanged from SPEC-007).

### A1 Ready to archive

- **Change.** Changed — the Uncommitted changes row becomes Ready to archive with a filled
  Archive button and Review changes beside it; its line says what is left ("Uncommitted changes are
  deleted on archive", unpushed commits). No line counts: the workspace's diff stat is against
  the base branch, not the uncommitted diff; the confirmation gives the exact counts. It also shows when the git step is Push or Create PR, with Archive alone.
- **Edge cases.** Uncommitted files in a Paseo worktree → the line reads "Uncommitted changes
  are deleted on archive" and Archive asks first: 'Archive "Show warranty badge on product page"?'
  listing "3 uncommitted files will be permanently deleted (468 added lines)". Cancel leaves the
  row as it was. A folder Paseo didn't make (a regular checkout after a merge) → archive keeps it,
  so the line only says "uncommitted". Only unpushed commits → the line reads "2 commits not
  pushed, kept on branch warranty-badge" (counted against the base when the branch was never
  pushed or its remote branch is gone) and Archive goes straight through. The host check fails →
  the confirmation says "Couldn't check this workspace: …" and still lets the owner archive. While
  archiving, the row stays.
- **Permission.** None: whoever sees the workspace can archive it, as in the header.
- **Get here.** Explorer → Overview, on a workspace whose status card says Done (or whose PR
  merged).
