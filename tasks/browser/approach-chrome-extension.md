# Approach: a Paseo Chrome extension drives the owner's real Chrome

Verdict: **recommended.** Nothing built. Back to the [index](README.md).

Prior art: OpenBot's extension ([prior-art-openbot.md](prior-art-openbot.md#chrome-extension)). Note the difference:
OpenBot's extension is a cloud-account client that shares a _remote member's_ Chrome with a server's agents; ours
connects to the local Paseo desktop app so the Mac's own agents can use the owner's Chrome.

## Design

- A Paseo extension in the owner's Chrome attaches `chrome.debugger` only to tabs it works in. The Paseo desktop app
  connects to it and registers it as another browser host, "Chrome on <Mac>", next to the built-in one. The daemon's
  broker, workspace scoping and `browserHostId` choice ([current.md](current.md#how-automation-is-routed)) are reused
  as they are.
- Connection to the desktop app: Chrome native messaging is the obvious choice (no open port). Unproven; OpenBot uses
  its Team API instead, and a loopback WebSocket with a pairing step is the alternative. Decide in phase 1.
- **Per site:** Allow once, Always, or Deny. Password and card fields, downloads, OAuth authorize URLs and payments
  always ask, with no "Always". The ask is a Paseo permission, so it reaches the phone. (OpenBot's rules: password or
  `cc-*` field, field in a frame or closed shadow root, downloads, path `oauth|authori[sz]e` with `client_id`.)
- **Smaller tool set:** snapshot, screenshot, navigate, click, type, press, scroll, wait_for, close_tab. No evaluate.
  Snapshots show password fields as filled or empty, never their value; `type` refuses them.
- **Visible and contained:** tabs the agent opens go into a "Paseo" tab group; it never sees the owner's other tabs
  unless he drags one in. The debugger detaches after 30 s idle, so Chrome's "being debugged" bar is up only while the
  agent works. Optionally an in-page "agent is using this tab" overlay, hidden from screenshots.
- **`browser_request_human`** pauses the agent with a reason ("sign in to Hetzner"); the owner signs in in that tab
  with 1Password or a passkey and presses Continue on the ask, desktop or phone. After Continue the agent snapshots
  again. Answer deadline: the ask stays; a late answer arrives as a message that says "take a fresh snapshot".
- **Never answer page dialogs;** fail the command and ask the human.
- **Stop acting before the deadline:** a command stops a margin before the broker's timeout, so the agent never hears
  "timeout" for an action that later runs (OpenBot uses 10 s before 120 s). Paseo's broker default is 15 s; the
  extension path needs a longer one.
- From [#127](approach-real-chrome-cdp.md#what-carries-over): explicit host and profile, no fallback; one owner per
  tab; receipts and no replay of uncertain actions; human hold outlives the task.

## Why this one

No debugging port, no Chrome restart, no re-approval per connection, Chrome's own debugger banner as the signal; the
owner's real logins, password manager and passkeys; Paseo's routing, asks and phone for free; works for every
provider Paseo runs.

## Costs and limits

An extension to build, sign and keep updated; Chrome only; works only while the Mac is awake with Chrome and the
Paseo app open, so it doesn't solve schedules on a sleeping Mac or a work box with no Mac.
