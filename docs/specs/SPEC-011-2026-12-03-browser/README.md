# Browsers in Paseo: signed-in web tasks for agents

Status: spec only; nothing here is built. This directory is the one place to resume any browser work in Paseo. It
replaces `tasks/spec-signed-in-browser.md` and holds what PRs #127, #133, #168, #170 and #174 learned, so those can
close without losing it.

Files:

- [current.md](current.md): the Paseo browser on `fsh` today, with code paths and known limits.
- [approach-status-quo.md](approach-status-quo.md): Codex's Chrome skill and Claude in Chrome. Stopgap.
- [approach-real-chrome-cdp.md](approach-real-chrome-cdp.md): #127/#133, queueing agents on the real Chrome over
  its debugging port. Parked; holds the passkey proof.
- [approach-native-desktop.md](approach-native-desktop.md): #127's shared Mac screen arbiter. Parked, unbuilt.
- [approach-live-view.md](approach-live-view.md): #168/#170/#174, signing in from the phone through a live view of
  a Paseo tab. Close #174, park #168/#170.
- [approach-chrome-extension.md](approach-chrome-extension.md): a Paseo Chrome extension as a browser host.
  **Recommended.**
- [approach-agent-profiles.md](approach-agent-profiles.md): persistent agent-identity profiles. Later.
- [attention.md](attention.md): getting "an agent needs you" to the owner, phone included.
- [prior-art-openbot.md](prior-art-openbot.md): what OpenBot does, with file paths. Ideas only, no code.

## Problem catalog

Every browser problem agents or the owner have hit, with a concrete case.

