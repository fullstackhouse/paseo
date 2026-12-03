# Approach: shared native Mac desktop control (#127's second spec)

Verdict: **parked; nothing built, nothing qualified.** Comes back only if agents need native apps, or browser work
needs the screen (a native passkey or OS dialog). Back to the [index](README.md).

Source: `docs/refactors/2026-11-17-native-desktop-control.md` on branch `research-computer-browser-use-queue` (#127),
commit `43acca140`. Prior art for the backend: [OpenBot's cua-driver use](prior-art-openbot.md#computer-use-via-cua-driver).

## Problem

Several workspaces can need the one physical screen. Separate tools or per-daemon queues can't stop one agent typing
into the window another agent just focused. Remote agents also need an executor on the Mac: connecting the Mac app
to a daemon does not make that daemon's plugins run on the Mac.

## Design

- **One arbiter per console session,** in a helper process managed by the desktop package, outside the renderer. A
  user-wide OS lock protects its control socket across production and dev Paseo instances regardless of
  `PASEO_HOME`. A second instance attaches or reports unavailable; it never starts a second controller. Owner-only
  IPC, stable desktop ID, random host epoch on start. All displays are one resource (keyboard focus is shared).
- **Backend:** [Peekaboo](https://github.com/openclaw/Peekaboo) v4.9.9 first; [Cua Driver](https://github.com/trycua/cua)
  v0.53.0 as the fallback if Peekaboo fails qualification. One adapter only. Peekaboo's operation locks don't reserve
  a multi-call task, and its wrapper termination is "process cleanup, not proof of desktop effects". Cua's session
  cleanup tracks admitted work, but aborting the async caller doesn't prove every gesture loop stops. Claude's native
  computer use needs an interactive session and holds its lock until session exit, so it can't serve a cross-harness
  queue.
- **Authority:** `workspace.write` plus a separate Mac-local enrollment (daemon + permitted app bundle IDs), off by
  default, created only in the Mac UI. Task bound to `(serverId, principalId, workspaceId, agentId,
registrationGeneration)`. TCC (Accessibility, Screen Recording) is granted to the real signed executor, never
  remotely.
- **Lifecycle:** the same states as the [Chrome host](approach-real-chrome-cdp.md#task-lifecycle-one-queue-per-chrome-profile)
  (`queued`, `active`, `stopping`, `human_control`, `recovery_required`, terminal). The screen-level human hold is
  persisted before takeover is acknowledged and survives task cancel/archive, disconnect, expiry and restart.
- **Proposed limits:** 20 queued tasks per screen; one outstanding task per agent per screen; 30-min task deadline;
  15-min attention deadline (then the task ends but the hold stays); 5 s heartbeat; 30 s lease; ops ≤ 30 s; typing ≤
  4,096 chars; gestures ≤ 5 s; one executing op and ≤ 8 pending per screen.
- **Ops (v1):** list permitted apps/windows, activate, capture that window (not the whole desktop), click, bounded
  type, keypress, scroll, bounded drag. No raw backend forwarding, shell, clipboard or paths. Coordinates are
  window-relative and invalid after move/resize/display change.
- **Errors:** `not_enrolled`, `not_authorized`, `host_unavailable`, `permission_required`, `queue_full`,
  `stale_lease`, `stale_snapshot`, `human_control`, `cancelled_before_dispatch`, `outcome_unknown`,
  `recovery_required`. A retryable transport error never means a mutation is safe to retry.
- **UI:** a persistent local indicator with owner, elapsed time, queue count, **Take control** / **Stop**, and an
  emergency shortcut outside React. States: Queued, Using Mac, Stopping, Needs you, Recovery required. A phone can't
  do Touch ID, unlock the screen or grant Accessibility.
- **Proposed RPCs:** `desktop.host.register`, `desktop.task.{acquire,get,observe,execute,request_attention,finish,cancel,continue}`,
  `desktop.host.{take_control,return_control,dispatch,cancel}`; gate `server_info.features.desktopControl`.

## Failure rules worth keeping

- Backend reports timeout but keeps running → recovery required; never retry or advance the queue.
- Renderer crash or a second Paseo window → the helper keeps authority; the new renderer observes, never creates a
  queue.
- Screen lock, user switch, TCC revoked → stop and report; never try to unlock or grant.
- Helper storage write fails → don't dispatch an unjournaled mutation.
- Acquiring the helper lock after a crash proves only the old helper exited, not that a detached bridge finished.
- Physical user input during a task: don't promise detection; explicit takeover is the supported boundary.

## Not done

No backend qualification, no TCC run, no cancellation-latency measurement. The qualification gate (cancel before
dispatch, during typing and drag, during blocked work; no late input after drain; held buttons and modifiers
released) was written but never run.
