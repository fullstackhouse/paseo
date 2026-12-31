# Agent lifecycle

How an agent is created, runs, becomes a subagent, gets archived, and disappears from the UI. The model spans the daemon (lifecycle, archive) and the client (tabs, the subagents track).

## States

```
initializing → idle → running → idle (or error → closed)
                 ↑        │
                 └────────┘  (agent completes a turn, awaits next prompt)
```

Each live agent in `AgentManager` carries a `lastStatus` of `initializing`, `idle`, `running`, or `error`. `closed` is the persisted, resumable state for an agent record that has no live provider runtime. State transitions persist to disk and stream to subscribed clients via WebSocket.

## Daemon restart recovery

Restart recovery is on by default. Disable `agents.resumeOnStartup` in host config or
Settings → Host → Daemon to stop resuming interrupted agents after graceful shutdown or a crash. The daemon
reopens the saved provider conversation and settings, then sends `Resume working.`. Customize
the prompt with `agents.resumePrompt` or the same settings page.
Disabling recovery consumes pending intent; enabling it later does not revive old work.

Agents recorded as running qualify, and so do idle agents whose background work (running
subagents, background shells, monitors) the stop killed: an orchestrator ends its turn to wait on
that work, so without this it would never hear it died. Every restart resume says the restart
may have stopped anything running in the background, lists what was known to be running (a shell
or monitor with its command), and leaves what to restart to the agent: some of it may have finished, and only
the agent knows what it still needs. The provider process dies with the daemon today;
[SPEC-016](specs/SPEC-016-2026-12-22-agents-survive-daemon-restart.md) has the reattach option that
was weighed and set aside. Other idle agents and initializing agents stay inactive. Archived agents
or workspaces, private helpers and Hub-owned executions retain their own lifecycle.
Explicit creation environment overrides are saved with the agent and reapplied when reopening.

Startup chooses candidates before anything else reads or repairs persisted running state, then
opens connections and resumes every candidate in the background. A provider that is slow to reopen
holds back only its own agent; a failed reopen is logged. Graceful shutdown records intent before
closing runtimes.

A scheduled run whose agent restart recovery resumes stays running across the restart, and ends when
the resumed turn does. The schedule service asks restart recovery's `willResume(agentId)`, which
answers from recovery's last decision, so order matters in `bootstrap.ts`. At shutdown,
`captureRunningAgents` marks the agents first, then `scheduleService.prepareForShutdown()` holds
those agents' runs, then the agents close; closing an agent ends its turn, which would otherwise
fail the run. At startup, `prepareStartup` picks the agents first, then `scheduleService.start()`
keeps their runs and fails the rest, then `resumePending` sends the prompts; an agent drops out
of `willResume` once its resume settles. A run whose agent isn't
resumed fails: at shutdown when closing its agent ends its turn, otherwise at startup as `Daemon
restarted before the scheduled run completed`. Like any failed run with an agent, it keeps its
workspace and moves it into the sidebar, so the agent stays reachable, from **Resume all** too.
A run whose agent ended its turn but still has active work (`AgentManager.hasActiveWork`) hasn't
ended: archiving its workspace would kill that work. Restart recovery resumes such an agent only for
work the stop killed, so a run that waited on nothing but a PR watch or another agent fails at the
restart and shows up in the sidebar.
Startup archives only the workspace of a run that had no agent yet. Don't archive a resumed run's
workspace at startup: recovery skips agents in archived workspaces.

Background work can't wait for shutdown to be recorded. Under systemd's default
`KillMode=control-group`, a crash or a SIGKILL, the provider process dies before the daemon
runs its shutdown step (or that step never runs), so its work is already gone from memory. Each
agent's record therefore keeps `liveWork`: new work is saved when it starts, and finished work
is dropped only 10 seconds after it ends (`LIVE_WORK_REMOVAL_GRACE_MS`). Startup treats any
`liveWork` still listed as killed. Work that finishes in the last 10 seconds before a stop is
resumed too; the agent decides from what each item left behind whether it still needs it.

This is best-effort continuation. A crash between saving intent and dispatching a prompt can lose
or repeat a continuation. Provider resume owns conversation restoration; there is no recovery retry
loop or exactly-once turn guarantee.

## Usage-limit resume

An agent whose turn fails on a usage or spend limit (`classifyAgentError` says `usage_limit`) is
marked with `limitWait` on its record and resumed with the same resume prompt once the limit lifts.
There is no setting. Code: `packages/server/src/server/agent/limit-resume/`.

