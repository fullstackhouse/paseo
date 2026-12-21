# SPEC-015: Archive suggests what to do with an open PR

**Status**: Phases 1 and 2 implemented (#492, phase 2 PR); A1's stack line open
**Owner**: FSH · **Date**: 2026-12-21 · **Upstreamable**: no, Overview's Your move is FSH-only
**Builds on**: [SPEC-014](./SPEC-014-2026-12-21-overview-archive-uncommitted.md) Decision 3 (#490)

## TLDR

Since #490, Overview offers Archive on a done workspace even while its PR is open. Archive removes
the worktree and keeps the branch and the PR, so the PR can stay open with nobody watching it.
Your move's line names the open PR. Archive's confirmation lists the workspace's open PRs as a
checklist, each with Open; the agent closes the ticked ones and then archives the workspace.

## Problem Statement

An agent reports Done, its PR still open: maybe approved and green and never merged, maybe red
because the owner made the change by hand, maybe a draft nobody will finish. Your move says
"Ready to archive" and the owner archives. The PR stays open on GitHub; no workspace watches it,
no agent fixes its checks, and it shows up weeks later in someone's review queue. Today nothing
on the way to Archive mentions the PR: the row's line names only uncommitted changes and unpushed
commits, and the confirmation only what would be deleted.

## Design

Atlas in `.ai/prototypes/archive-open-pr/`, generated from the sections below.

### Mechanism

- **The PRs come from the app.** The host doesn't know PRs, so the checklist reads them from the
  app's state when Archive is pressed (`readWorkspaceOpenPullRequests`,
  `packages/app/src/workspace/archive-close-request.ts`): every open PR Overview lists, by
  Overview's rule (`derivePullRequests`): a plugin's Pull requests list wins (paseo-prs: branch,
  stack and linked PRs; an empty list means none), and the host's branch PR counts only without
  one. So a PR paseo-prs already shows merged is never offered. No host check, no protocol change.
  Single and bulk archive share it. Overview's Archive line still reads the host's branch PR, so
  the two can differ for one poll (phase 3, with A1-s9).
- **The dialog is the app's own.** `confirmDialog` is a native alert on iOS/Android and an OS
  dialog in Electron; neither holds checkboxes. With an open PR, archive opens an
  `AdaptiveModalSheet` instead (a modal on desktop, a bottom sheet on compact screens); without
  one, `confirmDialog` as today.
- **Closing is the agent's job.** Confirming with PRs ticked doesn't archive: the app sends the
  workspace's agent one message to close every ticked PR with `gh pr close <url>` (keep the
  branches, no comments), then, once all are closed, archive this workspace with
  `archive_workspace`; if one can't be closed it says so and doesn't archive. By URL, because a bare number
  resolves against gh's default repo, which in a fork clone is the upstream. `force: true` only
  when the confirmation listed warnings the owner accepted; otherwise the agent archives without
  force, so the host still blocks a risk that appeared meanwhile, and the agent reports it. No new
  daemon RPC. The agent is the one whose status card said Done, else the most recent unarchived
  agent, picked again after the owner answers. The message is queued behind a running turn, so a
  host before v0.18.2, which can't queue it, gets no checkboxes and an "update Paseo" line. A
  second confirm isn't sent again while the first is in hand: for a minute, and for as long as the
  agent's turn runs and the workspace is listed.

### Phases

