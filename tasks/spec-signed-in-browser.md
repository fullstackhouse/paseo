# Signed-in web tasks for agents

Status: spec only; not built. Decides the direction for the work in PRs #127, #133, #168, #170 and #174.

## Problem

Paseo agents can't do web tasks that need the owner's logins. The built-in browser works, but nobody is signed in
there: it is one shared Electron profile (`persist:paseo-browser`) that the owner never uses for anything else, it
has no 1Password extension, passkeys don't work in it, and some sign-in pages refuse embedded browsers. Agents stop
at the login wall, or the owner hands the task to a Codex agent whose Chrome skill drives his real Chrome. That
works, but only on the Mac, only for Codex, and outside Paseo's permissions, asks and phone.

Tasks we fail at today, or only do through the Codex detour:

- Create a Slack incoming webhook or change an app's scopes (api.slack.com, then an OAuth consent click).
- Raise a Hetzner limit that only the Console offers (the dedicated-core limit for the work box).
- Sign in to Sentry, Notion or Linear MCP servers from the work box: their browser login "stays on the Mac".
- Competitor teardowns and trials: sign in to a vendor's app and walk its screens.
- Read a dashboard with no API or MCP (Google Search Console screens, a client's admin panel, a bank or invoicing
  portal) and report what it shows.

## Who hits it

- **On the Mac, at the desk.** Most of today's cases. The owner is there to type a password or approve a passkey;
  he just doesn't want to do the clicking.
- **On the Mac, away from it.** An agent hits a login or an approval while the owner is on his phone. Today it waits
  until he is back.
- **On a remote host (work box, agent box).** Agents there run as `fshagent` / `agent@fullstack.house`, never with
  the owner's credentials. The desktop app registers its browser with every daemon it is connected to, so a work-box
  agent can already open a Paseo tab on the Mac while the app runs, but that tab is signed out like any other.
- **Schedules.** Nightly or hourly runs that read a signed-in page with nobody watching.

## Constraints

1. **Credentials never reach the model.** No password, card number, one-time code or passkey goes through a tool
   argument, a tool result, a screenshot the agent receives, a log or the transcript. The human types them, or a
   password manager fills them in a surface the model can't read.
2. **Signed-in means acting as someone.** Driving the owner's Chrome acts as the owner. A remote host that only
   holds agent identities must not get that by default.
3. **The owner stays in charge of what is reachable.** Per site, not per tab or per call. Some actions always ask:
   typing into password or card fields, downloads, OAuth "authorize" pages, payments.
4. **No arbitrary script.** Page script (`browser_evaluate`) on a signed-in page can read every cookie-backed API.
   The signed-in tool set has no evaluate.
5. **Unattended runs fail fast.** A schedule that meets a login, a CAPTCHA or an always-ask action stops with an ask
   and a clear reason. It never waits for hours and never tries to get past it.
6. **One agent per tab at a time,** and an action whose outcome is unknown (a click that timed out) is never replayed.
7. **The owner can see and stop it.** Tabs the agent touches are marked, and one click takes them back.

## Options

### 1. Status quo: Codex's Chrome skill, or Claude in Chrome

Codex drives the real Chrome through its own extension; Claude Code has Claude in Chrome. Proven on 2026-10-23
(Slack webhook). Free, works today on the Mac.

Verdict: **keep as the stopgap, don't build on it.** It is tied to one provider each, reaches only agents running on
the Mac, and its consent and approvals live outside Paseo, so nothing reaches the phone and a schedule can't use it
safely. Phase 0 checks whether Claude in Chrome can be turned on for Paseo-started Claude agents: if so, Mac-local
Claude agents stop needing the Codex detour for free.

### 2. PRs #127 and #133: queue tasks on the real Chrome over its debugging port

Paseo connects to the owner's Chrome with agent-browser over CDP, queues agents per Chrome profile, holds the whole
Mac screen while a task runs, and pauses for the human (1Password, passkey) until Continue. #127 proved it with a
real Claude agent signing in through 1Password on 2026-11-18. #133 packages the queue as a plugin.

Verdict: **close both once this spec is merged; fold in the ideas.** The proof is worth keeping, the mechanism is
not: it needs Chrome's remote debugging turned on (Chrome re-asks for each new connection, which is what stalled the
Codex run), anything on the Mac that reaches that port controls the whole browser, and the contract pulls in a
native screen arbiter and mobile escalation that make it hard to ship in steps. What carries over: explicit host and
profile choice with no fallback, one owner per tab, no replay of uncertain actions, a human hold that survives the
agent being cancelled, and "Continue is not proof of sign-in": the agent looks at the page again.

### 3. PRs #168, #170, #174: sign in from the phone through a live view of a Paseo tab

The desktop streams a Paseo tab to the phone (phase 1-2). The owner takes control, taps and types with his password
manager's autofill, and hands back (phase 3). None of it is merged; #174 is a draft with 9 open review findings and
a known bug: a tap focuses nothing when the tab isn't on screen on the desktop, which is exactly the away-from-the-Mac
case.

Verdict: **close #174; park #168 and #170.** Signing in inside the Electron tab is the wrong place: passkeys can't
work there, Google refuses some embedded sign-ins, and every guarantee has to be rebuilt around Electron (secret-field
discard, dialog handling, iframe focus). Once agents use the real Chrome, the sign-in happens where 1Password and
passkeys already work. Watching a tab from the phone is still useful for approving an always-ask action while away;
#168/#170 come back in phase 4 if that turns out to be needed, possibly streaming the Chrome tab instead.

