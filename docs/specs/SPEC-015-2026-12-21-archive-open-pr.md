# SPEC-015: Archive suggests what to do with an open PR

**Status**: Draft
**Owner**: FSH · **Date**: 2026-12-21 · **Upstreamable**: no, Overview's Your move is FSH-only
**Builds on**: [SPEC-014](./SPEC-014-2026-12-21-overview-archive-uncommitted.md) Decision 3 (#490)

## TLDR

Since #490, Overview offers Archive on a done workspace even while its PR is open. Archive removes
the worktree and keeps the branch and the PR, so the PR can stay open with nobody watching it.
Archive should name the open PR and offer to merge or close it first.

## Problem Statement

An agent reports Done, its PR still open: maybe approved and green and never merged, maybe red
because the owner made the change by hand, maybe a draft nobody will finish. Your move says
"Ready to archive" and the owner archives. The PR stays open on GitHub; no workspace watches it,
no agent fixes its checks, and it shows up weeks later in someone's review queue. Today nothing
on the way to Archive mentions the PR: the row's line names only uncommitted changes and unpushed
commits, and the confirmation only what would be deleted.

## Design

Atlas in `.ai/prototypes/archive-open-pr/`, generated from the sections below.

### Mechanism (proposal)

- **PR facts** come from what Overview already has: the branch PR's state, draft flag, checks and
  review decision (`pullRequestFacts`), and paseo-prs's list for linked or stacked PRs. Nothing new
  calls GitHub; the PR service owns polling (`docs/pr-service.md`).
- **Merge PR** in Your move is the header's merge action (`git/policy.ts`, `canMergePr`): same
  method, same enablement. It shows only where the header would enable it.
- **Close PR** is new: a daemon RPC that closes the branch PR (`gh pr close`, branch kept), gated
  on a `server_info.features` flag. Hosts without it show no Close PR.
- **The confirmation line** is a built-in archive check (`workspace.archive.inspect`,
  `packages/server/src/server/workspace-archive/internal/checks.ts`) that reads the PR service's
  cached state for the branch: a warning `pull_request.open` with the number and its facts. Every
  archive surface (header, sidebar, bulk, CLI) gets it.

## Baseline

Paseo `fsh` at 581f00d73 (2026-12-21), after #490. Your move offers Archive on a done workspace
whatever git step is left, an open PR included (SPEC-014 Decision 3). The Archive row's line
(`archiveFacts`, `packages/app/src/panels/overview/model.ts`) names a merged PR, uncommitted
changes and unpushed commits; an open PR shows only in Pull requests. The header's git menu
offers Merge PR (squash, merge, rebase) and auto-merge when GitHub allows. No surface closes a PR.
Archive's confirmation (`packages/app/src/workspace/archive-warnings.ts`) shows only when the
host's check warns: running agents, uncommitted files, a non-empty folder, plugin warnings.

## Navigation

Unchanged. Overview is the first tab of the Explorer sidebar; Your move sits under Status. The
header's git menu and the sidebar's workspace menu keep their Archive.

## Flow

```mermaid
flowchart LR
  A1[A1 Ready to archive] -->|Merge PR| A1
  A1 -->|Close PR| A1
  A1 -->|Archive| A2[A2 Archive confirmation]
  A2 -->|Archive| X[Archived, PR stays open]
```

## Decisions

## Open questions

- **Q1. When archiving mentions the PR.** The agent of "Show warranty badge on product page"
  reports Done. Its PR #318 is in one of three states.
  - **(a) Any open PR (recommended).** Draft, red, changes requested or approved: every open PR is
    named, and its state decides what is offered. *Trade-off:* a PR the owner means to leave open
    adds a line and a confirmation step to every archive.
  - **(b) Only a PR ready to merge.** Approved and green gets Merge PR; the rest archive silently.
    *Trade-off:* the red and draft PRs, the likeliest to be forgotten, get nothing.
  - **(c) Only a PR in trouble.** Red checks, changes requested or a draft get a line; a ready PR
    doesn't. *Trade-off:* the approved PR nobody merged stays open unnoticed.
- **Q2. What Your move offers.** The PR is open and the owner is about to archive.
  - **(a) Merge PR, Close PR, Archive (recommended).** Merge PR where the header would allow it,
    Close PR always (branch kept, reopenable), Archive leaves it open. *Trade-off:* Close PR is a
    new daemon RPC.
  - **(b) Merge PR and Archive.** Closing stays on GitHub through the PR row. *Trade-off:* the
    "done by hand" PR, the commonest leftover, needs a trip to GitHub.
  - **(c) Hand it to the agent.** One button sends the agent "Deliver PR #318" or "Close PR #318";
    Archive returns once it is done. *Trade-off:* a turn of agent time and tokens for a one-click
    move, and the owner waits for it.
- **Q3. Where it is said.** The owner archives from Your move, from the header's git menu, or from
  the sidebar.
  - **(a) Your move and the confirmation (recommended).** The row names the PR and offers the
    moves; the host's archive check adds "PR #318 stays open on GitHub", so every Archive asks.
    *Trade-off:* an archive from Your move asks once more about a PR its row already named.
  - **(b) Your move only.** *Trade-off:* the header, the sidebar and bulk archive stay silent.
  - **(c) After archiving.** A toast "PR #318 is still open" with Close PR. *Trade-off:* the
    toast is gone in seconds and the workspace with it; Merge PR needs the worktree's checks.

## A — Archive with an open PR

Desktop Explorer sidebar and the mobile workspace sheet alike. Your move shows Archive only on a
done workspace with nothing else waiting (SPEC-014, SPEC-007): an open "merge or request review"
ask outranks it, so the row never competes with an ask about the same PR. Merge PR and Close PR act
on the workspace branch's own PR; other open PRs (a stack, linked PRs) are named and open in
Pull requests.

### A1 Ready to archive

- **Change.** Changed — with an open PR the line opens with it: "PR #318 open · checks failing ·
  stays open after archive". Merge PR (filled) shows where the header would enable it; Close PR
  shows for any open PR. Archive stays, filled when Merge PR isn't offered.
- **Edge cases.** Approved and green → Merge PR is filled; pressed, the row reads "Merging PR
  #318…" and then "PR #318 merged", as SPEC-014's merged row. A draft → "PR #318 draft · stays
  open after archive"; no Merge PR. Uncommitted files → no Merge PR (the header refuses it too);
  the line also says "uncommitted changes are deleted on archive" and Review changes shows. Close
  PR pressed → "Closing PR #318…", then "PR #318 closed, branch kept"; it fails → "Couldn't close
  PR #318: GitHub says the PR is locked." under the row, and the buttons come back. A stack → "PR
  #318 and 2 more open"; Merge PR and Close PR act on #318 only. A host without Close PR → no
  Close PR.
- **Permission.** None: whoever sees the workspace can archive it, as in the header. Merge and
  close use the host's GitHub login; GitHub refusing it shows its message.
- **Get here.** Explorer → Overview, on a workspace whose status card says Done and whose PR is
  open.

### A2 Archive confirmation

- **Change.** Changed — the host's archive check lists an open PR: "PR #318 stays open on GitHub
  (checks failing)". The dialog now shows for an open PR alone, from every archive surface.
- **Edge cases.** An open PR and uncommitted files → both lines, files first. Bulk archive from
  the sidebar → "Archive 3 workspaces?" with "Show warranty badge on product page: PR #318 stays
  open on GitHub". The PR service has no state yet (just started, rate-limited) → no PR line; the
  archive doesn't wait for GitHub. Cancel leaves everything as it was.
- **Permission.** None, as A1.
- **Get here.** Archive in Your move, the header's git menu or the sidebar's workspace menu, on a
  workspace with an open PR.