1. **Done (#492):** the branch PR, on single-workspace archive (Overview, the header's git menu,
   the sidebar row's menu): A1's line and A4-s1, s2, s4, s5, s7.
2. **Done:** stacked and linked PRs from paseo-prs (A4-s3) and bulk archive from the sidebar
   (A4-s6).
3. **Open:** A1-s9, Your move's line for a stack ("PR #318 and 2 more open"). The line still names
   only the branch PR; the checklist lists the whole stack.

## Baseline

Paseo `fsh` at 581f00d73 (2026-12-21), after #490. Your move offers Archive on a done workspace
whatever git step is left, an open PR included (SPEC-014 Decision 3). The Archive row's line
(`archiveFacts`, `packages/app/src/panels/overview/model.ts`) names a merged PR, uncommitted
changes and unpushed commits; an open PR shows only in Pull requests. The header's git menu
offers Merge PR (squash, merge, rebase) and auto-merge when GitHub allows. No surface closes a PR.
Archive's confirmation (`packages/app/src/workspace/archive-warnings.ts`) shows when the host's
check warns (running agents, uncommitted files, a non-empty folder, plugin warnings) or, on a
single-workspace archive, when the branch PR is open: the app adds "PR #318 is open".

## Navigation

Unchanged. Overview is the first tab of the Explorer sidebar; Your move sits under Status. The
header's git menu and the sidebar's workspace menu keep their Archive.

## Flow

```mermaid
flowchart LR
  A1[A1 Ready to archive] -->|Archive| A4[A4 Archive confirmation]
  A4 -->|nothing ticked| X[Archived, PRs stay open]
  A4 -->|PRs ticked| G[Agent closes them, then archives]
```

## Decisions

1. **Archiving mentions any open PR** (Q1 → a, A1): draft, red, changes requested or approved.
   The PR's state decides what is offered; a ready-only or trouble-only rule would leave one kind
   of PR open unnoticed.
2. **Your move offers Archive and Archive & close PRs** (superseded by 4) (Q2 → owner's own option, A2). No Merge PR
   and no single Close PR: the owner merges or keeps a PR through Pull requests or the header, and
   archive is the move this row is for. Archive & close PRs closes every open PR of the workspace.
3. **A toast after archiving names PRs left open** (superseded by 4) (Q3 → c, A3), with Close PRs. The archive
   confirmation stays as it is, so no surface asks twice.
4. **The archive confirmation holds a checklist of open PRs, and the agent closes them** (owner's
   reply on A4, replacing 2 and 3). Your move keeps one Archive button; its line names the PR. The
   confirmation lists each open PR with Open (browser), so the owner can look before deciding;
   ticked PRs are closed by the workspace's agent, which then archives. No toast.

## Open questions

## A — Archive with an open PR

Desktop Explorer sidebar and the mobile workspace sheet alike. Your move shows Archive only on a
done workspace with nothing else waiting (SPEC-014, SPEC-007): an open "merge or request review"
ask outranks it, so the row never competes with an ask about the same PR. "The workspace's PRs"
are every open PR Overview lists for it: the branch PR, its stack and linked PRs.

Retired: A2 (Q3 → c, then Decision 4: the confirmation came back as A4 with a checklist), A3 (the
toast, dropped by Decision 4).

### A1 Ready to archive

- **Change.** Changed — with an open PR the line opens with it: "PR #318 open · checks failing".
  Archive stays the one button.
- **Edge cases.** A draft or changes requested → the line names the state ("PR #318 draft"). A
  stack → "PR #318 and 2 more open". Uncommitted files → the line also says "uncommitted changes
  are deleted on archive" and Review changes shows. After the owner ticks PRs and confirms → the
  row goes and In progress shows the agent "Closing 1 PR, then archiving"; the agent can't close
  one → it says so in its status card and doesn't archive, and the row returns. The PR merges
  elsewhere first → SPEC-014's merged row. Accepted limits: the agent archives through its
  `archive_workspace` tool, so that archive has no Undo toast; an agent without Paseo's
  orchestration tools can close the PR but not archive, and says so in its status.
- **Permission.** None: whoever sees the workspace can archive it, as in the header. The agent
  closes PRs with the host's GitHub login.
- **Get here.** Explorer → Overview, on a workspace whose status card says Done and whose PR is
  open.

### A4 Archive confirmation

- **Change.** Changed — the "PR #318 is open" line becomes a checklist. Under "Open pull
  requests" each PR is a row: checkbox (unticked), number, title, its
  facts and Open, which opens it in the browser. With PRs ticked, the confirm button reads "Close
  2 PRs, then archive" and a line says "Your agent closes them, then archives this workspace."
- **Edge cases.** Nothing ticked → Archive, as today: the PRs stay open. Uncommitted files too →
  the files line sits above the checklist. No agent in the workspace → the checkboxes are off and
  the line reads "No agent in this workspace to close them. Open them to close on GitHub." Bulk
  archive from the sidebar → "Archive N workspaces?", the warnings as "name: reasons" lines, then
  the PRs under each workspace's name in selection order; each workspace with PRs ticked gets its
  own agent message and the app leaves it out, the rest archive as bulk does (one Undo); a
  workspace without an agent can't be ticked. A stack or linked PRs → each its own row (`#319`,
  `paseo-prs#58` for another repository), closed by its own URL. A host too old to queue the
  message → no checkboxes, and a line asks to update Paseo there. The PR service has no state yet → no checklist; the archive doesn't wait
  for GitHub. Open doesn't close the dialog. Cancel leaves everything as it was. On GitLab the
  list, the numbers and the button say merge request, `!7` and MR. The agent's message waits for
  a running turn instead of interrupting it, and a second confirm isn't sent again while the
  first is in hand. Accepted limits: an agent-driven archive has no Undo toast, and an agent without
  Paseo's orchestration tools closes but doesn't archive, saying so in its status.
- **Permission.** None, as A1.
- **Get here.** Archive in Your move, the header's git menu or the sidebar's workspace menu, on a
  workspace with an open PR.
