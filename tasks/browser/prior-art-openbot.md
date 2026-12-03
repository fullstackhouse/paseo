# Prior art: OpenBot

[OpenBot](https://github.com/nightly-labs/openbot) is an Electron agent app with its own browser, a Chrome extension,
and computer use. **License: PolyForm Noncommercial 1.0.0** (`LICENSE:1`). We take ideas only; no code, no close
paraphrase of code. Everything below was read at commit `526becc3d853c291994f31ed46cdc12ebf694999` (2026-12-03).
Paths are relative to that repo. Back to the [index](README.md).

## Chrome extension

How OpenBot lets agents use a person's real Chrome (`client-browser-v1`).

- **It is for remote members, not the desktop agent.** A member shares tabs of their own Chrome with a server's
  agents (`docs/architecture/integrations.md:856-860`). The extension is just another account client of OpenBot's
  Team API. **There is no native messaging.** Commands arrive as `client-browser-command` events on the extension's
  session stream; results go back by `POST /v1/client-browser/result`; presence (`{sharing, tabs}`, ≤ 50 tabs) every
  30 s (`integrations.md:862-872`). Presence TTL 75 s, command timeout 120 s
  (`packages/contracts/src/team-protocol/client-browser-v1.ts:13-14`). The hub accepts a result only from the same
  member and session (`src/main/client-browser-hub.ts:48,58`).
- **Extension sign-in by number matching** (`docs/architecture/extension-sign-in.md`): PKCE start, a signed-in app
  (desktop, web or phone) shows 3 numbers, the person taps the right one; a wrong tap blocks the request. 5 min
  request life; rate-limited.
- **Who may reach a Chrome:** only a turn started by a message from a session that is sharing Chrome. App messages,
  routine runs and other agents never do (`integrations.md:873-883`). Tab IDs are
  `chrome:<member>:<chrome>:<tab>`.
- **Attach:** `chrome.debugger` (CDP 1.3) on demand to the tab in use; detach after 30 s idle (`ATTACH_IDLE_MS`,
  `apps/browser-extension/src/client-browser-executor.ts:12`). Page scripts run in one isolated world per tab
  (`Page.createIsolatedWorld`). Tabs an agent uses join a Chrome tab group "OpenBot" (`integrations.md:894-903`).
  Only the service worker can use `chrome.debugger`, so it owns the group, approvals and commands.
- **Per-site consent:** an origin not yet allowed gets a side-panel card: Allow once / Always for this site / Deny;
  with no panel open, a persistent Chrome notification and a "!" badge. The card waits 100 s; a command stops acting
  10 s before the host's 120 s limit, so the agent never hears "timeout" for an action that later runs
  (`client-browser-worker.ts:37-38`, `integrations.md:921-930`).
- **Always asks, no "Always" option:** typing into a password or `autocomplete="cc-*"` field; a field inside a frame
  or closed shadow root; a download (held via `chrome.downloads.onDeterminingFilename` for 30 s after an agent acts);
  click, key, navigate or open on a URL whose path matches `oauth|authori[sz]e` and has `client_id`
  (`client-browser-executor.ts:81,416,792`; `integrations.md:930-937`).
- **Tool set on a Chrome tab:** snapshot, screenshot, navigate, click, type, press, scroll, wait_for, close_tab.
  Refused: vault, secrets, takeover, uploads, `evaluate`, `run_script` (`src/backend/agent/client-browser-tools.ts`;
  `integrations.md:884-886`).
- **Dialogs:** never answered; every command except `close_tab` fails and the agent is told to ask the person
  (`integrations.md:913-918`).
- **Visible signal:** an in-page overlay "<agent> is using this tab" with a gliding cursor and click ripple, hidden
  during screenshots, fading 36 s after the last command (`client-browser-executor.ts:1013,1118`), plus Chrome's own
  debugging bar.

## Persistent profiles and moving sign-ins

- **Profile per agent, chosen in settings** (`docs/architecture/browser.md:510-526`): Shared
  (`persist:openbot-browser`, default); Only this agent (`persist:openbot-browser-agent-<sha256(agent id)[0:32]>`);
  or a named profile (`persist:openbot-browser-profile-<random>`, a `browser_profiles` row) that several agents share.
  A missing profile fails with `browserProfileMissing`, never falls back to Shared (`browser.md:534-537`). Names 1-60
  chars, ≤ 100 profiles, colour label on the tab (`src/main/browser-profile-service.ts`). `openPrivate` gives an
  in-memory partition for someone else's sign-in.
- Per-profile proxy (≤ 50; SOCKS5 auth via a loopback relay; no direct fallback; WebRTC non-proxied UDP disabled);
  proxy passwords encrypted with Electron `safeStorage` or an AES-256-GCM file key (`src/main/secret-storage-cipher.ts`).
  No app-level encryption of cookies: Chromium's own store.
- **Session cookies stretched to 30 days.** `SESSION_COOKIE_LIFETIME_SECONDS = 30 * 24 * 60 * 60`
  (`src/backend/browser-session-cookies.ts:1`; the brief's `src/main/` path is wrong). `onHeadersReceived` adds
  `Max-Age=2592000` to every `Set-Cookie` without an expiry, on persistent partitions only. We don't copy this: it
  overrides each site's session policy.
- **Local sign-in window → remote host** (`browser-sign-in-v1`, `docs/architecture/servers.md:1039-1077`). For a site
  that refuses sign-in from a data-centre IP, the agent calls `request_takeover` with `reason: "sign-in-blocked"`; the
  person's desktop opens `src/main/local-sign-in-window.ts` with a throwaway in-memory partition (sandboxed, cache
  off, downloads blocked). On Done it sends ≤ 150 cookies scoped to that site (dropping IP-bound Cloudflare `__cf*`,
  `cf_*`) plus ≤ 1000 localStorage pairs; the host imports them into the tab's partition and reloads. Values are
  never echoed or logged. Only per-site pushes; profiles never sync wholesale.

## Takeover and secrets

- **`request_takeover`** `{tabId, reason?}` (`src/backend/browser-tools.ts:431-441`): for unclear OAuth account
  choice, CAPTCHA, passkeys, payments. While a person holds the tab no agent tool touches it
  (`browser.md:629-635`).
- **`submit_secret`** (`browser-tools.ts:236-288`): `method: password|otp|authenticator`, `targets` (1-12 refs from a
  fresh snapshot), `digits`, `submission: click|enter|on_input`, `submitTarget`, `loginId?`. "Never pass a secret as an
  argument." The person approves one fill-and-submit to the shown origin. The secret arrives over typed IPC (or the
  `browser-secret-handoff` capability), is typed with CDP `Input.insertText`, and is added to a scrubber. During entry
  the host stops recording, blocks capture and inspection, rejects remote input and ends live-view streams; after
  submit it waits ≤ 5 s, empties the fields, scans the DOM for the value, and reloads with GET if it's still there
  (`browser.md:831-870`). Refused if another open tab is on the same site.
