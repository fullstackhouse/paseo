# The Paseo browser on `fsh` today

What an agent gets when it calls a `browser_*` tool, as of `fsh` at `420273d00` (2026-12-03). Every claim below points
at the code or doc that shows it. Back to the [index](README.md).

## Built-in tabs

- Tabs are Electron `<webview>` guests inside the Paseo desktop app, shown as workspace tabs. Mobile and web clients
  have no browser: the native pane renders a "Browser is desktop-only" placeholder
  (`packages/app/src/desktop/browser/pane/index.tsx`).
- Every tab uses one persistent partition, `persist:paseo-browser` (`packages/desktop/src/features/browser-profile.ts`,
  set on the webview in `packages/app/src/desktop/browser/resident-webviews.ts`). Sign-ins survive tabs and restarts
  since upstream #2089 ("Keep browser sign-ins across tabs and restarts"). Older builds gave each tab its own
  `persist:paseo-browser-<id>` partition; `getLegacyPaseoBrowserProfileSession` still reads those.
- The partition belongs to one desktop app install. A sign-in in the production Paseo does not exist in a dev or
  isolated instance, and nothing is shared with the owner's Chrome.
- The owner never browses in it, so in practice it is signed out of everything. It has no extensions (no
  1Password extension). 1Password's Universal Autofill (Cmd+\\) does fill a login form in a Paseo tab at the desk
  (user-observed 2026-11-22, recorded in the #174 spec). Passkeys do not work in it (tested for #168).
- Sign-in popups open as real windows since upstream #2137 (`packages/desktop/src/features/browser-webviews/window-open.ts`).

## MCP browser tools

Reference: `public-docs/browser-tools.md`; definitions in `packages/server/src/server/browser-tools/tools.ts`.

- Tabs: `browser_list_hosts`, `browser_list_tabs`, `browser_new_tab(url?, browserHostId?)`, `browser_close_tab`,
  `browser_resize`.
- Reading: `browser_snapshot` (accessibility tree with `@eN` refs), `browser_screenshot`, `browser_logs`,
  `browser_wait`.
- Acting: `browser_click`, `browser_fill`, `browser_type`, `browser_keypress`, `browser_hover`, `browser_select`,
  `browser_drag`, `browser_upload` (workspace paths only), `browser_scroll`.
- Navigation: `browser_navigate` (http/https only), `browser_back`, `browser_forward`, `browser_reload`.
- Scripting: `browser_evaluate` runs any function in the page. On a signed-in page this reads every cookie-backed
  API, which is why every signed-in design below drops it.
- Off by default per host (`daemon.browserTools.enabled`, read by `browser-tools/policy.ts`), and only reach agents
  when Paseo MCP tools are on too. All browser RPCs need `workspace.write`
  (`packages/server/src/server/authorization/operation-permissions.ts`).
- Input is trusted CDP input (`packages/desktop/src/features/browser-automation/trusted-input.ts`), with actionability
  waits (`actionability.ts`). Dialogs: `alert` accepted; `confirm`, `prompt`, `beforeunload` dismissed, and every
  handled dialog is reported in the tool result (`dialog-handling.ts`).

## How automation is routed

```
agent --MCP--> daemon: BrowserToolsBroker --browser.automation.execute.request--> desktop app (registered host)
                                                                                    -> handler.ts -> Electron main -> webview (CDP)
```

- The desktop app builds one host registration (`getDesktopBrowserHostRegistration` in
  `packages/app/src/desktop/browser/automation/handler.ts`) and attaches it as a client capability to every daemon it
  connects to (`createDefaultDeps` in `packages/app/src/runtime/host-runtime.ts`). So a work-box agent can open a
  tab on the Mac whenever the Mac app is connected to the work box. That tab is as signed out as any other.
- `handler.ts` handles `new_tab`, `resize` and `close_tab` in the renderer (workspace tab, browser record, resident
  webview), and passes every other command to Electron main through `executeAutomationCommand`
  (`packages/desktop/src/features/browser-automation/service.ts`, `ipc.ts`).
- The broker (`packages/server/src/server/browser-tools/broker.ts`) remembers which host owns each tab. New tabs go to
  the given `browserHostId`, or the only host that can open tabs; with several it returns `browser_host_ambiguous`
  and the host list (upstream #10189, "Let agents choose which desktop opens a browser tab"). The #127 spec's
  complaint that the broker "can choose the most recently registered host" is fixed.
- Default command timeout: 15 s (`DEFAULT_BROWSER_TOOLS_TIMEOUT_MS`). A timeout settles only the caller. It does not
  cancel the work on the desktop, so a timed-out click may still happen.
- Tabs are workspace-scoped: an agent sees only its own workspace's tabs.

## Known limits and open bugs

- **Signed out, no password manager extension, no passkeys.** The core problem.
- **Desktop only, Mac awake.** No host means `browser_no_host`. A schedule at night with the lid closed fails.
- **No human handoff.** No tool says "I need you to sign in here"; the agent writes it in chat and stops.
- **No per-tab ownership between agents.** Tabs are per workspace; two agents in one workspace can drive the same tab.
- **`browser_evaluate` and screenshots see everything** the page shows, including signed-in data.
- **Hidden tabs.** A tab not on screen is parked at 1x1 and throttled; screenshots of hidden tabs had to be fixed
  (upstream #4646, #9807). Live-view work found more of this (see [live view](approach-live-view.md)).
- Open fixes on `fsh`: **#177** (tabs fail with `browser_no_host` after a desktop reload until `browser_list_tabs`
  runs; branch `fix/browser-tabs-after-desktop-reload`) and **#179** (a timed-out `browser_new_tab` leaves an
  orphan tab; branch `fix/browser-new-tab-timeout-orphan`). Merged: **#173**, the `did-attach` race that made 38 of
  120 `browser_new_tab` calls time out in a workspace not open on the desktop.
- `resident-webviews.ts` `getWebContentsId()` could throw "dom-ready not emitted" in `did-attach` (found during #168,
  fixed by #173).
