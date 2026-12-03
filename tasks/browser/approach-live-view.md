# Approach: sign in from the phone through a live view of a Paseo tab (#168, #170, #174)

Verdict: **close #174; park #168 and #170.** Signing in inside the Electron tab is the wrong place (no passkeys, some
sites refuse embedded sign-in, every guarantee rebuilt around Electron). Watching a tab from the phone may still be
wanted to approve an always-ask action while away; #168/#170 come back then, possibly streaming a Chrome tab
instead. Back to the [index](README.md).

## Where it lives

Stacked PRs, all open, none merged:

- **#168** phase 1, streaming backend + off-by-default host setting. Branch `feat/browser-live-view-streaming` → `fsh`.
  Own commits: `ebac891c9` (server relay with ack flow control), `eee863cef` (desktop CDP screencast), `69aa7cbec`
  (hidden tabs keep painting, fps cap), `064d2edd3` + `7b22fb7a6` (desktop-reported ends, orphan stops), `8a6fe96f9`
  (shared `FrameProduction`, disconnect cleanup), `356637126` + `75a741b29` + `8d491415b` (`daemon.browserLiveView`
  setting and its Host settings switch), `00dd82709` (stream while the window is hidden, one frame at a time). The
  branch merged `fsh` many times (217 commits vs `fsh`); cherry-pick these SHAs, don't merge the branch.
- **#170** phase 2, read-only view on iOS/Android. Branch `feat/browser-live-view-mobile` → #168. Commits
  `97da53e04`, `55e65a38a`. Files: `packages/app/src/desktop/browser/pane/{index.tsx,live-view.ts,live-view-surface.tsx}`,
  `packages/app/src/tool-calls/browser-live-view/{context.tsx,tab.ts}`.
- **#174** phase 3, input and human control. Draft. Branch `feat/browser-live-view-input` → #170. 24 commits, last
  `bad75ec11`. Key files: desktop `features/browser-automation/{human-control.ts,agent-commands.ts,discard-unload.ts,frame-sessions.ts,guest-frames.ts,quad.ts,live-view.ts}`,
  `features/browser-keyboard/guest-preload.ts`; server `browser-tools/{human-control.ts,tab-notes.ts,live-view-session.ts}`;
  protocol `browser-automation/live-view.ts`, `binary-frames/browser-live.ts`; app `pane/{control.ts,control-panel.tsx,secret-text-input.tsx}`;
  real-Electron test `packages/desktop/e2e/browser-live-input.electron.mjs` (655 lines).
- Spec: `docs/refactors/2026-11-22-mobile-browser-live-view.md` (190 lines, final version on #174's branch).

## Design

- **Frames:** CDP `Page.startScreencast` on the tab's existing debugger session → desktop → daemon → phone as a binary
  frame, opcode `0x20` `browser_live`: `[opcode][streamId][frameSeq][deviceWidth, deviceHeight, offsetTop,
pageScaleFactor, scrollOffsetX/Y, origin, documentId, blocked][jpeg]`. The daemon relays without decoding. The
  desktop acks the screencast to Chromium only after the phone acks, so one frame is in flight end to end. One stream
  per tab. All `browser.live.*` need `workspace.write`; a read-only principal can't watch (frames show
  authenticated pages).
- **RPCs** (app→daemon `browser.live.*`, daemon→desktop `browser.host.live.*`): `start`, `stop`, `take_control`,
  `send_input` (`tap`, `scroll`, `key`, `insert_text`, bound to a `targetId`), `release_control`, one-way
  `frame_ack`; desktop reports `ended` and `control_ended`. Gated by `features.browserLiveView` and
  `features.browserLiveViewInput`. `browser_human_control` is not in the wire enum (old peers reject unknown codes);
  the daemon makes it for MCP callers only.
- **Phone:** `expo-image` with `cachePolicy="none"` so authenticated pages never touch disk; ack on `onDisplay`; an
  identical frame is acked at once so the stream doesn't stall. Stream only while the pane is focused and the app is
  active. 5 fps, quality 60, width = screen pixels up to 1280. "View live" link on browser tool rows.
- **Human control:** watching locks nothing. **Take control** locks the tab in the daemon (`BrowserHumanControl`, one
  controller per tab keyed by principal + app install) _and_ in Electron main (only main knows when an agent command
  really finished). While held, every agent command naming the tab is refused, reads included, with a retryable
  `browser_human_control`; `browser_list_tabs` shows `humanControl: true` and hides URL and title. A running agent
  command is cancelled after 10 s.
- **Text is bound to what the owner saw.** Tap → desktop returns focused field kind, its frame's committed origin
  and the top-level origin. The phone shows both origins above a native `SecretTextInput` with autofill hints
  (`password`, `one-time-code`, `username`, `email`), because a native input gets no domain matching from the
  password manager. Send types only if the origins and field are unchanged. Taps carry the `documentId` of the image
  on screen and are refused once it changed.
- **Hand back** clears secret fields and code boxes this control typed into, and leaves the agent a note on its next
  browser call (`userNotes`), without starting a turn. 5 minutes with no stream → discard, then release.
