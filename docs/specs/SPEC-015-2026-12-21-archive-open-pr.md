# SPEC-015: Archive suggests what to do with an open PR

**Status**: Draft
**Owner**: FSH · **Date**: 2026-12-21 · **Upstreamable**: no, Overview's Your move is FSH-only
**Builds on**: [SPEC-014](./SPEC-014-2026-12-21-overview-archive-uncommitted.md) Decision 3 (#490)

## TLDR

Since #490, Overview offers Archive on a done workspace even while its PR is open. Archive removes
the worktree and keeps the branch and the PR, so the PR can stay open with nobody watching it.
Your move names the open PR and offers Archive or Archive & close PRs; any other archive that
leaves a PR open ends with a toast offering to close it.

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
- **Archive & close PRs** closes the workspace's open PRs, then archives. Its PRs: the branch PR
  and the stacked PRs paseo-prs lists in the same repository; a linked PR in another repository is
  never closed. Closing is a new daemon RPC (`gh pr close`, branch kept, no comment) gated on a
  `server_info.features` flag; hosts without it show plain Archive. It closes by repository and
  number, so it works after the worktree is gone (the toast).
- **The toast** is client-side: after an archive from any app surface (Your move, header, sidebar,
  bulk), the app checks the PR facts it already had for the archived workspaces and, when PRs are
  left open, shows one toast with Close PRs. The archive confirmation is unchanged.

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
  A1[A1 Ready to archive] -->|Archive & close PRs| X[Archived, PRs closed]
  A1 -->|Archive| A3[A3 PRs left open toast]
  A3 -->|Close PRs| X
```

## Decisions

1. **Archiving mentions any open PR** (Q1 → a, A1): draft, red, changes requested or approved.
   The PR's state decides what is offered; a ready-only or trouble-only rule would leave one kind
   of PR open unnoticed.
2. **Your move offers Archive and Archive & close PRs** (Q2 → owner's own option, A2). No Merge PR
   and no single Close PR: the owner merges or keeps a PR through Pull requests or the header, and
   archive is the move this row is for. Archive & close PRs closes every open PR of the workspace.
3. **A toast after archiving names PRs left open** (Q3 → c, A3), with Close PRs. The archive
   confirmation stays as it is, so no surface asks twice.

## Open questions

## A — Archive with an open PR

Desktop Explorer sidebar and the mobile workspace sheet alike. Your move shows Archive only on a
done workspace with nothing else waiting (SPEC-014, SPEC-007): an open "merge or request review"
ask outranks it, so the row never competes with an ask about the same PR. "The workspace's PRs"
are its open branch PR and the stacked PRs in the same repository; a linked PR in another
repository is named but never closed.

Retired: A2 (Q3 → c: the archive confirmation stays as it is; the toast is A3).

### A1 Ready to archive

- **Change.** Changed — with an open PR the line opens with it: "PR #318 open · checks failing".
  A new button, Archive & close PRs, sits beside Archive. Archive stays filled.
- **Edge cases.** Approved and green, draft or changes requested → the same two buttons; the line
  names the state ("PR #318 draft"). Uncommitted files → the line also says "uncommitted changes
  are deleted on archive" and Review changes shows; Archive & close PRs asks the existing
  confirmation before closing anything. Archive & close PRs pressed → "Closing PR #318, then
  archiving…"; a close fails → "Couldn't close PR #318: GitHub says the PR is locked." under the
  row, nothing is archived, and the buttons come back. A stack → "PR #318 and 2 more open"; Archive
  & close PRs closes all three. A host without the close RPC → Archive alone. The PR merges
  elsewhere first → SPEC-014's merged row.
- **Permission.** None: whoever sees the workspace can archive it, as in the header. Closing uses
  the host's GitHub login; GitHub refusing it shows its message.
- **Get here.** Explorer → Overview, on a workspace whose status card says Done and whose PR is
  open.

### A3 PRs left open toast

- **Change.** New — after an archive that leaves the workspace's PRs open, a toast: "PR #318 is
  still open" with Close PRs and Open. It does not show after Archive & close PRs.
- **Edge cases.** Several PRs → "3 PRs still open" and Close PRs closes all of them. Bulk archive
  from the sidebar → one toast for every archived workspace: "2 archived workspaces left 3 PRs
  open". Close PRs pressed → "Closing 3 PRs…", then "3 PRs closed"; a close fails → "Couldn't close
  PR #319: GitHub says the PR is locked." with Open. The app had no PR facts yet → no toast. The
  toast stays 10 seconds, longer while hovered; dismissing it leaves the PRs open.
- **Permission.** None, as A1.
- **Get here.** Archive from Your move, the header's git menu or the sidebar's workspace menu, on a
  workspace with an open PR.
