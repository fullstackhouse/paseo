# Workspace attention

Whether a workspace needs you, is working, is blocked on someone else, or is done. Plugins report facts; the app decides, in one function. Every surface reads that one result: the sidebar group, the dock badge, Overview's Your move and In progress, and the "no ask" check.

Before this, Paseo core and paseo-status each decided it, with different rules. paseo-status read paseo-asks' files from disk, counted only open asks, ignored snoozes, and published its own `workState` and row badge. Core folded that `workState` with Asks' items again. The two disagreed whenever an ask was in progress, a workspace was snoozed, or a working card aged out on a different clock. About 40 Overview and status PRs in three weeks each patched one rule.

## Who reports what

| Fact                                              | Reported by  | Field                                                 |
| ------------------------------------------------- | ------------ | ----------------------------------------------------- |
| Agent turns, permissions, errors, background work | core         | agent state                                           |
| Every agent's status card                         | paseo-status | `cards`                                               |
| The newest card, for the Status section           | paseo-status | `status`                                              |
| One chat's own card, for Overview opened from it  | paseo-status | `cards[].status`                                      |
| Open asks, with their agent                       | paseo-asks   | `needsYou`, `entries[].agentId`                       |
| Asks in progress                                  | paseo-asks   | `inProgress`                                          |
| Pull request state                                | core         | the host PR service ([Pull requests](#pull-requests)) |

A plugin never sends a verdict. `workState` and `needsYou` from a plugin that also sends facts are ignored, except `needsYou` on an item with `entries`, which means "these entries wait on you".

### Status cards

```ts
interface PluginWorkspaceAgentCard {
  agentId: string;
  state: "working" | "waiting_on_you" | "blocked" | "done";
  /** A turn started after the card was written: the human replied, or a child reported back. */
  answered?: boolean;
  updatedAt: number;
  /** The agent, its background work, or a descendant agent is live right now. */
  live?: boolean;
  /** When live work was last seen for this agent. */
  lastLiveAt?: number;
  /** Descendant agents live in other workspaces, for an idle agent with a waiting card. `<serverId>:<agentId>` for one on a connected host. */
  liveChildren?: string[];
}
```

paseo-status sends `answered`, `live` and `liveChildren` because only its server sees turn counts and descendants in other workspaces. Those are facts about one agent; what they mean for the workspace is decided in the app.

## The rules

`deriveWorkspaceAttention` in `packages/app/src/workspace-status/attention.ts`. In order:

1. A card **needs you** when it is `waiting_on_you` and not `answered`.
2. A card that needs you reads **blocked** instead when its agent has no open ask and either has an ask in progress or has `liveChildren`. Its asks or children say what it waits on; the card is out of date. Overview's Status shows such a card as Blocked (`deriveStatusCard`), with the asks under Waiting on and the children under the Tree's Blocked by, so it agrees with the sidebar.
3. A card that still needs you with no open ask and nothing in progress is **unrecorded** (`unrecordedWaits`). Each one is an attention item, so Your move shows one row per agent, named, and entering the workspace opens Overview. The card's item renders the row through its `EntryComponent` with the agent id as `entryId` (paseo-status: Sync asks).
4. A `working` card counts while `live`, or for 5 minutes after the later of `updatedAt` and `lastLiveAt`. `live` covers descendants on connected hosts: paseo-status asks those hosts when nothing on the card's own host backs it.
5. In-progress entries: stuck after 10 minutes unless their agent runs, its card is `live` or has `liveChildren`, live work exists, or they are watched (`workspace-status/moving.ts`). An agent idle while its child runs on another host holds its asks in progress, so its card is the only sign the work moves.
6. The workspace takes the most telling of: needs you, working, blocked, done. Done only when every card is done.

The sidebar reads it through `createReportedWorkLookup` (`workspace-status/reported-work.ts`), which re-runs when time alone changes a verdict (`nextAttentionChangeAt`): a working card's grace ends or an entry stops moving.

Live state still wins over all of this: a running agent, a permission prompt or a failure decides the sidebar group (`isStatusDecidedByReport`). An idle agent's background work gives way to the report by kind:

| What the idle agent left running                               | Reports that move the workspace out of Working |
| -------------------------------------------------------------- | ---------------------------------------------- |
| Background shells only, such as a dev server                   | all                                            |
| Work that will wake it: a PR watcher (`Monitor`), other agents | needs you                                      |

The second row lets only "needs you" through because you can act while the watcher runs, but Done or Blocked would hide that the agent isn't finished. **Move to** works in both.

`packages/app/e2e/browser/workspace-attention.spec.ts` runs these rules against the real paseo-status, paseo-asks and paseo-prs at pinned commits, with mock agents and a fake GitHub. Bump the pins in `e2e/support/helpers/attention-plugins.ts` when a plugin change should be covered.

## Pull requests

Plugins get pull request data from the daemon, not from `gh`: a one-shot `paseo.changeRequests.read`, or a `paseo.changeRequests.subscribe` that pushes changes. See [Pull request service](pr-service.md).

## Rollout

1. **Core:** `cards` and `entries[].agentId` in the plugin contract; `deriveWorkspaceAttention` replaces `foldReportedWork`, `foldInProgress`'s verdict and Overview's own checks; Your move renders unrecorded rows through the status item's `EntryComponent`. Items without `cards` keep their `workState` (`COMPAT(plugin-work-state)`).
2. **paseo-status:** send `cards`; stop reading asks files; delete `workspaceWorkState`, `summarize`, `unrecordedWaits`, the `status.summary` RPC and the row badge. The snooze wake keeps its own trigger (a card newer than the snooze that needs you or says done), since it runs on the server.
3. **Core:** `paseo.changeRequests.read` on the plugin server API, behind a `changeRequestsRead` feature flag.
4. **paseo-asks:** set `entries[].agentId`; read PR state through `changeRequests.read`.
5. **paseo-prs:** read linked and branch PR state through `changeRequests.read`.