- **One waiter per account.** Agents share a waiter when they run the same provider family and
  model under the same login environment (`HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, API keys and
  tokens, base URLs; hashed). The model is part of it because Claude's weekly limits can be per
  model. Two config dirs signed in to one account get two waiters, which costs one extra probe.
- **Probe, then the rest.** At the reset (plus a minute) the longest-waiting agent is resumed
  alone. If no limit refusal comes back within two minutes, or its turn completes, the others
  follow five seconds apart. A new refusal re-arms the waiter from the new reset instead, never
  sooner than five minutes, so a reset that already passed (clock skew, a limit lifted late)
  doesn't re-probe back to back.
- **Reset time.** Claude's `rate_limit_event` with status `rejected` gives it. Overage alone being
  rejected refuses nothing: accounts without extra usage always report it. Otherwise it is read
  from the error text: `resets Dec 7 at 2pm (Europe/Warsaw)`, or Codex's `try again at 3:05 PM` /
  `try again at Dec 5th, 2026 3:05 PM`. With none, or behind a spend cap, the account is probed
  every 30 minutes, so raising the cap is picked up without waiting for the plan window.
- **Early release.** Any turn that completes on the account starts a probe early (still no sooner
  than five minutes after the last refusal), so a raised spend cap is picked up quickly. It doesn't
  release everyone, because a turn accepted just before the limit hit can complete after it. Turns
  completing during a release leave the release alone.
- **A send that fails** (the agent can't load) keeps that agent's wait, moves it to the back of the
  line, and tries the account again in 30 minutes, for the probe and the release alike. It never
  moves on and drains the account. The resume never replaces a running turn: an agent someone
  started meanwhile is skipped, and its own turn marks it again if the limit refuses it.
- **Stop.** A turn you stop clears that agent's wait, so it is not resumed behind your back. A
  stopped probe says nothing about the limit; the account is tried again in 30 minutes.
- **Restarts.** `limitWait` survives restarts, and restart recovery leaves those agents alone.
  One still running at a graceful stop (resumed by hand) loses its wait and gets the restart
  resume instead; a new refusal marks it again. Background work the stop killed is recorded as
  `interruptedWork` for limit-waiting agents too, and their limit resume lists it under the
  prompt. Startup re-arms stored waits only when restart recovery is on; otherwise it drops them,
  so seeded dev homes never prompt copied agents. A dropped wait whose background work was killed
  is offered in **Resume all** instead.
- The agent stays on its provider. Paseo never switches harness or provider because of a limit.

## Runtime residency

An unarchived agent may be `closed` without being deleted or archived. Closing releases its provider
processes and subscriptions while retaining its Paseo identity, persistence handle, timeline,
workspace, labels, title, usage, attention, timestamps, and parent relationship. Opening or prompting
the agent runs through `ensureAgentLoaded()`, which resumes the durable provider session under the
same Paseo agent ID. Resume does not read provider history when the agent already has a timeline;
see [owned history](timeline-sync.md#owned-history).

Reload releases the old runtime before resuming its durable session: an idle provider process can
still own an exclusive writer. A close failure retains that runtime for cleanup and blocks the
replacement. Once closure succeeds, a failed resume leaves the durable agent closed and retryable.

Settled resumable runtimes (`idle` or `error`) without pending work are collected after one hour
without activity, checked once a minute. Collection releases the process and preserves the agent's
persisted record, error attention and details, timeline, relationships, and resumable provider
session. The next prompt resumes that session. Set `agents.idleRuntimeCleanup: false` in host
config to disable automatic collection. The host setting applies immediately; config-file edits apply
on reload. Disabling invalidates pending safety checks and close admission. A close already started
finishes. Re-enabling keeps the existing idle timestamps.

Foreground runs, permissions and responses, queued deliveries, lifecycle operations, and working
managed or native descendants prevent collection. Outstanding local or remote finish subscriptions
also protect their caller, including registration, recovery and notification dispatch acknowledgment.
A settled managed child can still own background work.

The daemon baseline always applies. An optional provider `canStopRuntime()` adds a veto: false,
errors and timeouts retain ownership, while true cannot override daemon blockers. Without a provider
check, the baseline decides collection after the same one-hour idle period. Once protected work
finishes, a fresh idle hour starts. There is no deadline that overrides a veto.

The `idle-runtime-cleanup/` module owns the clocks, eligibility policy and sweep lifetime.
AgentManager supplies captured runtime capabilities and owns atomic revalidation and shutdown.
Finish subscriptions expose caller protection through their public capability; the collector never
reads their watches or durable records.

The collector rechecks daemon state after asynchronous probes and event draining, in the existing
close/load lifecycle lane. A prompt admitted before closure prevents collection. A prompt arriving
after closure starts waits for release and resumes the saved session.

Provider checks follow the signals their runtimes expose:

- Claude uses its process-local background roster and pending completion notifications. A fresh
  process starts empty. CLI 2.1.292 or newer is known to support the roster; older binaries must
  demonstrate support by emitting one. Unknown versions stay resident until then.
- Codex queries background terminals for loaded threads, including native children, and protects
  pending provider requests. App servers without the terminal-list RPC stay resident.
- OpenCode checks active executions and descendants. V1 checks PTYs; v2 also checks shell and
  inbox inventories. The shared server remains leased while a session vetoes collection. V2 lets
  another session's execution veto only when releasing the lease would stop the server; the shared
  server stays up after its last lease goes.
- Pi checks streaming, compaction, pending replies, and adapter-owned operations. Known native
  subagent signals also protect their parent through the daemon's subagent store.
- OMP additionally requires `get_state.isSettled: true` and `hasPendingAsyncWork: false`.
  These protect jobs with unsuppressed completion delivery, pending deliveries, queued result
  injection, and admitted or scheduled continuations that can re-wake the session. Older OMP
  runtimes without either field stay resident. These signals are not an inventory of arbitrary
  processes.
- ACP checks adapter-owned foreground turns, permissions, buffered user messages, and running
  ACP terminals, including quiet terminals. Exited or failed-to-spawn terminal records do not
  prevent collection. This does not inspect processes launched internally by the provider.

These checks do not discover arbitrary detached processes or work hidden by third-party
extensions. A provider plugin adds its own veto through the [runtime safety contract](../public-docs/plugins/providers.md#permit-idle-runtime-cleanup).

A provider runtime can still die on its own — crash, OOM kill, host suspend. Work the agent parked
inside that process dies with it: Claude Code's background Bash shells, `Monitor` watches, and
workflows all live in the CLI process, and the completion notification that would have woken the
agent never arrives. A runtime that dies mid-turn is reported by whatever is draining its stream, but
between turns nothing is watching, so the agent sits at `idle` looking healthy while its background
work is gone. Report that exit as a turn failure so the agent lands in `error` with a timeline entry.
Claude and OMP report exits between turns. OMP relaunches from its session file on the next prompt;
the unfinished turn is lost.

### Cancellation

Provider interruption is idempotent at the `AgentSession` boundary. It resolves when the prior
foreground turn can no longer run, including when the provider reports that it is already idle. It
rejects only when the provider may still own the turn. Provider adapters translate native errors
into that contract; lifecycle callers do not interpret provider-specific errors.

After an acknowledged interrupt, the manager settles the captured run even when no terminal event
arrives or the run was still waiting for its provider turn id. The captured run token prevents an
older cancellation from settling a newer turn. If interruption is rejected or times out, the agent
keeps its active foreground turn and replacement, reload, rewind, and Stop report the failure.
Accepting new work after an ambiguous interruption would create a split-brain session.

## Relationships

Agents launch other agents through the agent-scoped `create_agent` MCP tool. Agent-scoped creation is always asynchronous. By default (`detached: false`), Paseo stamps `paseo.parent-agent-id` (and `paseo.parent-server-id` on remote hosts) pointing back at the caller. Pass `detached: true` to create an independent agent with no parent link, UI nesting, or archive cascade. Omit `workspaceId` to use the caller's workspace, or pass an existing workspace ID returned by `create_workspace`. Placement never changes parentage.

- **Subagents** — created attached (`detached: false`), appear in the creating agent's subagent track, and are archived with it.
- **Detached agents** — created with `detached: true` or detached later in the UI/CLI; they stand on their own, do not appear in a parent's subagent track, and are not archived with a parent.

Parent archive detaches a subagent instead of archiving it when either condition holds:

- The child belongs to another workspace.
- The child is currently open in an agent tab.

All other children archive with the parent. After the workspace layout hydrates, the client marks
every managed subagent present in its tabs with `paseo.open-agent-tab.<client-id>=true` through the
generic agent metadata update. This includes background and restored tabs; navigation does not own
the marker. Closing a tab sets that client's label to `false`. Any `true` client label keeps the child
open. Detach clears the parent and every open-tab label, and records the former parent in
`paseo.detached-from` (and `paseo.detached-from-server-id` for another host) so lineage survives. The surviving child therefore becomes a
normal root agent immediately, and closing its still-open tab archives it.

Agent-scoped workspace creation records the caller's workspace as `parentWorkspaceId`.
This is informational ancestry for future workspace grouping. It does not change placement,
visibility, status, or archive behavior. Archiving a parent workspace preserves its children's
records and parentage. Unscoped creation and existing workspaces have no parent; ancestry is
never inferred from directories, projects, or Git branches.

Runtime ownership is resolved from explicit workspace ID and caller context, never from `cwd`. Workspace creation is a separate operation with `local | worktree` isolation; agent creation reuses that workspace unless a new workspace is explicitly requested.

Setup belongs to the workspace, including combined workspace-plus-agent creation and the supported agent `worktree` request. Run setup through the workspace workflow before launching configured terminals or scripts. Setup output is read in the Setup panel from per-command snapshots; never produce setup chat timeline rows or concatenate command logs. Legacy agent `git`/`worktreeName` inputs and hidden MCP worktree placement are rejected with workspace-creation guidance. Existing wire schemas retain an empty combined-log string for parsing compatibility.

The parent pill and the subagents track show a relationship from inside one chat. The Explorer
[Lineage tab](explorer-sidebar.md#explorer-sidebar) shows it across workspaces.

Users can also detach an existing subagent from the subagents track. Detach is a manual lifecycle gesture, not an agent-facing MCP tool. It clears `paseo.parent-agent-id`, `paseo.parent-server-id`, and every `paseo.open-agent-tab.*` label, and eagerly deletes parent-bound subscriptions (`boundToParent: true`) while preserving explicit peer subscriptions (`subscribe_agent` or `create_agent({ detached: true, subscribe: true })`). It keeps the former parent only as `paseo.detached-from`. Detach does not stop, archive, move, or restart the agent.

Agent-scoped `create_agent` defaults `subscribe` to `true` when attached (`detached: false`) and `false` when `detached: true`; pass `subscribe` explicitly to override either default. `send_agent_prompt` never adds or removes subscriptions; it returns `subscribed: true | false` with guidance. Manage subscriptions explicitly with `subscribe_agent`, `unsubscribe_agent`, and `list_agent_subscriptions`.

Agent-originated messages and automatic notifications share a recipient-daemon delivery module. The daemon saves a queued message, then acknowledges it with a receipt, before provider dispatch. The module keeps one ordered queue per recipient, and the recipient reads its prompts in the order the daemon admitted them. Nothing overtakes an older queued message. A prompt takes its place when the daemon admits it, even while the provider is still starting an earlier turn, and a message stays in the queue until the turn that carries it starts. The turn has started when the agent manager acknowledges the run start; a turn that fails after that point is not delivered again.

Any sender picks `queue`, `steer`, or `interrupt` with `activeTurnBehavior`. Agent senders and finish notifications default to `steer` (falling back to `queue` on providers without `steerActiveTurn`); non-agent senders (app, CLI, plugins, Hub, top-level MCP) default to `interrupt` (or `steer` in composer settings). Each kind of prompt is released this way:

- **`queue`** waits for any running or starting turn (including compaction) to end on its own or fail, then delivers the queued prompts together. The daemon releases it when it observes the recipient settle; a two-second timer also retries. On an idle recipient, agent messages wait two quiet seconds (steady arrivals cannot hold that window open past ten seconds); a non-agent queued message skips that quiet window and starts a turn at once. A non-agent queued message is sent unwrapped when dispatched alone, and in a `kind="user-message"` envelope when it shares a prompt with other messages.
- **`steer`** from an agent sender enters the running turn without cutting it, carrying earlier agent-queued messages ahead of it while leaving human-queued items untouched in the queue. Finish notifications batch across the two-second quiet window before steering so parallel completions arrive together. If the provider cannot steer (`canSteer` is false, e.g., ACP agents) or rejects steering mid-turn without ending the turn, the daemon keeps the message queued until the turn ends rather than interrupting it.
- **`interrupt`** is dispatched at admission the same way, replacing the running turn and carrying earlier non-human-queued messages ahead of it.
- **A person's direct prompt** (`steer` or `interrupt` from app, CLI, plugins, Hub, or top-level MCP) runs immediately by itself and does **not** sweep queued messages. Queued messages stay intact in the queue track and dispatch once the turn settles, unless the queue is behind a staged provider switch (where the switch queues behind items meant for the current provider). When a non-command, non-resume direct human prompt succeeds on a held queue (after Stop or a refused start), it reopens the held queue so remaining queued items resume after the turn ends.
- **Stop** (the stop button, Escape, `cancel_agent`, a Hub interrupt) starts nothing. Messages admitted before the Stop are held, not dropped, including an interrupt whose turn had not started yet. Held items wait until reopened by a direct non-command prompt, a newly admitted message, or explicit Send now (`promote`). A queue step or dispatch decided before the Stop is void, and the queue is held again when the message that reopened it is withdrawn. A replacing prompt, a reload, and a rewind are not a Stop. Neither is `cancel_agent` on a recipient with no running or starting turn: it stops nothing, reports that it canceled no run, and a queued message keeps its quiet window.

The queued receipt carries the applied behavior and guidance text for the sender. The text comes from two facts known at admission: whether the recipient has a running turn, and whether its provider can steer (`AgentManager.canSteer`, which is true when the session offers `steerActiveTurn`). It does not wait for the outcome. Guidance for a message queued behind a running turn tells the sender to send a short `steer` or `interrupt` follow-up instead of resending, because an agent follow-up carries earlier agent-queued messages ahead of it. On non-steering providers, queued `steer` reports as `queue` and notes that `steer` waits until the turn ends. The MCP tool, the WebSocket `send_agent_message_response`, the CLI, and the connected-host path all relay this one text.

Older CLIs and connected hosts send an explicit `steer` for every default agent send. The daemon reads an agent sender's `steer` as `queue` unless the client advertises the `agent_active_turn_behaviors` capability. A new client talking to a daemon without `server_info.features.agentActiveTurnBehaviors` sends no behavior for `queue` and refuses a `steer`. A new client talking to a daemon without `server_info.features.nonAgentMessageQueue` refuses a non-agent `queue` before sending.

A command the provider accepts out of band is the one exception to admission order: it runs alone without ending the turn. A queued command runs ahead of older messages, and a `steer` or `interrupt` that runs this way takes no queued message along. A person's command leaves the queue where it is. A prompt is a command when it starts with a slash and a name that has no second slash, so `/compact` is one and `/tmp/build.log is stale` is plain text.

One provider prompt has one session mode. A batch released by a steer, an interrupt, or a person's prompt uses the latest explicit choice in it, the person's own first. Queued messages with conflicting choices keep separate ordered dispatches.

A provider switch can wait in the queue too (`agent.provider.switch.request` with
`activeTurnBehavior: "queue"`). The message carries the target provider and settings, shares a prompt
with nothing, and divides the queue: what is ahead of it goes to the current provider, and it and
what follows go to the target. A direct provider switch queues right behind any items queued for
the current provider so those items dispatch first. Promoting the switch cuts the running turn once the target is known to be usable. A chat
already on the target takes the message and its settings as a plain prompt. A switch that fails keeps
the message and holds the queue; the reason is in the daemon log.

The queue is saved in `$PASEO_HOME/paseo.db` ([data model](data-model.md#agent-message-queues)),
and a message is saved before its receipt is sent. Inline images are first saved as uploads, so the
queue holds references. An empty message is refused, and a recipient holds at most 100
messages.

A message is marked `dispatching` before the provider can receive it and removed when the provider
admits it. A dispatch that fails transiently (busy/non-steering turn, run-start timeout, mode/RPC
error, or rejected start) returns the batch to the queue rather than deleting it; non-busy failures
also hold the queue until the next prompt reopens it. Only pre-dispatch unresolvable payloads (such
as missing local attachments) or rejected out-of-band commands are discarded so they do not block later messages.

Shutdown does not send the queue. It waits only for dispatches already in flight, and everything
else stays saved, held messages included. Closing an idle runtime keeps the queue. Archiving or
deleting the agent clears it.

Bootstrap restores queues before restart recovery resumes agents, and before agent subscriptions,
change-request watches, and ingress start. A held queue stays held. Other queues are sent, after the
resume prompt for an agent that restart recovery resumes. A crash can leave a message marked
`dispatching`, so the daemon looks for it in the recipient's history: a message found there is
removed, and one not found, or whose history cannot be read, is sent again.

A client that retries a queued message with the same `messageId` is acknowledged again at once. The
completed send receipt is written after dispatch, and a different request under that `messageId`
conflicts. Completion waits cover queued admission within their original timeout and cancellation
scope, and return at permission checkpoints and when the queue is held.

Agent lifecycle subscriptions have their own daemon-owned lifetime in `$PASEO_HOME/paseo.db`
(`agent_subscriptions`, [data model](data-model.md#agent-subscriptions)). Subscriptions are durable
across turns and daemon restarts until explicitly removed via `unsubscribe_agent`, deleted on
detachment (when `boundToParent: true`), or cleared when the subscriber or target is archived or
deleted (or a remote host registration is removed). Unloading an idle runtime (`closeAgent`) keeps
subscriptions intact. On first start after upgrade, any legacy `$PASEO_HOME/finish-subscriptions.json`
is migrated into SQLite and renamed to `.migrated`.

Bootstrap restores subscriptions after repairing stale running records to `closed` and before opening
ingress. Restart reconciliation checks `lastNotifiedTurnId` so an already-reported settled turn does
not replay after a restart. A target chosen for restart recovery is observed after its resume is sent
so subscribers do not hear a transient `closed` state in between. Remote host loss follows the
[connected-host observation policy](connected-hosts.md#delegating-agents).

Settled `finished` notifications unify with `waitingOn`. A turn end emits `finished` only when the
target settles to `idle` with `waitingOn === 0` — meaning no active turn, no pending permissions, no
provider background work or pending wake-up, no active `change-request-watch` (or other
`countsAsRunning` daemon background work), no queued prompts, and no awaited targets with reachable
work. Heartbeats (`countsAsRunning: false`) do not hold settlement. A child watching a PR via
`subscribe_change_request` stays `waiting`, keeps its parent's `waitingOn` elevated, and notifies
subscribers once the watch clears and the child settles (or on error/permission/close).

Subscriptions count toward a subscriber's `waitingOn` only when the target can reach real root work
without cycling back through the subscriber, preventing idle subscriptions or mutual watches from
inflating `waitingOn`.

Loop and noise controls:

- A turn triggered solely by an `agent-notification` from subscriber `S` (with no other prompt
  batched or steered in) does not emit `finished` back to `S`.
- If a target already reported directly to a subscriber via `send_agent_prompt` during a turn and ran
  no further non-reporting tool calls afterward, the redundant `finished` notice is skipped while the
  durable subscription stays active. Errors, permission requests, and active closures are never
  suppressed.
- Error notifications include the failure detail from `turn_failed`.
- Archiving or deleting a target removes its subscriptions: self-initiated archive/delete by the
  subscriber is silent; archiving/deleting an already-idle target (no active turn, no `waitingOn`, no
  queued prompts) is silent; archiving/deleting an active, waiting, or queued target sends a `closed`
  notice to other subscribers. Independently of subscriptions, an unsubscribed sender whose queued
  `send_agent_prompt` is dropped by archive/delete still receives an undelivered-message receipt.

Permission requests are notification checkpoints, not the end of that subscription. The caller is notified again after a permission response when the child finishes, errors, or requests another permission.
The permission notification includes the normalized request plus the child and request IDs, so the caller can inspect it and respond without fetching agent status.
A watched child that closes before its finish event also notifies the caller so delegated work cannot disappear silently during archive or workspace teardown.

## Provider-managed child agents

Some providers can create their own child sessions inside one provider runtime. OMP's task tool reports these with `child_session` events; `AgentManager` imports the live provider handle, stamps `paseo.parent-agent-id`, and surfaces the result as a normal subagent in the parent's subagents track.

The provider still owns the underlying runtime. Paseo keeps an agent record so the child can be opened, tracked, archived, and cascaded with the parent, but prompts and history hydration route through the provider adapter for that native child handle.

## Background visibility

An agent is effectively background when it or its workspace is background:
`agent.background || workspace.background`. Background controls discovery only. Background agents
and the agents in background workspaces are ordinary durable agents: provider history, plugin
hooks, parentage, finish notifications to a caller, archive, and restart recovery keep their
normal behavior. Both flags are fixed at creation, except that `workspace.background.set` (FSH-only,
`workspaces.ref(id).setBackground()`, gated on `features.workspaceBackgroundSet`) moves an
existing workspace. Moving a workspace out of the background also clears `background` on its
agents: inside a background workspace that flag only repeats the workspace's, which a request
that created both set on each, so keeping it would leave the agents hidden in a visible workspace.
The RPC re-announces the workspace's agents, because agent lists filter on the owning workspace
and would otherwise miss the flip.

- **Agent.** `create_agent_request.background` marks the agent. Use it for helpers the user does
  not watch, such as a plugin's classifier in the user's open workspace. A background agent never
  raises attention, adds nothing to its workspace's status bucket or Last prompt time, and stays
  out of tabs, the parent's subagent track and agent lists in the app. A tab opened by id still
  works.
- **Workspace.** `workspace.background` hides the workspace from the sidebar unless **Show
  background** is on.
- **Inheritance.** When `background` is omitted, an agent created by a caller agent takes the
  caller's own `background`. A new workspace takes the caller's effective background. A request
  that creates its workspace applies `background` to both the agent and the workspace. Explicit
  true or false always wins.

`AgentDirectory` (`packages/server/src/server/agent/directory.ts`) owns visibility for lists.
Default workspace and agent lists, including History requests, exclude background work;
`includeBackground` includes it. Exact-ID operations bypass discovery filtering. The app
replicates inclusively and filters at each surface.

Sources without the `background_agents` hello capability get workspace-only visibility on
inclusive reads and subscriptions: agents in background workspaces, but no agent-level background
agents. Older apps replicate inclusively and auto-open a tab for every root agent, so a classifier
run would otherwise open a tab each turn. That visibility has its own directory sync generation.

Sequenced directories keep complete canonical collections. A filtered read must never replace
those collections with its subset. Inclusive and default observations have distinct cursor
scopes, so changing scope requires a fresh snapshot rather than reusing an incomplete cache.
Clients gate background workspaces and inclusive discovery on `features.backgroundWorkspaces`.
They gate a background agent placed in an existing workspace or under a caller on
`features.backgroundAgents`.

## Snoozed workspaces

Snooze is the user's "not now", and changes attention only. Background hides work from discovery;
a snoozed workspace stays listed, in the sidebar's **Snoozed** section, and its agents keep
running. `workspace.snooze.set` (FSH-only, `workspaces.ref(id).setSnoozed()`, gated on
`features.workspaceSnooze`) stores `snoozedAt` and an optional `snoozedUntil`, and clears the pin.

The daemon owns both halves so every client and plugin agrees:

- `broadcastAgentAttention` never notifies for a finished or failed turn in a snoozed workspace.
  A permission prompt follows the host's `snoozedPermission` setting (`wake` by default, `badge`,
  `silent`). `wake` clears the snooze before notifying, 1.5 s after the prompt and only if it is still
  open: plugins answer some prompts themselves (paseo-status allows its own `status_set`), and an
  answered prompt leaves the snooze alone. Awake workspaces notify at once. `badge` and `silent` stay quiet; the app
  counts blocked rows on the Snoozed header only for `badge`. Terminal attention is always quiet.
- A plugin can report that a workspace needs you (`workspace.attention.report`,
  `workspaces.ref(id).reportNeedsYou({ agentId })`, gated on `features.workspaceAttentionReport`).
  It follows the same setting as a permission prompt. Only the daemon knows when a turn ended
  quietly, so waking re-announces the named agent's finished turn when that agent is idle. A
  running agent announces its own turn when it ends. paseo-status reports a snoozed workspace
  whose work turns `waiting` or `done`, so "snooze until I wake it" also ends when a parent's
  delegated work comes back to you.
- A message from the human to one of its agents (`send_agent_message_request` without
  `sourceAgentId`, or voice) wakes it. Messages from agents, plugin sessions (paseo-asks and
  paseo-status nudges) and sessions attached through a Hub leave the snooze alone, and so does a
  request with `keepSnoozed` (the app's **Resume all** after a daemon restart).
- `setupWorkspaceSnoozeWaker` (`packages/server/src/server/workspace-snooze/`) clears timed snoozes
  when they end, including any that ended while the daemon was down. A snooze past its end counts
  as awake before the waker gets to it.
- A timed snooze can carry a `wakePrompt` (`features.workspaceSnoozeWakePrompt`; the
  **Continue work when it ends** toggle on the Snooze page). When the waker ends it, the prompt
  goes to the workspace's most recently active top-level agent as `<paseo-system>` context, steering a turn already in flight.
  Waking by hand or by a permission prompt drops it: you are back, so nothing needs resuming.

Plugins read `snoozedAt` on `PluginWorkspaceSnapshot` and leave snoozed work out of their counters.

### Private daemon helpers

Branch-name and commit-message generators still use private disposable internal runtimes.
`AgentManager` does not persist them or their provider sessions, excludes them from public
discovery and plugin hooks, and drops their timelines on archive. An archived helper retains
its exact-ID result briefly to cover completion before a waiter attaches. This internal
lifecycle is separate from public workspace visibility and is not a public creation option.

## Archive

Archive is a **soft delete**: the agent record stays on disk with `archivedAt` set, the runtime is closed, and the agent disappears from active lists. Archive is **global** — it lives on the server and propagates to every connected client.

Archive sets `archivedAt`, invokes the provider's native archive hook, and cascades to managed
children. The timeline and the provider children stay, so an archived chat reads them without its
provider; deleting the agent removes them.

`create_agent_request` can opt an agent into `autoArchive`. In that mode the daemon archives the agent after the first terminal turn event (`turn_completed`, `turn_failed`, or `turn_canceled`). When the agent owns an isolated workspace, auto-archive archives that workspace too; the managed worktree is removed when its final workspace reference is gone.

Archiving runs through `AgentManager.archiveAgent` (`packages/server/src/server/agent/agent-manager.ts`):

1. Snapshot the current session into the registry
2. Set `archivedAt` and normalize `lastStatus` away from `running`/`initializing`
3. Notify subscribers
4. Close the runtime (kills the process if still running)
5. **Resolve children** — detach cross-workspace and open-tab children; cascade-archive the rest recursively

Cascade is what keeps subagent fleets from outliving their orchestrator.

Workspace archive is a separate lifecycle. Archiving or removing a worktree can close a surviving
agent record without setting the agent's `archivedAt`, while its `workspaceId` still points at the
archived workspace. Agent navigation must not infer workspace lifecycle from `agent.archivedAt`
or mutate either lifecycle. The workspace route asks the daemon for authoritative recovery state;
only the route's explicit Unarchive, Restore or Recreate empty folder action changes the archived
workspace. Restore rebuilds a worktree from git: its saved branch, or a new branch of that name from
the base when git proves the branch is gone (no local branch, and origin reports none; a leftover
origin tracking ref doesn't count). A fetch that fails offline is not proof, so restore keeps the saved branch and shows
the error. When a plain folder is missing, the daemon offers Recreate empty folder as a separate
action, not as the recovery itself, because the folder may only be on a drive that isn't connected.
It is withheld when the folder's parent is missing too. Worktrees never get it: unarchiving one at
an empty folder would replace its branch and source repository with a plain folder.

Workspace archive is undoable from the archived toast, or with Cmd/Ctrl+Z, while the toast is up.
The daemon runs one archive lane per workspace, shared by every connection
(`packages/server/src/server/workspace-archive-operations.ts`):

| A request arrives while  | Result                                                    |
| ------------------------ | --------------------------------------------------------- |
| an archive runs: archive | joins the running archive                                 |
| an archive runs: undo    | aborts the archive, waits for it to settle, then restores |
| an undo runs: archive    | waits for the undo, then archives                         |
| an undo runs: undo       | joins the running undo                                    |

A request takes its place in the lane before its first `await`. Arrival order decides, so an undo
sent right behind its archive still cancels it.

An aborted archive stops at its next checkpoint and reports `canceled`; the undo unarchives only
the agents that archive itself archived. Deleting the worktree directory is the point of no
return: an undo after it recreates the worktree through workspace recovery. The client shows or
hides the row by the latest local intent, so a late remove or upsert from a superseded request
does not flip it back. Tabs and layout are purged only once the undo window closes with the
archive committed.

A workspace with no project owns its folder, `$PASEO_HOME/workspaces/<workspaceId>`, and archiving
it deletes that folder. An empty folder goes silently and Restore or Undo recreates it, always
before the record is unarchived: the reconciler archives an active managed workspace whose folder
is missing, so the other order would archive it again. A folder with any entry, including `.git`,
blocks a non-forced archive with `directory.not_empty`, and a forced archive deletes it
permanently. Restore brings back an empty folder, so a workspace that had become a git checkout
returns as a plain directory. Clients without `workspace_archive_warnings` skip the check and the
daemon removes the folder with `rmdir`, which refuses a non-empty one and leaves it on disk.

Archive replies once the records are archived (FSH). Removing the backing worktree
(`worktree.teardown` commands in place, `git worktree remove`, `rm`, `git worktree prune`) keeps
running inside the same archive operation, so an Undo still waits for it or cancels it before the
directory removal starts. Removals for one repository run in order
(`packages/server/src/utils/worktree-removal-queue.ts`). Only the MCP `archive_workspace` tool and
`paseo worktree archive` wait for it, because they report or promise the removal. Creating a
worktree at that path, and recovery inspect/restore, wait for the pending removal first. If the
daemon stops mid-removal, the directory stays behind an archived record, the same state a failed
teardown leaves: Unarchive adopts it, and archiving the workspace again removes it.

Auto-archive after a PR merge (`autoArchiveAfterMerge`) skips a workspace while any of its agents
has a run in flight, because workspace archive closes every agent in it. The skip is not retried:
the workspace stays until you archive it or its git snapshot changes again.

Opening an archived agent shows it without changing either archive state. While its workspace is
archived, the agent shows read-only (the sheet pane host, no composer) under a banner carrying the
recovery actions, so its conversation is readable before deciding to unarchive (FSH). Workspace
**Unarchive**, **Restore**, Undo, and reopening the directory recover the agents closed by that
workspace archive, including
after a daemon restart or after the toast expires. Agents archived individually beforehand stay
archived. A failed worktree recreation leaves the workspace and its agents archived for retry.
Each recovered agent runs the provider's native unarchive hook before interactive resume and
history hydration.

Archiving a workspace archives its agents and tags each one it took down with
`archivedWithWorkspaceId`. Unarchive, Restore and Recreate empty folder unarchive exactly those, so
the workspace comes back with the tabs it had. Agents archived on their own before the workspace,
and agents since moved elsewhere, stay archived. Unarchiving an agent clears the tag.

### Archive heads

The host keeps the latest archives in memory as two synced collections
(`packages/server/src/server/archive/`), so the app lists and searches them without a request:

| Collection          | Holds                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `workspace.archive` | The host's latest 100 archived workspaces and its latest 100 archived in the background, each with up to 50 titled agents |
| `agent.archive`     | The latest 100 archived agents of one workspace                                                                           |

Each head says whether it is `complete`. A search over a complete head is the whole answer. Past a
cut head, a typed search asks the host (`workspace.archive.list`, `fetch_agent_history`), and the end
of the list pages on from the head's last row. A workspace row carries the agent titles the host
matches on, so a local match and a host match agree. A typed search matches the heads on the
keystroke. With nothing typed, the heads answer like a host that replied at once, so Archived lands
its agents above its workspaces whichever head arrived first.

The heads rebuild only on changes that touch a row: a workspace or project mutation, an archived
agent that changed, or a changed title on an agent of an archived workspace. A streaming agent
writes its record on every turn; those writes must not read the heads, and `archive-heads.test.ts`
holds that.

The app holds every host's workspace head and the open workspace's agent head while it is in the
foreground. A reconnect resumes from the cursor and keeps the last head readable meanwhile. Hosts
without `server_info.features.archiveHeads` are asked on every search.

Opening an agent is a navigation choice, independent of whether its details are cached. The
layout retains that choice across reload while the panel fetches the agent from the daemon.
Once the daemon reports the agent active, its tab follows normal archive propagation again.
An empty active list cannot cancel an explicit agent selection. Agent-detail loading does
not own selection or release the explicit open.

Persisted resume, native restore, and both live and stored-only archive enter the same per-agent
lifecycle queue. Resume chooses its history or interactive purpose from the durable record after
entering that queue. Shutdown must finish before the manager releases runtime ownership; a failed
close retains the runtime for cleanup and blocks replacement through that close operation.

Authoritative timeline catch-up can use a runtime-only `history` resume purpose. The retained
history session contains only the read results and must release its provider process once replay
finishes. Codex reads the persisted thread and child histories on a temporary app-server and never
loads, resumes, or unarchives a native thread, including legacy records whose native archive failed.
ACP providers spawn the CLI, replay the session through `session/load`, and terminate the process
before returning. Interactive resume remains responsible for repairing a provider session archived
outside Paseo while its Paseo agent is active.

Provider session connection owns every process it spawns until the session is registered with
`AgentManager`. If initialization, persisted-session resume, or initial history hydration fails,
`connect()` must dispose that process before rethrowing; the manager cannot clean up a session it never
received.

## Tabs vs archive

These are two distinct concepts that used to be conflated:

| Concept                    | Scope      | Triggers                   |
| -------------------------- | ---------- | -------------------------- |
| **Tab** (workspace layout) | Per-client | User opens/closes a view   |
| **Archive** (lifecycle)    | Global     | Explicit lifecycle gesture |

Closing a tab on a **root agent** still archives — the tab is the agent's home, so closing it means "I'm done with this agent." A confirm dialog protects against archiving a running agent by accident.

Closing a tab on a **subagent** (any agent with `parentAgentId`) is **layout-only**. The app clears the current client's open-tab label before removing the tab. Another client's open tab remains protected. The agent stays unarchived and stays in its parent's track, so a later parent archive cascades to it when no client still has it open. The user can re-open the tab from the track at any time. Single and bulk tab close apply the same policy.

The asymmetry is intentional: a subagent's persistent relationship lives in the parent's track. Same-workspace subagents are not auto-opened as tabs; the user opens one from that track when needed. A cross-workspace subagent is also auto-opened as a tab in its own workspace so opening that workspace does not appear empty. It remains in the parent's track until it is actually detached.

## Workspace activity

Agent lifecycle status stays literal: a parent agent is `idle` when its own turn is idle, even if a child is running.

Workspace status is an aggregate activity signal computed **per `workspaceId`**. Ownership is never derived from `cwd` — many workspaces may share one directory, and same-`cwd` siblings do not clump under one status. Root agents and cross-workspace subagents contribute their normal state bucket to their own workspace. Same-workspace descendants contribute `running` to the nearest ancestor in that workspace; their non-running attention, permission, and error states stay in the parent's subagents track. This makes a cross-workspace subagent behave like a detached agent for workspace visibility and status without removing its parent relationship.

Running provider-native subagents contribute `running` to the workspace owned by their parent agent. Their completed, failed, and canceled states stay in the parent's subagents track.

Only the parent's current runtime makes a provider child running. A child's stored status is the last report about it, and that report can come from provider history or from a runtime an earlier daemon ran, so a stored `running` child does not make the workspace running or keep the parent's runtime alive. It counts again once the live session reports it running. Closing a runtime cancels the children that runtime reported running; children it never reported keep their stored status.

A finished or failed workspace can be marked unread after it has been reviewed. The daemon restores
attention on its newest eligible workspace-root agent, `error` for an agent whose lifecycle is
`error` and `finished` otherwise, without sending a new notification. Opening a workspace restores
its selected tab; attention on another agent remains unread until that agent is focused or the
workspace is explicitly marked read.

When an idle agent's background shells are the only thing holding `running`, the workspace descriptor sets `runningFromBackgroundWork` (FSH), so a client grouping by agent-reported status can file the workspace by the agent's report instead: a long-lived server the agent started shouldn't hide that it is waiting on you. A live Monitor watch (kind `monitor`), a running subagent, a running turn or a working terminal never set it; there only a report that the workspace needs you regroups it ([the rules](workspace-attention.md#the-rules)).

Attention is set by the agent finishing or failing and acknowledged by deliberate focus or
interaction with its chat, including repeat clicks in an already focused pane. A completion
arriving while focused stays unread until the next interaction; leaving does not acknowledge it.
A turn that ends while a provider-native subagent is still running sets no attention and sends no
notification: the agent is waiting on its own work, and Claude wakes it with the results. The wake
turn's finish is the one announced. If no wake turn starts within 5 s of the last subagent
settling, the held-back finish is announced then, for providers that don't wake the agent.
Background shells and `Monitor` watches don't hold a finish back, since they can run indefinitely.

### Quiet turns

An agent can answer an automated message that changes nothing with exactly `[no update]`
(`NO_UPDATE_REPLY`, FSH-only). The app folds that whole turn into one line, in every chat display,
and the previous answer stays the agent's last message for notifications, waits and parent agents.
The turn sends no notification.

`findQuietTurns` in `packages/protocol/src/quiet-turn.ts` is the only rule, and both the daemon and
the app use it. It reads nothing but the timeline, because a restarted daemon rebuilds chats from
provider history, which has no turn IDs, origins or flags of ours.

- **Automated** means a change-request update, a background task notification, a plugin message
  sent with `automated: true` (`features.quietTurns`), or a child agent's interim finish: one that
  left it with background work, so another notice follows. The finish notice carries `interim` on
  its marker and `metadata.interimFinish` on its row. A child's final finish, and any message a
  child writes, still needs a real answer. `origin` can't tell: paseo-asks sends both
  your button clicks and its own reminders. The daemon accepts the flag only from a plugin session,
  and keeps it in the `plugin-message` envelope so it survives a restart. Never set it on something
  a person did.
- **Ask changes** are matched by tool name (`ask_create`, `ask_update`, `ask_resolve`), the one part
  of the call every provider's history keeps. `ask_list` doesn't count.
- **A Claude subagent's report** that wakes the agent is kept as a `task_notification` row with
  `metadata.subagentTask`, live and on replay. The app draws no row for it, since the subagent
  track shows the report, but the rule needs it: without it the reply opens its own turn and can't
  fold.
- **The instruction** travels inside the envelope, so it reaches every provider. Background task
  notifications come from Claude Code itself, so their rule is in Claude's system prompt.
- **Unread state** is put back when the turn ends, because starting a prompted turn clears it. A
  quiet turn is announced normally when it took over a finish held back for subagents, or cleared an
  unread failure: nobody has heard about those.

Loading an agent's runtime is
neither, so resuming carries the stored attention and the stored last-activity time through
untouched. Forging either makes a background resume look like the user read a workspace and like the
agent worked in it just now, which rewrites the sidebar timestamp permanently — persisted
`updatedAt` is what workspace `statusEnteredAt` is re-derived from on the next daemon start.

The `failed` bucket follows unread `error` attention, not lifecycle status. An agent stays `error`
until its next turn starts, so reading the chat dismisses the red dot the same way it dismisses the
green one. For the same reason every new failure raises `error` attention, including a failed reload
that leaves the lifecycle at `error`, and replaces unread `finished` attention; otherwise the failed
agent would show the green dot or none. Subagents track marks are the exception: they follow the
child's lifecycle, because the track is where a failed child stays visible.

## The queue track

The queue track is the list above the composer of the messages the host holds for the open agent
(`packages/app/src/composer/queue/`). One list covers every sender, in the order the host sends
them: your queued prompts, agent messages, finish notifications, and change-request updates.

The host owns the [queue](#relationships). `packages/app/src/agent-queue/` reads it as the open
agent's `agent.queue` synced collection through `packages/app/src/sync/`, subscribed while the
agent's panel is visible. A hidden panel keeps its last rows and releases the subscription. When you
return or the host reconnects, the client sends its cursor and gets back only the rows added,
changed, or removed since. A queued message therefore survives a reload, is sent with
every client closed, and shows on every client that views the agent. Files upload to the host before
the message is queued, so any device can open a row's attachments.

Rows take these commands:

- **Send now** promotes the row as `interrupt` when your send behavior setting is `interrupt`, and as `steer` otherwise (including `queue`, where the row is already waiting and Send now should not cancel the turn).
- **Edit** is offered on your own messages only. It withdraws the row, then replaces the composer
  draft with its text and attachments, and stages the row's provider switch again. If the host
  already started sending the row, the draft stays as it is.
- **Cancel** withdraws the row.

A message you send directly (`steer` or `interrupt`) runs right away without sweeping the queue track;
queued rows stay visible in place and dispatch after the turn ends (unless held by Stop).

A message sent mid-turn with a staged provider switch is queued whatever the send behavior, and its
row names the target.

A row the host is `dispatching` takes no command. A held queue shows a paused notice. The notice
does not name Stop, because a refused turn start holds the queue too.

A host without `server_info.features.agentMessageQueue` has no queue track. The composer offers no
Queue action there, and a `queue` send behavior sends as `steer`, so it does not cut the running
turn.

## The subagents track

The track is a pill at the foot of an agent's pane (`packages/app/src/subagents/track.tsx`): a count you can read at a glance, and a panel behind it — a popover on wide screens, a sheet on compact ones — holding the rows. It floats over the transcript rather than sitting in a band above the composer, so the timeline scrolls underneath it; `packages/app/src/panels/agent-tracks.tsx` owns that placement, and the pill frame is shared with the task list in `packages/app/src/composer/tracks.tsx`.

The rows combine two kinds of children:

- **Paseo subagents** are full managed agents. Their membership rule (`packages/app/src/subagents/select.ts`) is:

```
parentAgentId === thisAgent.id  AND  !archivedAt
```

- **Provider subagents** are child executions owned by Claude, Codex, or OpenCode. They are not inserted into `AgentManager` as managed agents. Providers emit a separate descriptor and timeline stream through `agent.provider_subagents.*`; the client keeps that state outside the normal agent store and merges only the presentation rows into the track. A descriptor's optional `parentSubagentId` identifies its direct provider-subagent parent; an absent value identifies a direct child of the managed agent.

Rows list unfinished children first and finished ones after, each oldest-first (`compareSubagentRows` in `select.ts`), so the children still working stay at the top of a long session's list. "Finished" is the same test **Archive finished** uses.

Each row ends with the child's working time: finished runs (`workedMs`) plus the open one. `createdAt` to `updatedAt` is not a substitute, because a resumed child would count its idle time and a late presentation update would move the end. Claude's history carries no run boundaries, so a replay starts a run at each prompt and ends the one before it at the child's previous message; a child still open at the end of its history is closed at its last event. A Paseo agent whose record predates `workedMs` shows no time rather than a partial one.

Clicking either kind opens a workspace tab. On compact layouts it opens in a [sheet](explorer-sidebar.md#sheets) instead, replacing the subagents list in place (Back returns to the list); the sheet hides the composer and shows the agent's model and thinking as one line in its place (`PaneSubtitle`, the row provider subagents already use), and a Paseo subagent's sheet offers **Open as tab** (the full-screen glyph in the header) to get the composer back. A Paseo subagent tab is a normal interactive agent pane. A provider subagent tab is a read-only timeline pane with no composer, archive, detach, rewind, or fork actions. It shows its own direct children in a subagents track. Every subagent pane links back to its parent (`packages/app/src/subagents/parent/`): a pill above the composer when there is one, a parent box in the composer's place when there is not. Both panes use `AgentStreamView`, so message, reasoning, tool-call, and layout rendering stay identical.

Provider timelines use the same structural timeline item format but deliberately have a separate lifecycle and transport. A provider thread/session identifier is not a Paseo agent identifier, and closing its tab is always layout-only.

Provider descriptors may include one compact subtitle. The provider owns its contents and formatting; clients display and truncate it without interpreting provider-specific model, thinking, or usage fields.

### Claude provider subagents: the task protocol

Claude Code announces subagent lifecycle on the SDK stream (`task_started` / `task_updated` / `task_notification` / `task_progress`), and Paseo reads those announcements rather than reconstructing them from sidechain frames. The live source (`subagents/live-source.ts`) and the replay source (`subagents/replay-source.ts`) both translate into one observation vocabulary (`subagents/observation.ts`), so a fact is derived once for both paths instead of once per path. Gotchas that are not obvious from the SDK types:

- **Not every announced task belongs in the track.** Task subagents announce as `local_agent` and workflows as `local_workflow`; a backgrounded shell announces as `local_bash` with the same `tool_use_id` shape, and ambient housekeeping sets `skip_transcript`. The Claude provider normalizes a workflow to a generic provider-subagent descriptor titled `Workflow`, using Claude's summary as its description and timeline opener. Shared storage, protocol, and UI do not distinguish it from another provider subagent.
- **A task that was never declared gets no descriptor, by any route.** Filtered tasks still emit `task_notification`s carrying a `tool_use_id`, and still emit frames carrying `parent_tool_use_id`. Attributing either produces a descriptor with no identity and a defaulted `running` status — a nameless row that never finishes. Status, presentation updates, and sidechain frames all route through the declaration table.
- **Task ids are session-scoped, not turn-scoped.** Cancelling a turn must not clear the routing table: a backgrounded child settles after the interrupt and needs its descriptor to still exist. Cancellation instead terminalizes the declared children that were running in the foreground, and a later `task_notification` is free to correct that guess. Backgrounded children are identified by `is_backgrounded` on `task_started` (set at spawn; a resumed subagent is always background) or, when moved there later, on `task_updated.patch`.
- **A resumed task can be announced again with a new `tool_use_id`.** The first Task tool id remains the canonical descriptor and later ids are routing aliases for the same session-scoped task. The resumed prompt is added to that child timeline.
- **Effort is only reachable through hooks.** It appears nowhere on the message stream at any depth, and the level Paseo requests is not necessarily the level that runs — a model that does not support it is silently downgraded. A hook firing inside a subagent reports the active post-downgrade level next to its `agent_id`, which is the same id `task_started` calls `task_id`.
- **Backgrounded subagents emit no frames carrying `parent_tool_use_id` at all.** Everything keyed off that field sees nothing for one; they are visible only because the task protocol announces them.
- **Only `system/init` and `result` bracket a main-session turn.** Background subagents emit neither on the main stream, while their task frames, their own background jobs' `task_notification`, and `rate_limit_event` arrive with no `parent_tool_use_id`, the same shape as main-session work. `session_state_changed` stays `running` for as long as any background subagent lives (Claude Code 2.1.280), so it cannot open a turn; its `idle` can close one.
- **Nested ownership comes from the launching sidechain, not `spawn_depth` alone.** A sidechain's Agent or Bash tool call records the direct owner of that `tool_use_id`; the following `task_started` inherits it. This routes a grandchild descriptor and child-owned background notifications without relying on labels or flattening them into the managed parent.
- **On replay, `<session>/subagents/` holds every descendant beside the root.** Resolve the tree one proven generation at a time: the root transcript admits direct children, then each admitted sidechain transcript admits its children by `toolUseId`. `spawnDepth` orders candidates but does not establish ownership. Unresolved sidecars remain excluded as ambient or unrelated work.
- **Replay `totalTokens` is a context-size reading, not cumulative spend.** Claude Code finalizes a subagent by summing the _last_ assistant message's usage block and shipping that as `usage.total_tokens`. Summing per-entry usage instead multiplies the cached prefix by the turn count and reports a number several times larger than the live path.

Archived Paseo subagents disappear from the track, by design. To remove one from the track without closing its tab, use the **archive button** on the row — it opens a confirm dialog and archives the subagent on confirm. Provider-owned rows have no individual Paseo lifecycle controls.

The **Archive finished** row at the foot of the panel covers every finished row. It archives idle or errored managed Paseo subagents one at a time, and hides completed, failed, or canceled provider-owned rows in the current app session. Native sessions and timelines are untouched. Running and initializing children remain in the track. If a hidden provider child starts running again, the app brings it back to the track.

To keep the agent alive but remove it from the parent's track, use **detach**. The daemon clears the relationship lifecycle labels, emits the normal agent update, and every client reclassifies the agent from subagent to root/sibling from that updated snapshot.

## Why this shape

The decision was to **decouple "close tab" from "archive" only for subagents**, rather than universally:

- **Closing a tab on a root agent still archives** — preserves the existing UX users are trained on
- **Closing a tab on a subagent is layout-only** — fixes the lossy "click to read, close to dismiss view, lose the row" flow
- **Archive button on track rows** — gives subagents an explicit lifecycle gesture in their home surface
- **Detach button on track rows** — lets a subagent continue independently without killing its work
- **Cascade archive on parent** — keeps subagents from leaking when the parent is archived

We considered universal decoupling (no tab close ever archives, archive is always explicit) but rejected it: it changes a behavior root-agent users rely on.

## Limitations

### Subagent accumulation under long-lived parents

A parent that spawns many subagents will see the panel's list grow; the pill only counts them. Managed Paseo subagents can be archived individually or with **Archive finished**. That action hides finished provider-owned rows locally; this presentation state resets when the app restarts.

### Cross-client tab dismissal

Closing a subagent's tab on one client doesn't affect other clients' layouts. This is the expected behavior of decoupled tabs and is consistent with how layouts have always worked. Archive remains the global gesture for cross-client cleanup.

## Storage

```
$PASEO_HOME/agents/{cwd-with-dashes}/{agent-id}.json
```

`{cwd-with-dashes}` is derived from the agent's filesystem `cwd`. It is not the workspace id; agent storage stays cwd-keyed while workspace identity is the opaque workspace id.

Each agent is a single JSON file. Fields relevant to this doc:

| Field                                        | Type          | Meaning                                                                            |
| -------------------------------------------- | ------------- | ---------------------------------------------------------------------------------- |
| `id`                                         | `string`      | Stable identifier                                                                  |
| `archivedAt`                                 | `string?`     | Soft-delete timestamp (ISO 8601)                                                   |
| `labels["paseo.parent-agent-id"]`            | `string?`     | Parent agent ID, set automatically for agent-scoped creation and removed by detach |
| `labels["paseo.open-agent-tab.<client-id>"]` | `string?`     | `"true"` protects an open tab on that client; detach clears every matching label   |
| `lastStatus`                                 | `AgentStatus` | `initializing` / `idle` / `running` / `error` / `closed`                           |

See [`docs/data-model.md`](./data-model.md) for the full agent record.