- **Results are honest:** "not sent" only when definitely not sent (`not_sent`, `page_changed`, `target_changed`,
  `does_not_fit`, `key_unsupported`, `stream_ended`); a lost answer anywhere is `unconfirmed` ("check the page
  before sending again").

## Measured and proven

- Phase 1, isolated Paseo: 20 frames at 5 fps, first frame after 21 ms, ~6 KB each; hidden window 3.8 fps (cap 5),
  first frame 45 ms; a second session on the same tab got `browser_denied`; no frames after stop.
- Phase 2: screenshots on iOS 27.2 simulator and Android 15 emulator; stream stops on background, restarts on return.
- Phase 3 on `dc470f2f4`: full dummy-credential login on iOS simulator 27/27 steps and Android emulator 27/27 (watch,
  take control, scroll, username, password, background and return, submit, code, success, agent refused throughout,
  hand back, agent snapshot with the note). Daemon/desktop scenarios 29/29; real-Electron regression 4/4. Sentinel
  search for the typed values clean across daemon, desktop, Metro and both devices' logs and storage. Targeted
  tests: protocol 101, server 330, desktop 243, app 501.
- Not tested: real 1Password fill (no 1Password in simulators), physical devices, relay, Windows/Linux.

## Electron gotchas (the expensive lessons)

- **`webContents.insertText` crashes the renderer** (3 of 3, exit 11, promise never settles) when a cross-origin
  iframe has focus. Use `webFrame.insertText` in the guest preload on the frame's local root. CDP `Input.insertText`
  types into whatever has focus _in the Paseo window_.
- **Hidden tabs:** a tab not on screen is parked at 1x1, so root-session mouse input never hit-tests into
  out-of-process iframes. Route through the iframe's auto-attached CDP session and map the point through all four
  corners of the iframe's quad (CSS transforms scale, rotate, skew). `DOM.getNodeForLocation` takes document
  coordinates; quads and input take viewport coordinates. A hidden window stopped sending frames until the window was
  kept rendering during a stream.
- **Focus emulation** (`Emulation.setFocusEmulationEnabled`) during control: without it, pressing in an unfocused tab
  blurred the cross-origin iframe field just tapped 12 of 14 times; with it 0 of 14.
- **Stale pixels after navigation:** a screencast restarted before the new document's first paint returned the old
  document's pixels stamped after the commit. Hold frames until `firstPaint`; show anyway after 5 s because
  Chromium clears old pixels after 4.
- With two frames unacked Chromium drops what it paints next; restart the screencast once after catching up.
  `invalidate()` produces no frame.
- **Undo restores secrets:** setting a value keeps the undo stack; `execCommand("undo")` brought back cleared
  usernames and passwords. Discard replaces the document (about:blank, then a GET of the URL) and clears history;
  never `reload()` (resubmits POST). Rebuild inputs' inner editors by toggling their type.
- **Dialogs:** never accept one for the user (an answer can land on the next dialog). CDP can't answer a dialog older
  than `Page.enable`, and CDP leaves Electron's native message box up. `will-prevent-unload` doesn't say whose
  navigation asked; CDP announces each navigation before its beforeunload, so a page-started one is never let through.
- Enter needs a `char` event to submit a form. Keys don't reach another process's iframe.
- Read `webContents.debugger` before the tab is destroyed: the getter throws afterwards, and a throw in the
  `destroyed` listener blocks Electron main behind an error dialog.
- The desktop log's renderer-console spy wrote every guest page's console to `main.log`; the daemon's inbound trace
  logged `payloadBytes` (a password's length). Both had to be suppressed for controlled tabs.

## Security limits a per-tab lock can't cover

Shared profile (an agent can open the same site in another tab with the new cookies); same-origin tabs reaching in
via `window.opener`, `BroadcastChannel` or storage; scripts planted before Take control still see typing; what the
page copied (storage, cookies, its server, a GET form's URL) survives discard; popups have no lock or view; local
processes with the daemon credential, the debugging port or DevTools bypass all of it; a person at the desktop can
still use the tab.

## Why it stopped: #174's open issues

CI found a **product bug**: a tap on a field in the page itself (not an iframe) focuses nothing when the tab isn't the
one shown on the desktop; Chromium leaves `contents.focusedFrame` null (Linux and macOS). That is exactly the
away-from-the-Mac case. Falling back to the main frame let the next checks pass, then the dialog check timed out on
Linux. Not fixed.

The third review of `dc470f2f4` left 9 important findings open (read from code, not reproduced):

1. On an `about:blank` document a refused discard counts as success, so control or release can proceed with the
   agent's script or typed input still there.
2. A code the page spreads over several boxes isn't fully cleared on hand-back; the agent can read it.
3. After a debugger detach, auto-release can't discard a page that guards unload; the tab stays locked.
4. A press can go out without its release when the tap times out or navigates.
5. Code boxes that change case stop after the first character.
6. A failed take can reload the page without saying so, and again on retry.
7. A tab hung by an agent click can't be taken over.
8. A dialog's native box can stay on the desktop.
9. An unpainted page can show nothing for 5 seconds.

Minor: a slow start can be reported as "tab closed". Playwright shard 8 (`owned-subscriptions-old-daemon.spec.ts:146`)
failure was judged unrelated (also failed on #178).

## What carries over

The binary frame codec and ack flow control (if any phone view returns); "watching locks nothing, taking control
locks reads too"; origin-bound secret entry with a native autofill field; honest `unconfirmed` results; never
accepting dialogs; the hand-back note that doesn't start a turn; the sentinel log search as a QA step for anything
that handles a secret.
