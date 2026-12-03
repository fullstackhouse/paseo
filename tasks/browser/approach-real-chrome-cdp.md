# Approach: queue agents on the owner's real Chrome over its debugging port (#127, #133)

Verdict: **parked as a mechanism, kept as evidence.** Close both PRs once the index spec merges; everything worth
keeping is below. Back to the [index](README.md).

## Where it lives

- **#127** `docs(browser): specify shared control and prove Chrome passkey handoff`, branch
  `research-computer-browser-use-queue` → `fsh`. Open. Its own commits: `936de86bc` (Chrome host draft),
  `43acca140` (native desktop + attention specs), `a6576e16c` (isolated cross-provider proof harness), `c584f029b`
  (proof retries), `965872395` (Claude passkey proof, Codex waiver), `db293357a` (reconcile evidence). The branch is
  based on an old `fsh`, so `gh pr diff` shows ~750 unrelated files; use `git show <sha>` on those commits.
- Docs on that branch: `docs/refactors/2026-11-08-chrome-browser-host.md` (166 lines),
  `docs/refactors/2026-11-17-native-desktop-control.md` (210, see [native desktop](approach-native-desktop.md)),
  `docs/refactors/2026-11-17-mobile-attention-delivery.md` (108, see [attention](attention.md)).
- Proof code: `packages/server/src/server/browser-tools/chrome-proof/{harness.ts,live.ts,adapter.ts}` (343 + 454 +
  416 lines), not wired into the product.
- **#133** `feat(plugin): queue Chrome tasks with human handoff`, branch `feat/computer-control-plugin`, stacked on
  #127. One commit, `dbf2dc7ba`: `plugin-examples/computer-control/` (README, VERIFICATION, engine, browser backend,
  service, client UI; 2,631 lines, 35 tests).

## Design

```
remote Claude/Codex -> Paseo daemon -> selected Mac host registration -> core Chrome adapter
                    -> profile reservation -> shared Mac screen arbiter -> agent-browser 0.43.0 -> Chrome profile (CDP)
```