1. **Logged-out sessions.** The Paseo browser is one Electron profile the owner never uses, so every site is signed
   out ([current.md](current.md)). Cases: create a Slack incoming webhook or change an app's scopes (api.slack.com,
   then an OAuth consent); raise a Hetzner limit only the Console offers (the work box's dedicated-core limit); read
   a dashboard with no API or MCP (Google Search Console screens, a client's admin panel, a bank or invoicing portal);
   competitor teardowns and trials that sign in to a vendor's app and walk its screens.
2. **Passkeys and embedded-browser refusals.** Passkeys don't work in Paseo's Electron tabs (tested for #168). Some
   sign-in pages, Google's among them, refuse embedded browsers. 1Password's Cmd+\\ autofill does work in a tab at
   the desk (2026-11-22), but there is no 1Password extension and no passkey path.
3. **The owner is on his phone, away from the Mac.** An agent hits a login or an approval; today it waits until he
   is back. The phone's browser pane shows "Browser is desktop-only". #174 tried signing in from the phone and found
   that a tap focuses nothing when the tab isn't on screen on the desktop, which is exactly this case.
4. **Remote hosts (work box, agent box).** Agents there run as agent identities (`fshagent`,
   `agent@fullstack.house`), never the owner. The Mac app registers its browser with every daemon it is connected
   to, so a work-box agent can open a tab on the Mac, but it's signed out. MCP servers whose sign-in opens a browser
   (Sentry, Notion, Linear) "stay on the Mac" when added on the work box.
5. **Schedules running unattended.** Nightly or hourly runs that read a signed-in page with nobody watching. The Mac
   may be asleep; a login, CAPTCHA or consent screen needs a human who isn't there. Chrome's debugging port re-asks
   for approval on every new connection, which stalled the #127 Codex run.
6. **Queueing and contention.** Several agents in several workspaces want the one signed-in Chrome profile, or the
   one Mac screen and keyboard focus. Today two agents in a workspace can drive the same tab; nothing serializes
   them. #127/#133 built a FIFO queue per profile with a human hold; #127 specified a screen arbiter.
7. **Credentials reaching the model.** A password typed by a tool call, a code read off a screenshot, a cookie read by
   `browser_evaluate`, a secret in a log or transcript. #174 found secrets leaking through the desktop log's console
   spy, the daemon's `payloadBytes` trace, and the undo stack.
8. **Attention and notification handoff.** The agent needs the owner; the owner must hear about it, on the right
   device, once, and his answer must reach the right attempt. Desktop presence suppresses phone push today
   ([attention.md](attention.md)).
9. **Reliability of the built-in browser itself.** `browser_new_tab` timed out in 38 of 120 calls in a workspace not
   open on the desktop (fixed, #173); tabs break after a desktop reload (#177, open); a timed-out new tab is
   orphaned (#179, open); a timed-out command may still run on the desktop.

## Constraints

1. **Credentials never reach the model.** No password, card number, one-time code or passkey goes through a tool
   argument, a tool result, a screenshot the agent receives, a log or the transcript. The human types them, or a
   password manager fills them in a surface the model can't read.
2. **Signed-in means acting as someone.** Driving the owner's Chrome acts as the owner. A remote host that only holds
   agent identities must not get that by default.
3. **The owner stays in charge of what is reachable.** Per site, not per tab or per call. Some actions always ask:
   typing into password or card fields, downloads, OAuth "authorize" pages, payments.
4. **No arbitrary script.** `browser_evaluate` on a signed-in page can read every cookie-backed API. The signed-in
   tool set has no evaluate.
5. **Unattended runs fail fast.** A schedule that meets a login, a CAPTCHA or an always-ask action stops with an ask
   and a clear reason. It never waits for hours and never tries to get past it.
6. **One agent per tab at a time,** and an action whose outcome is unknown (a click that timed out) is never
   replayed.
7. **The owner can see and stop it.** Tabs the agent touches are marked, and one click takes them back.
8. **Continue is not proof.** After the human step the agent looks at the page again before it goes on.

## Approaches at a glance

- **Status quo** (Codex's Chrome skill, Claude in Chrome): works on the Mac today; one provider each, Mac-only,
  outside Paseo's asks and phone. Keep as stopgap.
- **Real Chrome over CDP** (#127, #133): proven with Claude + 1Password passkey; needs Chrome's remote debugging
  (re-approval per connection, whole-browser exposure). Parked.
- **Native desktop arbiter** (#127): written, never qualified. Parked.
- **Phone live view of a Paseo tab** (#168, #170, #174): streaming works; signing in inside Electron is the wrong
  place and the away-from-Mac case is broken. Close #174, park #168/#170.
- **Paseo Chrome extension** (OpenBot's first approach): real profile without a debugging port, Paseo's routing,
  asks and phone. Recommended.
- **Agent-identity profiles** (OpenBot's second approach): the only route for unattended runs on a host with no Mac.
  Later.

## Recommendation

Build the [Paseo Chrome extension](approach-chrome-extension.md): it registers the owner's real Chrome as a browser
host, with per-site consent, always-ask for secrets and authorizations, no evaluate, and a request-human pause
answered from desktop or phone. Keep Codex's Chrome skill as the stopgap until it ships. Persistent agent-identity
profiles wait for a real unattended need.

## Phases

0. **Stopgap, written down.** Check whether Claude in Chrome works for Paseo-started Claude agents on the Mac and
   document "signed-in task → Codex or Claude in Chrome" in the browser docs. No code.
1. **Read-only Chrome host.** The extension, its connection to the desktop app, registration as a browser host, the
   Paseo tab group, snapshot / screenshot / navigate / wait_for / close_tab, and per-site Allow once / Always / Deny.
   Offered to the Mac's own daemon only. Done when an agent reads a signed-in Hetzner Console page and the owner sees
   the tab in the Paseo group.
2. **Acting, with always-ask.** click / type / press / scroll, multi-step calls, password-field refusal, always-ask
   for downloads, OAuth authorize and payment pages as Paseo permissions, one owner per tab, no replay of uncertain
   clicks. Done when the Slack webhook task runs end to end with one approval tapped on the phone.
3. **Human handoff.** `browser_request_human` with an ask (Continue / Cancel), bot-check detection, and a fresh
   snapshot after Continue. Schedules fail fast with an ask. Done when an agent stops at a logged-out page, the owner
   signs in with 1Password (repeat #127's WebAuthn.io passkey test), presses Continue on the phone, and the agent
   finishes.
4. **Away from the Mac, if needed.** Remote hosts opt in per host (open question 1). If approving from the phone
   without seeing the page proves unsafe, stream the tab (reuse #168/#170's protocol and binary frames).

## Open questions

1. Should remote hosts (work box) ever reach the owner's Chrome? Default here: no, only the Mac's own daemon; a host
   can be allowed in the Mac app. The work box's rule says agent identities only, which argues for never.
2. Do per-site grants live in the extension (Chrome's storage) or in Paseo (visible and revocable in settings)?
   Leaning Paseo, so they show next to other permissions and sync to the phone.
3. Which Chrome profile? One chosen at install, or every profile with the extension registers as its own host?
4. Does Chrome Web Store distribution matter, or is an unpacked / self-hosted extension enough for FSH's two users?
   Upstreaming to getpaseo would need the store.
5. Schedules on the Mac at night: is "Always" plus a sleeping Mac good enough, or do we need agent-identity profiles
   for the first unattended case? Which schedule is that?
6. Screenshots of signed-in pages enter the transcript. Acceptable on pages the owner allowed, or blank them on pages
   that showed a password field?
7. The memory note that started this says a sign-in in one Paseo workspace's tab didn't reach an agent in another.
   On `fsh` all tabs share `persist:paseo-browser`; the likely cause is a different Paseo instance (dev, isolated, or
   another daemon's desktop). Recheck before relying on "sign in once in a Paseo tab" for anything.

## What to do with each old PR

- **#127** (`research-computer-browser-use-queue`): close after this spec merges. Its specs and proofs are distilled
  in [approach-real-chrome-cdp.md](approach-real-chrome-cdp.md), [approach-native-desktop.md](approach-native-desktop.md)
  and [attention.md](attention.md). Keep the branch (don't delete) for `chrome-proof/live.ts`.
- **#133** (`feat/computer-control-plugin`): close with #127. Keep the branch for `plugin-examples/computer-control/`
  (queue engine and its 35 tests).
- **#174** (`feat/browser-live-view-input`): close. Its lessons and the 9 open findings are in
  [approach-live-view.md](approach-live-view.md). Keep the branch.
- **#168** (`feat/browser-live-view-streaming`), **#170** (`feat/browser-live-view-mobile`): park (leave open as drafts
  or close with a pointer here); revisit in phase 4.
- **#177**, **#179**: unrelated reliability fixes to the built-in browser; carry on separately.

## Resuming this work

- **Phase 0:** read [approach-status-quo.md](approach-status-quo.md). Start a Claude agent from Paseo on the Mac,
  check for `mcp__claude-in-chrome__*` tools, then edit `public-docs/browser-when.md`.
- **Phase 1:** read [approach-chrome-extension.md](approach-chrome-extension.md) and OpenBot's extension
  ([prior-art-openbot.md](prior-art-openbot.md#chrome-extension)). Reuse the existing host registration
  (`getDesktopBrowserHostRegistration` in `packages/app/src/desktop/browser/automation/handler.ts`, the broker's
  `browserHostId` selection in `packages/server/src/server/browser-tools/broker.ts`). Nothing to cherry-pick.
- **Phase 2:** take the queue and receipt rules from [approach-real-chrome-cdp.md](approach-real-chrome-cdp.md).
  Worth reading, not merging: `plugin-examples/computer-control/server/engine.ts` and `engine.test.ts` on
  `feat/computer-control-plugin` (`dbf2dc7ba`) for owner binding, revisions, holds and recovery cases.
- **Phase 3:** the acceptance test is `packages/server/src/server/browser-tools/chrome-proof/live.ts` on
  `research-computer-browser-use-queue` (WebAuthn.io, 1Password, fresh snapshot at `/profile`). Phone delivery rules
  are in [attention.md](attention.md).
- **Phase 4:** cherry-pick #168's own commits (`ebac891c9`, `eee863cef`, `69aa7cbec`, `064d2edd3`, `7b22fb7a6`,
  `8a6fe96f9`, `356637126`, `75a741b29`, `8d491415b`, `00dd82709`) and #170's (`97da53e04`, `55e65a38a`) onto a
  fresh `fsh` branch; don't merge those branches, they carry many `fsh` merges. From #174 take only what a Chrome-tab
  stream needs (frame metadata with `origin`/`documentId`, `browser-live.ts` codec changes) and the gotcha list.
- **Native desktop, if ever:** start from [approach-native-desktop.md](approach-native-desktop.md) and OpenBot's
  cua-driver notes.