### 4. A Paseo Chrome extension drives the owner's real Chrome (OpenBot's first approach)

A Paseo extension in the owner's Chrome attaches `chrome.debugger` only to the tabs it works in. The Paseo desktop
app connects to it (native messaging) and registers it as another browser host, "Chrome on <Mac>", next to the
built-in one. The daemon's broker, workspace scoping and `browserHostId` choice are reused as they are.

- Per site: Allow once, Always, or Deny. Password and card fields, downloads, OAuth authorize URLs and payments
  always ask. The ask is a Paseo permission, so it reaches the phone.
- A smaller tool set: snapshot, screenshot, navigate, click, type, press, scroll, wait_for, close_tab. No evaluate.
  Snapshots show password fields as filled or empty, never their value; `type` refuses them.
- Tabs the agent opens go into a "Paseo" tab group. It never sees the owner's other tabs unless he drags one in.
  The debugger detaches after 30 s idle, so Chrome's "being debugged" bar is up only while the agent works.
- `browser_request_human` pauses the agent with a reason ("sign in to Hetzner"); the owner signs in in that tab with
  1Password or a passkey and presses Continue on the ask, desktop or phone.

Verdict: **recommended.** No debugging port, no Chrome restart, Chrome's own debugger banner as the visible signal,
the owner's real logins, password manager and passkeys, and Paseo's routing, asks and phone for free. Costs: an
extension to build, sign and keep updated, Chrome only, and it works only while the Mac is awake with Chrome and the
Paseo app open. OpenBot is PolyForm Noncommercial: we take the ideas, not its code.

### 5. Persistent agent-owned browser profiles (OpenBot's second approach)

Each agent, or a named group, gets its own persistent profile in the built-in browser, signed in as an agent
identity. A takeover tool blocks until the human finishes a login or CAPTCHA; a "submit secret" tool types a password
the model never sees; a local sign-in window copies cookies to a remote host; session cookies are stretched to 30
days.

Verdict: **later, and only for agent identities.** It is the only route for schedules on a host with no Mac attached,
and it fits the work box's rule (agent identities only). It is not the answer to "do this as me": a copy of the
owner's cookies on a remote host is exactly what the work box must not hold. Stretching cookie lifetimes overrides a
site's own session policy; we don't do it. Start this only when a real schedule needs a signed-in page; the built-in
browser already persists one profile, so the first step is naming it per identity.

### Smaller ideas worth taking

- Several steps in one call (navigate, wait, snapshot) to save round trips.
- Detect bot checks (CAPTCHA, Cloudflare challenge) and turn them into `browser_request_human` instead of retrying.
- Reject cookie banners automatically, so the agent doesn't click "Accept all" on the owner's behalf.

## Recommendation

Build option 4: a Paseo Chrome extension that registers the owner's real Chrome as a browser host, with per-site
consent, always-ask for secrets and authorizations, no evaluate, and a request-human pause answered from desktop or
phone. Keep Codex's Chrome skill as the stopgap until it ships.

- **#127, #133:** close after this spec merges; their proof and safety rules are folded in above.
- **#174:** close. **#168, #170:** park; revisit in phase 4.
- Option 5 waits for a real unattended need.

## Phases

0. **Stopgap, written down.** Check whether Claude in Chrome works for Paseo-started Claude agents on the Mac and
   document "signed-in task → Codex or Claude in Chrome" in the browser docs. No code.
1. **Read-only Chrome host.** The extension, native messaging to the desktop app, registration as a browser host,
   the Paseo tab group, snapshot / screenshot / navigate / wait_for / close_tab, and per-site Allow once / Always /
   Deny. Offered to the Mac's own daemon only. Done when an agent reads a signed-in Hetzner Console page and the
   owner sees the tab in the Paseo group.
2. **Acting, with always-ask.** click / type / press / scroll, multi-step calls, password-field refusal,
   always-ask for downloads, OAuth authorize and payment pages as Paseo permissions, one owner per tab, no replay
   of uncertain clicks. Done when the Slack webhook task runs end to end with one approval tapped on the phone.
3. **Human handoff.** `browser_request_human` with an ask (Continue / Cancel), bot-check detection, and a fresh
   snapshot after Continue. Schedules fail fast with an ask. Done when an agent stops at a logged-out page, the
   owner signs in with 1Password, presses Continue on the phone, and the agent finishes.
4. **Away from the Mac, if needed.** Remote hosts opt in per host (open question 1). If approving from the phone
   without seeing the page proves unsafe, stream the tab (reuse #168/#170's protocol and binary frames).

## Open questions

1. Should remote hosts (work box) ever reach the owner's Chrome? Default in this spec: no, only the Mac's own
   daemon; a host can be allowed in the Mac app. The work box's rule says agent identities only, which argues for
   never.
2. Do per-site grants live in the extension (Chrome's storage) or in Paseo (visible and revocable in settings)?
   Leaning Paseo, so they show next to other permissions and sync to the phone.
3. Which Chrome profile? One chosen at install, or every profile with the extension registers as its own host?
4. Does Chrome Web Store distribution matter, or is an unpacked / self-hosted extension enough for FSH's two users?
   Upstreaming to getpaseo would need the store.
5. Schedules on the Mac at night: is "Always" plus a sleeping Mac good enough, or do we need option 5 for the first
   unattended case? Which schedule is that?
6. Screenshots of signed-in pages enter the transcript. Are they acceptable on pages the owner allowed, or do we
   blank them on pages that showed a password field?