- **Backend:** [agent-browser](https://agent-browser.dev/cdp-mode) connects to the owner's running Chrome over CDP
  (Chrome's remote debugging, enabled at `chrome://inspect/#remote-debugging`, loopback only). It is a candidate
  that must be qualified: pin the version, check it keeps the profile and extensions, pins the tab, never starts a
  fresh browser, and can be drained. Killing the CLI or timing out a CDP call does not prove the browser work
  stopped.
- **Explicit target, no fallback.** Stable desktop ID + enrolled profile ID. Never fall back to another host,
  profile, the active tab, or a fresh browser.
- **Enrollment is local.** Off by default; created or widened only in the Mac UI; lists which daemons may use which
  profile. Needs `workspace.write` on the calling daemon _and_ the Mac's enrollment. The daemon stamps principal,
  workspace, agent and connection generation; tool arguments can't pick their own authority.
- **Agents can't approve themselves.** Continue, takeover and recovery are human-only paths.
- **No evaluate, task-owned tabs only, http(s) only.** No extension management, shell, vault or clipboard.

### Task lifecycle (one queue per Chrome profile)

- `queued` (FIFO, returns task ID and position at once) → `waiting_screen` (profile reserved, waiting for the shared
  screen) → `active` (every op checks epoch, grant, provenance, target) → `stopping` (close admission, drain) →
  `human_control` (no agent capture or input; Continue / Cancel with elapsed time) → terminal (`completed`,
  `cancelled`, `expired`, `interrupted`, `failed`). `recovery_required` when execution is uncertain: nothing moves
  until local recovery proves the executor is quiet.
- Lock order: Chrome profile first, then the Mac screen; release in reverse. A native task can't take a Chrome
  profile while it holds the screen (prevents circular waits). First release holds the screen for the whole real-
  Chrome task, human sign-in included, because focus behaviour is unqualified.
- One serialized operation lane per task (observations too). Deduplicate operation IDs before enqueue; revalidate
  profile, tab, epoch and snapshot generation at dispatch.
- **Human hold outlives the task.** It survives cancellation or archive of the task, disconnect, expiry and helper
  restart. Only an explicit human "return control" clears it. Otherwise the next agent starts typing while the owner
  is still in a password prompt.
- **Cancel acknowledges stopping, not done.** Disconnect, archive, revocation, lease expiry and timeouts all close
  admission; none proves drain. **Never replay an uncertain click or submit.** Restart → new epoch; old refs, leases
  and Continues are rejected; unfinished dispatch markers enter recovery.
- **Continue is not proof of sign-in.** After Continue the agent takes a fresh snapshot and checks. A failed sign-in
  opens a new attention revision. An exact retry of an accepted Continue returns the recorded result and never
  clears a newer hold.
- Finishing never closes the owner's tabs or signs out; a task may close only tabs it created.

### Records

Profile enrollment (IDs, permitted daemons; no paths or secrets in discovery), browser task (ID, caller, purpose,
owned tab IDs, queue sequence, state, revision, deadlines), profile lease (epoch, grant sequence, memory only),
screen reservation (points at the shared arbiter's), attention (reason, short instruction, safe site label; never
credentials, auth screenshots or full auth URLs), operation receipt (accepted / dispatched / completed / unknown;
same ID with different arguments rejected). Journal task metadata and pre-dispatch markers atomically; never
arguments, typed values, cookies, tokens or screenshots.

### Proposed RPCs (never built)

`browser.chrome.host.register`, `browser.chrome.task.{acquire,get,observe,execute,request_attention,finish,cancel,continue}`,
daemon→host `browser.chrome.host.{dispatch,cancel}` (cancel reply distinguishes "admission closed" from "executor
drained"). Feature gate `server_info.features.chromeBrowserHost`; no fallback to embedded tabs.

### The plugin (#133)

Same workflow as a trusted Paseo plugin with no core changes. Tools `control_request`, `control_act`,
`control_handoff`, `control_finish`; identity comes from Paseo's trusted tool context, not model-supplied IDs.
Queued agents end their turn and are woken when active. Each task gets its own pinned tab and never adopts existing
tabs. Journal in `$PASEO_HOME/plugin-data/computer-control`; user-wide lock at `~/.cache/paseo-computer-control-owner`.
Setup: install agent-browser 0.43.0, enable Chrome remote debugging, set path + port in the plugin's Setup screen.
Coordination is cooperative: an agent with other browser tools can bypass it.

## What was proven

- **2026-11-18, isolated fixture, both providers.** Claude `claude-opus-5-5` and Codex `gpt-6-astra`, agent-browser
  0.43.0, Chrome 157.0.8103.79, each through its own loopback Paseo daemon, one shared adapter admitting tasks in
  turn. Each agent opened the fixture, snapshotted, clicked, verified a fresh snapshot; the fixture recorded exactly
  one nonce per provider. Foreign source/agent requests, a competing owner and post-release requests were rejected
  without dispatch. Only one Mac was in saved connections, so **remote networking is unproven**.
- **2026-11-18, real profile, Claude + 1Password passkey.** Claude opened WebAuthn.io in the owner's normal Chrome,
  paused without capture while the human held control, the owner did a fresh 1Password passkey ceremony, pressed
  Continue, and a fresh snapshot showed the logged-in heading at `/profile`. The password manager's identity is
  human-confirmed, not inferred.
- **Codex: waived, not proven.** Codex's first live connection timed out waiting for Chrome's _new_ debugging
  approval prompt (Chrome asks again for each new debugger connection) and kept its recovery lock. After explicit
  recovery a Codex-only retry reached human control; the owner stopped there because Claude's result sufficed.
- **2026-11-19, #133 plugin, isolated daemon + Electron.** Two Claude Opus 5.5 agents in two workspaces: first
  clicked and verified, handed off; second stayed queued with no tab; Continue woke the first, which re-snapshotted
  and finished; then the second ran. Cancel kept the human hold; Return control released it and closed only that
  task's tab. Exactly two fixture clicks; Chrome left with only its original `about:blank`. The handoff was
  simulated (no credentials). 35 targeted tests (engine 19, backend 7, service 9). 32/32 broker and 7/7 transport
  tests on #127.
- **Android push baseline** (recorded with #127): see [attention](attention.md).

## Gotchas learned

- **Chrome re-asks for debugging approval on every new connection.** Unattended runs stall on it; that is what
  stalled the Codex proof.
- **Anything on the Mac that reaches the debugging port controls the whole browser**, every profile tab included.
  The queue is not a security boundary.
- **macOS Unix socket path limit.** agent-browser session sockets overflowed it; fixed by shortening session names to
  96-bit random suffixes.
- Recovery that works: finish the human step, close the test tab, dismiss pending prompts, disable remote debugging,
  stop the named agent-browser session; recovery succeeds only when the debugging port refuses connections and the
  executor process and socket are gone. Never delete a live lock; never kill arbitrary PIDs.
- Prototype limits: URL check and snapshot are separate commands, so there is no atomic origin boundary during
  navigation; the fixture harness's success flag proves execution, not cleanup.
- Process: the first #133 smoke run used the main Paseo instance; redo in an isolated `.dev/paseo-home` and never
  install test plugins into the main daemon.

## Why parked

Needs Chrome's remote debugging switched on (re-approval on every connection, whole-browser exposure on a local
port), and the contract drags in a native screen arbiter and phone escalation that make it hard to ship in steps.
The extension approach ([recommended](approach-chrome-extension.md)) gets the same real profile without a debugging
port.

## What carries over

Explicit host and profile choice with no fallback; one owner per tab; serialized ops with receipts; no replay of
uncertain actions; a human hold that outlives the agent's task; Continue is not proof of sign-in (re-observe);
attention records without secrets; human-only Continue/recovery paths. The WebAuthn.io + 1Password procedure in
`chrome-proof/live.ts` is the acceptance test to repeat for the extension.
