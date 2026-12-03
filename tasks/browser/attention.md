# Attention handoff: telling the owner an agent needs him

Cross-cutting: every approach ends with "the agent stops and a human must act". This file holds what was learned
about getting that to the owner, wherever he is. Back to the [index](README.md).

Sources: `docs/refactors/2026-11-17-mobile-attention-delivery.md` on branch `research-computer-browser-use-queue`
(#127); phase 4 of `docs/refactors/2026-11-22-mobile-browser-live-view.md` on `feat/browser-live-view-input` (#174).

## What exists

- FSH Android has Expo/Firebase push since fullstackhouse/paseo#119 (merged 2026-11-17).
- Desktop presence suppresses phone push: activity within 180 s selects one client, and viewing the target can
  suppress the notification entirely (`packages/server/src/server/agent-attention-policy.ts`). Plugin notifications
  go through the same policy (`websocket-server.ts`). So when the owner was just at the Mac, the phone stays quiet.
- Warm and cold notification taps are routed (`packages/app/src/notification-open/source.native.ts`, `model.ts`):
  waits for navigation readiness, dedupes taps, clears the launch response.
- Paseo asks and permissions already reach the phone. A browser handoff that is an ask or a permission request gets
  phone delivery without new push code.

## Observed

- **2026-11-18:** marker `A3-BG-20261117-230055Z` arrived while the phone app was backgrounded, and the tap opened the
  right conversation (owner-reported). Daemon 0.15.3, one live push subscription. The daemon log had no push entry in
  the expected window and later send entries named no task, so **send timing is unconfirmed**. Cold start,
  desktop-present behaviour and any browser handoff delivery are **not verified**. iOS (APNs) is untested.
- `adb force-stop` is not a normal cold start: Android may then hold pushes until the app is opened.

## Design (proposed, not built)

- **Explicit phone targeting for handoffs.** `delivery: "presence" | "presence_and_phone"` plus a structured
  `attentionRef` on the plugin notification request; gate `server_info.features.attentionPhonePush`. Off until the
  owner turns on handoff alerts. Ordinary completion notifications keep today's behaviour.
- **Attention identity:** `(serverId, executionHostId, taskId, attentionId, revision)`. The revision goes up for every
  new request, so a second login attempt can't consume the first one's Continue.
- **At most one automatic alert per revision.** Compare-and-insert the attempt record before calling Expo; a pending
  attempt found after restart is "unknown", never replayed automatically; a manual resend uses a new attempt ID.
- **Three distinct events:** send attempted (proves nothing about display), viewed (never resumes), Continue (owner
  submits task ID + expected revision; executor validates and resumes once; exact retry returns the recorded
  receipt).
- **Payloads carry no secrets:** workspace, host, short reason. No password, passkey material, full auth URL or auth
  screenshot.
- The card, not the push, is the source of truth: a failed or late push leaves the task visibly waiting.
- Live view's phase 4 adds a `browser_live` notification-open payload
  `{ serverId, agentId, browserId, reason: "browser_login" }` that opens the agent, then that tab.

## Acceptance matrix still to run

Phone backgrounded with no desktop present; app process absent (not force-stopped); desktop recently active
(default stays quiet, handoff policy pushes); phone foregrounded; duplicate tap; cancelled or superseded attention;
lost Continue response then retry; two devices pressing Continue; offline host, disabled permission, missing
subscription, muted plugin, failed send.