- **Password managers:** `list_logins` returns id, title, username, hasOneTimePassword (no secrets); `submit_secret`
  with `loginId` then fills without asking. 1Password is limited to a vault named "Shared with OpenBot"
  (`src/main/onepassword-connector-service.ts:31`); Bitwarden to a folder of that name, skipping reprompt items
  (`src/main/bitwarden-connector-service.ts:203-207`; `scripts/bitwarden-browser-smoke.ts`).
- **Deadlines:** answer limit 10 min (`src/backend/agent/attention-registry.ts:338`). If the provider has a tool
  deadline, the call returns `status: "waiting"` with "call submit_secret again now", and the next call re-attaches
  to the same card. Otherwise the turn ends and a late answer arrives as a user message ("I finished the browser
  takeover in tab X. Take a fresh snapshot and continue."). Asserted in `scripts/browser-takeover-deadline-e2e.ts`,
  which also checks the answer never contains the secret.
- Passkeys: on macOS the tab preload rejects platform-passkey `navigator.credentials.get` with `NotAllowedError` so
  sites fall back to passwords; hardware keys pass through (`src/preload/browser-page.ts:97-127`).

## Browser tool efficiency

- **`run_script`** (`browser.md:458-506`): JS helpers mirroring the action tools, each step through the same queue
  and access checks, one final snapshot. QuickJS WASM sandbox (not `node:vm`, because the backend holds the vault):
  64 MiB, 200 steps, 60 s default / 120 s max (`src/backend/browser-script.ts`). Benchmark: median input tokens 118k
  with `run_script`, 130k with a declarative `run_steps`, 198k with both in the catalog, so only `run_script` ships.
  Paseo can't adopt it as-is (it includes `evaluate`); the useful part is batching navigate / wait / snapshot.
- **`challenge` field** on snapshots: `cleared | checking | click-once | needs-user | blocked`, vendor, wait, `next`
  (`browser.md:214-246`). Measured (`bench:browser-tools`, Haiku, 5 runs, 2026-11-07, `browser.md:248-254`): on a check
  that needs a person, median 7 tool calls ($0.033) before, 2 ($0.016) with the field; on a self-passing check, 4
  calls / 129k tokens → 2 calls / 75k. OpenBot clicks a Turnstile/reCAPTCHA/hCaptcha checkbox once
  (`src/backend/browser-challenge.ts`); Paseo's constraint 5 says hand off instead. Routine runs never take over:
  `next` says to report it.
- **Cookie banners:** an isolated-world watcher clicks one visible "Reject all" / "Only necessary" for 15 s; never
  accepts; skips person-opened and secret tabs (`src/backend/browser-consent.ts`; `browser.md:200-212`).
- **Site memories:** memories can carry `site`; a snapshot carries up to 5 for the host and parents, once per host per
  turn, none in secret tabs (`browser.md:256-270`). Optional "Learn from my browsing" records labels (never values)
  while a person holds the tab: 80 steps per agent, 30 days (`src/backend/user-browsing-log.ts`).
- **Argument repair** (`browser.md:363-410`): rewrites common wrong forms (ref strings, snapshot lines, `tab_id`,
  wrapped calls); never for vault, secret or payment tools. Replaying 173 failed calls: 79 accepted before, 140 after.
- Smaller savers (`browser.md:312-361`): short settle wait, `open` returns a snapshot, schemas primed in the first
  result; 10 default tasks went from 97 to 84 calls.
- **Dialogs** (`browser.md:731-790`): a page's own `alert` is OK'd unless a person pressed something in the last 5 s;
  a dialog opened by the agent's action ends the action and the agent answers with `handle_dialog`.
- **Anti-bot hygiene** (`browser.md:133-175`): drop `Electron/` from the user agent (except accounts.google.com, which
  needs it), consistent UA client hints, never enable `Runtime.enable` (DataDome detects it). Relevant to Paseo's
  "some sites refuse embedded browsers".

## Teach a task

"Teach a task" in the composer menu (`browser-teach-v1`, `browser.md:294-310`): the agent's tab goes to the person,
who does the task while page loads and control presses are recorded (labels only, same rules as the browsing log; ≤
200 steps, ≤ 10 min, `src/backend/browser-host.ts:510-511`). On Save the client sends a user message asking the agent
to write a skill, with the steps attached as `recorded-task.txt`; the request is in the message because "an agent
does not obey a file". Nothing is stored on the host. Not on mobile.

## Computer use via cua-driver

- cua-driver is **MIT**: `native-runtime.lock.json:242-247` pins `trycua/cua` tag `cua-driver-rs-v0.69.1` with the
  licence and its checksum; `scripts/install-cua-driver.ts` fails the build on a mismatch; `NOTICE:74-83`.
- One long-lived `serve` daemon spawned by the app's main process, so macOS attributes Screen Recording and
  Accessibility to the app (`docs/architecture/computer-use.md:5-16`); each provider CLI gets a `cua-driver mcp
--socket` proxy to it, so one MCP entry serves every provider (`:36-50`). Socket in the per-user runtime dir, mode 0700. Kept only if both TCC grants exist; no prompt at startup.
- Own cursor and a rim on the target window (`:68-102`); `caffeinate` per call, released 600 s after the last
  (`:204-220`); servers use a separate Xvfb display (`:149-188`).
- **No lock between agents.** `scripts/cua-driver-lock.ts` pins artifacts; it isn't a mutex. The arbiter in
  [approach-native-desktop.md](approach-native-desktop.md) is still ours to design.

## Remote browser and phone

- Live view: CDP screencast over the existing remote-desktop tunnel; input returns as fractions of the frame through
  the same access checks; ≤ 4 sessions, unconnected TTL 60 s, bound to member and session
  (`src/main/browser-view-gateway.ts:65-66`; `browser.md:792-827`).
- **Browser egress** (`browser.md:606-620`): a server's profile can use a member's computer as its network exit, over
  a WebRTC data channel; the member's side resolves names and connects to public addresses only
  (`src/main/browser-egress-client.ts:126`). Answers "site refuses data-centre IPs" without moving cookies.
- **Sign-in relay** (`integrations.md:172-275`) is for OAuth of MCP servers and provider CLIs: the host starts the
  flow, the person's own browser signs in, the client catches the loopback callback and forwards only the query
  (single-use 128-bit `flowId`, 10 min TTL). This is the answer to "Sentry/Notion/Linear MCP sign-in stays on the Mac".
- Takeover cards show in the chat, the dynamic island and "Needs you", and on the phone (`docs/architecture/agents.md`).

## Contention

Each tab has an operation queue; `list_tabs` shows `otherChatWorking` (another chat used the tab in the last 2 min),
explicitly "a hint, not a lock" (`browser.md:118-126`). Hidden tabs freeze after 2 min idle and unload after 15
(`browser.md:637-650`).
