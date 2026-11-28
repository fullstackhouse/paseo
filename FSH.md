# Paseo — FSH fork

Full Stack House's fork of [getpaseo/paseo](https://github.com/getpaseo/paseo). Branch `fsh`
(the default) = upstream `main` + FSH patches that haven't landed upstream yet. The fork is
temporary by design: every patch is meant to go upstream and then drop out of `fsh`.

## Patches on `fsh`

- FSH-only (upstreamable): archiving a workspace replies once its records are archived; worktree teardown and deletion run in the background, one repo at a time. Creating or restoring a worktree at the same path waits for the pending removal. `paseo worktree archive` and the MCP `archive_workspace` tool still wait for the directory to be removed
- FSH-only (upstreamable): orchestration skills are on by default. A host that never chose and has none installed installs every bundled skill on startup and saves that choice, so turning them off in Settings survives restarts. Hosts with an older selection-less install keep their selection open for the legacy import
- FSH-only (upstreamable): opening an archived workspace's agent from History shows its conversation read-only under a banner with the recovery actions (Restore, Unarchive or Recreate empty folder), instead of a full-screen gate. Nothing changes until you pick one
- FSH-only (upstreamable): workspace reconciliation leaves a workspace alone once it is archived. An archive that landed during its git read used to save the deleted worktree as a plain folder with no branch, and Restore then reported that the folder could not be recreated
- FSH-only (upstreamable): archived workspaces restore in more cases. A worktree whose branch git proves is gone (say, deleted after its PR merged) restores as a new branch of that name from the base; an unreachable origin keeps the saved branch and shows the error. A Paseo worktree whose record lost its worktree fields restores from the base too. When a plain folder is missing, **Workspace unavailable** offers **Recreate empty folder**: the workspace opens at an empty folder in the same place and its agents keep their conversations. Not offered for worktrees, or when the folder's parent is also missing, as on an unplugged drive. `workspace.recovery.restore.request` takes an optional `recreate`, and the unavailable state an optional `canRecreate`
- FSH-only (upstreamable): an archived workspace stays out of the sidebar when its archive takes longer than the app's 60 s request timeout. Before, the app put the row back after the daemon had already removed it, and the row stayed until a daemon restart. The daemon also sends the removal to apps that caught up from a cached directory (#94)
- FSH-only (upstreamable): unarchiving or restoring a workspace brings back the agents its archive took down; before, it opened empty. Agents archived on their own before stay archived. The New tab screen and the tab bar's + menu list the workspace's five most recently closed agent tabs under **Recently closed** with Reopen (upstream's `archivedOnly` agent filter)

- FSH-only (upstreamable): plugins get the app's menu as `Menu` from `@getpaseo/plugin/client/ui`: rows as data (icon, destructive, disabled, separators), a host-drawn icon trigger, a popover on wide layouts and a bottom sheet on compact ones. Older hosts leave the export undefined
- FSH-only (upstreamable): plugins get `useRevealInScroll` from `@getpaseo/plugin/client/ui`: it scrolls the nearest host scroll container (an SDK `ScrollView`, a popover, the composer sheet or side panel) just enough to show a view (its top, when the view is taller than the container), so a card folded after an answer, or the next ask opened after it, stays in sight. Older hosts leave the export undefined
- FSH-only (upstreamable): plugin toasts take a button, `useToast().show(message, { action: { label, onPress } })`, drawn like the workspace archive's Undo; pressing it closes the toast. `show` returns a function that closes the toast. Older hosts show the message alone. Asks uses it for **Undo** after an answer
- FSH-only (upstreamable): select text in an agent's reply and a **Cite** button appears next to it. It adds the fragment to a numbered list above that agent's composer, in the order cited. Each quote is editable and has its own comment field, which Cite focuses. Backspace works like in text: from the start of the message into the last comment, from the start of a comment into its quote, and in an emptied quote it removes the quote. On send, each quote goes out as a `> ` blockquote with its comment under it, inside the message text. Your message bubble shows the quotes and comments in that order. Web and desktop only, because native has no selection there
- FSH-only (upstreamable): plugins can render the Explorer pull-request panel through `PullRequestPanel`, using their own checks and activity data without a workspace checkout. Inbox uses it for its read-only GitHub tab.

- FSH-only: `latestTurn()` in `@getpaseo/plugin/server` reads an agent's last turn (its last user message and everything after it). Upstream took the rest of getpaseo/paseo#9307 as #9573 but reads turns with `timeline.refetch({ wholeTurns: true })`; paseo-asks and paseo-status still call `latestTurn()`. Drop it once they don't
- FSH-only (upstreamable): turns say who started them. The daemon stamps `origin` (`human`, `agent`, `plugin` with its admitted id, `system`) where a prompt enters, including a new agent's first prompt (its creator) and the turn a permission answer starts (whoever answered), on `turn_started`, the turn's `user_message`, and the plugin `agent.turn.before` hook, behind `server_info.features.turnOrigin`. paseo-status reads it so its own and paseo-asks' check-ins don't count as replies. Agents carry `lastReplyAt`, the newest prompt from a person or an agent; Overview reads it for "You replied" and the outdated-card check, so plugin nudges don't make a current card look stale
- FSH-only (upstreamable): MCP servers a plugin adds are dropped, with a warning naming the plugin, when the session has no MCP support, instead of failing the create or reload (a Copilot, Pi, ACP, Antigravity or Muse agent with paseo-prs installed). Tool preapprovals and tool names on permission requests are upstream (getpaseo/paseo#12531, #12492)
- FSH-only (upstreamable): the daemon owns pull request data. `createPullRequestService` keeps one cache entry per PR, fed by the workspace poller, `subscribe_change_request` watches and its own reads; plugins follow PRs and branches with `paseo.changeRequests.subscribe` (pushed changes, behind `server_info.features.changeRequestSubscriptions`) and see per-caller GraphQL spend with `changeRequests.usage()`. `changeRequests.listOpen(repo)` lists a repository's open PRs (cached 30 s, behind `server_info.features.changeRequestList`). See [docs/pr-service.md](docs/pr-service.md) PRs nobody looks at (background, idle) and branch lookups once a branch has an open PR are read every 10 minutes, a workspace poll stands in for its branch's lookup, and the workspace poller itself polls settled PRs every 10 minutes (every client observes every sidebar workspace, so observed is not looked-at)
- FSH-only: a Claude turn that ends on a usage limit, login or API error keeps Claude's reply as a plain assistant message and adds no `[System Error]` copy of the same text; the turn still fails (upstream #8480). Upstream shows only the `[System Error]` row, which paseo-limits' anchored patterns don't match, so its Retry / Log in card would never appear
- FSH-only (upstreamable, getpaseo/paseo#7118): a Claude compaction that fails or is interrupted (a message sent during `/compact`, or stopping the agent) ends its marker as **Compaction canceled** or **Compaction failed**, live and after a reload, instead of leaving "Compacting..." for good; the next user message Claude reports after it is no longer dropped. The compaction item carries an optional `outcome`, which older apps ignore and show as a finished compaction. A finished compaction closes the newest open marker, so a marker an older daemon left open doesn't hold back the current one. Upstream's open getpaseo/paseo#7119 instead adds a `failed` status behind a client capability and removes the row

- FSH-only (upstreamable): on phones, a plugin screen opened into a workspace (an Inbox review from its composer pill) opens in a bottom sheet over the chat, with Open as tab; closing it returns to the chat. Before, it opened as another tab in Explorer with no way back but the tab switcher
- FSH-only (upstreamable): plugins mark the workspaces they create in the sidebar. `workspaces.ref(id).setAppearance({ avatar, titleIcon })` puts an avatar in place of the project icon (status badge kept) and a Lucide icon before the title. Gated on `features.workspaceAppearance`. Inbox uses it for reviews: the PR author's avatar and an `Inbox` icon

- FSH-only (upstreamable): agent snapshots carry `capabilities.supportsSteering` (Claude, Codex, OpenCode, Pi, OMP, and provider plugins that negotiate `prompt.steer`), so plugins steer a running agent when it joins the turn and wait for the turn to end when a steer would interrupt it.

- FSH-only (upstreamable): provider plugins can report the vendor's session in `session.opened` (`externalSession: { id, url? }`). It reaches the app as `runtimeInfo.externalSession`, and the context window popover shows the ID with Copy and an Open link. Claude (cloud) uses it for its Managed Agents session

- FSH-only: don't automatically show the worktree scripts setup callout; configure scripts in project settings.
- FSH-only (upstreamable): a Recent or Pinned project card names the provider next to the model when another provider on the host offers the same model, so `Claude · Opus 5.5` and `Claude (cloud) · Opus 5.5` read apart. Otherwise the card still shows only the model

- FSH-only (upstreamable): MCP `create_workspace`, `list_workspaces` and `create_agent` return a `paseo://` link as `url`, and the Paseo skill tells agents to link the workspaces they point you at. Upstream opens these links in the app (getpaseo/paseo#12083).

- FSH-only (not upstream yet): plugin Markdown supports inline review annotations with source line ranges and advertises `supportsBlockAnnotations`. Inbox and Asks use the shared renderer, including Mermaid diagrams; older hosts show update guidance for annotated documents.

- getpaseo/paseo#7692: Cmd+Shift+[ / ] for previous/next tab on macOS desktop
- getpaseo/paseo#7645: plugins can add items to sidebar workspace rows
- getpaseo/paseo#6220: clients and plugins can see an agent's background work
- FSH-only (upstreamable): plugin and SDK agent handles read an agent's provider subagents (`agents.ref(id).providerSubagents.list()/subscribe()`, gated on `features.providerSubagents`) and the heartbeats that prompt it (`agents.ref(id).heartbeats.list()`). Event subscriptions take an optional `providerSubagentFilter` (parent agents, update kinds) so a subagent subscription receives only its agent's changes, gated on `features.providerSubagentEventFilter`
- getpaseo/paseo#9307: `agent.turn.after` drops the always-empty `timeline` from the SDK type, so plugins reading it fail typecheck instead of silently seeing no reply; `latestTurn()` in `@getpaseo/plugin/server` reads the turn
- FSH-only (upstreamable): **Collapse turns** folds a turn started from a plugin-drawn message, such as an Asks answer ("chose …"). Before, a plugin row never hosted a folded turn, and in history without turn IDs it didn't start a turn, so the previous turn's reply folded into it. A plugin row carries `replacesTurnTrigger` when the row it replaced started a turn (a user message, heartbeat or agent message)
- FSH-only (upstreamable): each row in the subagents list shows how long the child has worked, ticking while it runs. Idle time before a resume doesn't count
- FSH-only (upstreamable): the subagents list behind the composer pill groups children by what they ask of you: Failed (with Retry all and per-row Retry), Needs input, Working, then Done, folded while anything else is listed. Each group clears on its own, so clearing Done never archives a failure. Facts every sibling shares (agent type, model, effort) drop out of the row subtitles
- FSH-only (upstreamable): a turn that ends while provider subagents still run doesn't notify or mark the agent unread; the wake turn after they report back does, or the held-back finish fires 5 s after the last subagent settles when no wake turn starts (#72)
- FSH-only (upstreamable): a Claude turn that ends on a usage limit or API error fails instead of finishing, so its workspace shows Failed rather than Ready to review, or Working when its agent reported work in progress. Claude Code reports these as a `success` result with `is_error` set. The limit reply stays the only error row, so the paseo-limits card still shows once
- FSH-only (upstreamable): a failed agent shows a **Failed** pill above its composer with the error and **Retry**, which sends the host's resume prompt. When turns fail on a network or provider outage (DNS, connection reset, 5xx, overloaded, but not usage limits), a sidebar callout offers **Retry all** across every workspace. The command palette's **Retry failed agents** retries every failed agent, usage limits included. Any retry or resume that doesn't reach an agent (its host isn't connected, or the host refused the message) names it in an error toast. `classifyAgentError` in `@getpaseo/protocol/agent-error-kind` sorts the error text
- FSH-only (upstreamable): forking a chat gives the new agent the images from the history (up to the 10 most recent, 5 MB each) as real images after the chat summary. Before, it only got a link to the temp file
- FSH-only (not upstream yet): an idle agent's background work (a background shell, a `Monitor` watch) keeps its workspace in Working instead of Done
- FSH-only (upstreamable): host setting **Chat titles** (Settings → Agents, `agents.chatTitles`) picks how a new chat is named: **First prompt** (the default, as before), **Generated once** (a short title from the first message, through the call that names worktree branches) or **From the agent** (follows the title the agent keeps for its session, Claude Code's `ai-title`, read after each turn; until the agent writes one, and for agents that never do, the chat gets a generated title). Renaming a chat stops automatic titles for it, and existing chats keep theirs. The setting covers chats started from the app or CLI; chats that agents, schedules or the Hub start keep the title they pass. Gated on `features.chatTitles`
- FSH-only (not upstream yet): host setting for the mode an agent switches to after plan approval, per provider (Claude, Codex), under host Settings → Agents. Applies to approvals from the app, MCP and CLI
- FSH-only (upstreamable): **Resume agents after restart** is on by default, so agents that were mid-turn when the host stopped resume with the resume prompt. Idle agents waiting on background work (subagents, background shells, monitors) that the stop killed resume too, with the killed work listed under the prompt (graceful stops only: the list is taken at shutdown). Hosts that turned it off (`agents.resumeOnStartup: false`) keep it off
- FSH-only (upstreamable): approving a Claude plan from Bypass offers **Implement with Auto mode** as the highlighted action, next to **Implement with Bypass**, when the host can run Auto
- FSH-only (not upstream yet): changed images in the Changes diff and commit diffs show a before/after preview instead of "Binary file" (PNG, JPEG, GIF, WebP, BMP up to 8 MB per side). getpaseo/paseo#1813 tried this upstream and was closed; discussion getpaseo/paseo#5689 tracks it
- FSH-only (upstreamable): F-Droid builds link the app's own native modules (`packages/app/modules`); before, `paseo-scroll` was never linked and the build failed to compile
- FSH-only (upstreamable): hovering a sidebar workspace row shows an Archive button beside its menu, so archiving takes one click. Off by default; turn it on under Show > Archive button in the sidebar's display menu. Desktop and web only; touch keeps the menu
- FSH-only (upstreamable): a sidebar workspace row shows a grey pencil before its title while a chat open in it holds an unsent message (text or attachments), so a half-written prompt isn't lost behind a workspace switch. The project icon keeps its status badge
- FSH-only (upstreamable): the pull request number in a sidebar workspace row is information, not a link. Clicks meant for the row landed on it and opened the PR in the browser or GitHub app; the hover card still opens it
- FSH-only (not upstream yet): project categories. Put each project in a category from its menu or its settings page (Settings → Projects → project), then pick a category in the Workspaces header so the sidebar shows only that category's projects. Categories are stored per device
- FSH-only (not upstream yet): pinned projects. **Pin project** in a project's menu puts it in **Pinned projects** at the top of New workspace, narrowed to the category selected in the Workspaces header. A card picks the project and its last agent's setup, like a recent project card, and Recent projects leaves pinned ones out. Pins are stored per device
- FSH-only (not upstream yet): docs and a `paseo-run` skill for running a branch, or testing a plugin, next to the Paseo you work in
- FSH-only (upstreamable, getpaseo/paseo#8373): Linux desktop notifications play a sound when **Play sound** is on. Electron sends them without a sound hint, so GNOME and KDE stayed silent; they now go through `notify-send` with `sound-name:message-new-instant`, and the notification server plays it (Do Not Disturb and per-app sound settings apply). Without `notify-send` the silent Electron banner shows as before. getpaseo/paseo#8370 proposes the same idea upstream
- FSH-only (upstreamable): Settings → Notifications has a **Sound** picker under **Play sound** on desktop. macOS lists `~/Library/Sounds`, `/Library/Sounds` and `/System/Library/Sounds` (Electron `sound`); Linux lists the freedesktop sound theme (notify-send `sound-name`). Picking one plays a preview; **Default** keeps the system sound. Windows shows no picker: Electron can't name a toast sound
- FSH-only: macOS builds are signed with a self-signed FSH certificate instead of ad hoc, so folder-access answers survive updates (see Install below)
- FSH-only: the desktop app's update callout installs new FSH builds through `scripts/install-fsh.sh`, on macOS (DMG) and Fedora (RPM) (see Install below)
- FSH-only: the desktop app installs test builds (prereleases of PRs and of the weekly rebase branch) from Settings → About → **Test builds** or the command palette (**Install test build**), and goes back with **Back to stable**. Update prompts stay quiet while a test build runs (see Build below)
- FSH-only: Settings → About has no **Release channel** picker. FSH builds update from GitHub's latest release, which has no beta channel
- FSH-only (upstreamable): the desktop update callout offers **Install when idle**: the update installs once no workspace on the local host has been running or waiting on a permission prompt for 15 seconds. Settings → About → **Install updates when idle** does this for every update
- FSH-only (upstreamable): while a desktop update is ready, the command palette lists **Update Paseo**. It asks for confirmation, then installs and restarts. Otherwise the palette lists **Check for Paseo updates**, which runs the check and reports the result in a toast
- FSH-only (upstreamable): **Create PR** in a feature branch's git menu sends the workspace's agent a prompt to commit, push and open the PR, instead of the daemon writing the PR on its own. The daemon builds the prompt (`checkout.pr.agent_prompt.*`, also `workspaces.ref(id).pullRequestPrompt()` for plugins) with the base branch, the repo's `pull_request_template.md` and the project's Pull request prompt from `paseo.json`. **Create PR & Merge** sends the same prompt plus steps to get CI green and merge. It goes to the focused agent, else the most recently active one, among the workspace's root agents as workspace status counts them, so an agent launched from another workspace qualifies. With no agent in the workspace, either opens a new agent tab with the prompt filled in. Shown until the branch has a PR
- FSH-only (upstreamable): workspace diffs show unpushed and behind counts (`↑1 ↓327`) in the composer pill and the Changes header, opening a sync card (upstream, uncommitted files, unpushed commits, commits to pull, next step); a branch both ahead and behind its remote offers Pull and push as the primary action
- FSH-only (not upstream yet): `app-main` worktree service runs the branch's web app against your main daemon, to review UI changes with real workspaces and no restart
- FSH-only (upstreamable): the app automatically applies plugin updates per connected host using the daemon's validated preview/apply. Only failures show a sidebar retry callout; directory-installed plugins stay untouched
- FSH-only (upstreamable): `openScreen` and `navigation.openPluginScreen` take an optional `workspaceId`. The plugin screen then opens as a tab in that workspace instead of over the app, so a review stays one tab away from its agent. Older hosts ignore the field. Timeline items get the agent's `workspaceId` so chat cards can pass it. With `location: "explorer"` the tab opens in the workspace's Explorer sidebar, so a review sits beside its reviewer chat; plugins check `screenTabLocations` for it. Entering a workspace that way keeps that tab selected instead of switching Explorer to the tab for its first attention item
- FSH-only (upstreamable): plugin screens get an optional `setTitle({ label, tooltip? })` prop that replaces the registered title in the screen header and its workspace tab. A tab keeps it in its persisted state across reloads, so two review tabs read `#115 …` and `#114 …` instead of both "Review"
- FSH-only (upstreamable): plugin timeline items and button popovers get `navigation` (`openAgent`, `openWorkspace`, `openBrowser`), like screens and panels, so a plugin card in the chat can open the agent it just created

- FSH-only (upstreamable): agents whose turn a daemon restart or crash cut short, and that the host won't resume by itself, are marked interrupted; the sidebar then offers **Resume all**. With recovery on (the default) the callout appears only for agents whose automatic resume failed, so an update restart asks nothing. It is the manual side of upstream's restart recovery: the same agents, and the same prompt (Host settings → Agents, default `Resume working.`), which upstream sends by itself only when you turn recovery on
- FSH-only (upstreamable): workspace scripts work when the daemon's shell is fish, nu or PowerShell. paseo.json commands are POSIX `sh`; for those shells Paseo runs them through `/bin/sh` instead of typing them into the shell

- FSH-only (upstreamable): `paseo.json` service commands run through `bash -c '…'`, so workspace scripts start when the login shell is fish (the daemon types commands into `$SHELL`, and they use bash syntax)
- FSH-only (upstreamable): `agents.create` with `worktree: { mode: "checkout-pr" }` takes an optional `projectPath` (`owner/name` on GitHub) naming the repo the PR lives in. Without it the daemon asks `gh repo view`, which picks the `upstream` remote over `origin` when no gh default is set, so a PR on origin was looked up in the wrong repo
- FSH-only (upstreamable): when a workspace's pull request turns merged, the daemon fetches origin right away instead of on its 3-minute background fetch, so the composer pill stops counting the squash-merged branch as uncommitted work within one PR status poll
- FSH-only (upstreamable): auto-archive after a PR merge skips a workspace while one of its agents is running, instead of archiving it and killing the run. It isn't retried: the workspace stays until you archive it or its git state changes
- FSH-only (not upstream yet): plugin servers read pull request state through the daemon with `paseo.changeRequests.read(urls)`: number, title, state, draft, mergeable, review decision, checks and head SHA per URL, from the same batched GraphQL reader as `subscribe_change_request`, cached 30 seconds. GitHub only for now. Gated on `server_info.features.changeRequestsRead`
- FSH-only (upstreamable): an existing workspace can move into or out of the background (`workspace.background.set`, `workspaces.ref(id).setBackground()` for plugins), so a plugin can show a hidden workspace in the sidebar once you start working in it. Gated on `server_info.features.workspaceBackgroundSet`
- FSH-only (upstreamable): a workspace with one agent shares one name with it. When the workspace's title is generated, an agent still carrying its prompt-derived name takes the workspace's title, and an agent with its own title names the workspace instead. `paseo run --title X --new-workspace …` creates the workspace with that title, so the sidebar stops showing the branch. Titles set by hand are never overwritten
- FSH-only (upstreamable): PR status polling finds a PR opened inside a GitHub fork (like `fullstackhouse/paseo`). It used to look only in the fork's parent, so a branch whose PR was opened after the workspace started kept showing **Create PR** and never offered **Archive** once merged
- FSH-only (upstreamable): on Android, a vertical `ScrollView` from `@getpaseo/plugin/client/react-native` scrolls the focused input above the keyboard, as settings pages do. Before, typing an Asks reply on a phone happened under the keyboard
- FSH-only (not upstream yet): a permission prompt wakes a snoozed workspace only if it is still open 1.5 s later, so a prompt a plugin answers by itself (paseo-status allowing `status_set`) leaves the snooze alone
- FSH-only (not upstream yet): snooze a workspace from its menu (until tonight, tomorrow morning, next week, a typed time such as `fri 14:00`, `2h` or `2026-11-20 9:30`, or until you wake it). It moves to a collapsed **Snoozed** section at the bottom of the sidebar, unpins, and stops notifying; agents keep running. Host Settings → Workspaces picks what a permission prompt does to it: wake it (default), count it on the Snoozed header, or stay silent. Plugins see `snoozedAt`/`snoozedUntil` on workspace snapshots and `workspaces.ref(id).setSnoozed()`. Gated on `server_info.features.workspaceSnooze`. Turning on **Continue work when it ends** in the Snooze menu also tells the workspace's agent to continue when the snooze ends (`wakePrompt`, gated on `features.workspaceSnoozeWakePrompt`). Plugins can report that a snoozed workspace needs you (`workspaces.ref(id).reportNeedsYou()`, gated on `features.workspaceAttentionReport`). The report follows the same setting as a permission prompt, so paseo-status wakes a workspace once its work waits on you or is done. Sending a message to one of its agents (typed or spoken) wakes it too; a message from another agent, a plugin nudge, a Hub follow-up or **Resume all** after a daemon restart does not
- FSH-only (not upstream yet): scheduled runs that need you. A run is marked **Needs you** when its agent stops on a permission prompt, when it fails, or when a plugin flags it through the `schedule.run.finish.before` hook (Asks flags runs that leave open asks). Its workspace is kept instead of archived. The Schedules sidebar row shows a count, and the Schedules screen lists these runs under Needs you with **Open** and **Dismiss**. Archiving the run's workspace dismisses it too. A run that stops on a permission prompt used to be recorded as failed and archived. Runs carry an optional `attention`, schedule summaries carry `attentionRuns`, and `schedule.run.resolve.request` dismisses a run. Gated on `server_info.features.scheduleRunAttention`
- Fork-only (upstreamable): archiving a worktree workspace with an open pull request asks first, like uncommitted changes and unpushed commits already do. The dialog names the PR (`Open pull request #42`, `Open merge request !7` on GitLab); merged and closed PRs archive without asking
- FSH-only (upstreamable): the Explorer sidebar keeps one width across workspaces instead of a width per workspace, so switching workspaces no longer resizes it. Existing per-workspace widths migrate to the most recently added one

- FSH-only (not upstream yet): composer plugins can opt into a tab in the existing resizable Explorer sidebar on desktop; clicking the badge shows or closes it. Existing plugins retain anchored popovers, and compact layouts retain bottom sheets. Asks opts in.
- FSH-only (upstreamable): plugins can open another plugin's screen (`navigation.openPluginScreen`, checked with `navigation.hasPluginScreen`), so a paseo-prs row can open its review in paseo-inbox
- FSH-only (upstreamable): MCP `create_schedule`/`update_schedule` take `archiveOnFinish` and `isolation`, and `paseo schedule create`/`update` take `--archive-on-finish`/`--no-archive-on-finish` and `--isolation`, so runs can stay in the sidebar without the app. Before, `update_schedule` dropped an unknown `archiveOnFinish` without an error
- FSH-only (upstreamable): a schedule's **View runs** menu item lists its runs newest first, each with its status, start time, how long it took and the error if it failed. Tapping a run opens the agent it started
- FSH-only (upstreamable): Codex agents learn about `alwaysLoad` MCP servers (plugin tools like `status_set`, `ask_create`, `prs_link`). Codex defers every MCP tool behind its tool search and has no per-server eager setting, so the daemon names these servers in the developer instructions and tells the agent to load their tools before its first reply. Before, Codex agents rarely used them: 20% created asks and 3% published a status card, against 92% and 72% for Claude
- FSH-only (upstreamable): a Claude agent started through node or bun gets the env Paseo built for it. `buildSelfNodeCommand` rebuilt it on top of the daemon's own env, so a daemon running inside Claude Code passed `CLAUDECODE` and `CLAUDE_CODE_ENTRYPOINT=sdk-cli` back to its agents after they were stripped
- FSH-only (upstreamable): stdio MCP servers started by Codex receive `PASEO_AGENT_ID`. Codex starts them with only a few default variables, so plugin bridges such as Asks couldn't tell which agent was calling and fell back to guessing by working directory, which failed when two agents ran in one worktree. The daemon lists the variable in each server's `env_vars`
- FSH-only (upstreamable): **Collapse tool calls** is the default chat display. Upstream defaults new installs to Collapse turns and maps existing ones from the legacy tool call preference to Full or Collapse tool calls; a one-time settings migration moves every existing install to Collapse tool calls, and picking another display afterwards sticks
- FSH-only (upstreamable): Cmd+K finds archived workspaces and agents through History search, labelled **Archived** and ranked after active rows that match as well. Workspace and agent rows match like History (typo-tolerant), and rank by how well every query word matched before recency, so a title matching each word beats letters scattered through a branch name
- FSH-only (upstreamable): a workspace whose worktree was deleted, for example by its own agent, is archived together with its agents and terminals on the next reconciliation pass, once none of its agents is running. Before, its agents stayed idle and every message to them failed with `Working directory does not exist`, so a plugin like Asks lost the human's click. A missing directory inside Paseo's worktrees root counts as deleted even when the workspace's project is rooted at that same directory
- FSH-only (not upstream yet): a finished turn in a background workspace notifies nobody (no push, no in-app alert); the plugin that started it notifies instead. Errors and permission prompts still notify
- FSH-only (upstreamable): a **Lineage** tab in the Explorer sidebar lists the focused agent's parents and the agents it started, with the workspace each runs in; clicking one opens it. It's added once per workspace the first time a parent or child runs in another workspace, and stays closed once you close it. Also in the Explorer + menu. Detaching a subagent records its former parent (`paseo.detached-from`), so it stays in Lineage marked "Detached"
- FSH-only (not upstream yet): **Ready to review** stays until you send the agent a prompt or choose **Mark as read**. Opening, focusing or leaving the chat no longer clears it. Errors still clear on view. Upstream declined a setting for this (getpaseo/paseo#9155; discussion getpaseo/paseo#4495); getpaseo/paseo#2892 did the same and was closed unmerged
- FSH-only (not upstream yet): opening a workspace without naming a tab (sidebar, Command Center, a shortcut, a workspace link) focuses an agent waiting on a permission prompt, then one that failed, and otherwise shows the tab you left (agent, terminal, file or plugin). Ready to review no longer takes focus on entry: it stays after a visit, so the oldest finished agent kept winning over the tab you were on. A named tab (notification, link to an agent, plugin `openAgent`) still opens that tab
- FSH-only (upstreamable): a Paseo worktree with no commits of its own shows **Archive workspace** as its main git action, not **Update from <base>**. Its work is done or went to another repo, so there is nothing to update
- FSH-only (upstreamable): after a squash or rebase merge, the Changes panel and the diff badge stop counting the branch's merged commits and show only work that isn't in base yet. Before, a merged branch kept its full diff until it was archived

- FSH-only (not upstream yet): desktop can show the Explorer sidebar when you enter a workspace. Settings → Open location → **Entering a workspace opens the Explorer sidebar**: Never, When something needs you (default), Always. Something needs you means a permission prompt, a failed agent, failing PR checks, a PR ready to merge or merged, or a plugin's workspace summary item (`addWorkspaceSummaryItem`, used by Asks). Explorer opens on that tab; hiding it keeps it hidden in that workspace until something new needs you
- FSH-only (not upstream yet): an **Overview** tab in the desktop Explorer sidebar answers what's the goal and status (a plugin's `status` card, with its optional `goal` in its own section above and, while blocked, its optional `blockedBy` PRs, people and other blockers as **Waiting on** under it; a row opens its link), and what's my move (permissions, plugin `entries` such as asks, one open at a time, failures, and Archive once the PR merged or the status card says done and nothing else in the workspace still runs or reports open work, or **Uncommitted changes** with a link to Changes when only those hold Archive back; no other git steps or failing checks, since the agent handles git), then **Pull requests** for information: a plugin's `pullRequests` list (paseo-prs: the branch's PRs, their stack and linked PRs) or else the branch's PR, five shown with **Show all** for the rest and merged ones folded, and "No PR yet" with what a PR would propose. Between them a **Tree** shows where the workspace sits: its ancestor workspaces root first, itself (with its agent count when it has several), and its children (those needing you first), each generation indented behind a ↳; then the workspaces and agents it is **Blocked by** and the workspaces whose blocked status names it (**Blocking**). It's added once per workspace, first in the rail. Below Your move, **In progress** lists what moves without you: plugins' `inProgress` entries (asks the agent took on, flagged "nothing moving" when nothing could move them for 10 minutes, opened in place with the plugin's `EntryComponent`) and agents with a running turn, working subagents or background work, oldest change first. Archive waits while any entry is in progress. The status card shows its age ("· updated 8h ago") and warns "Nothing is running in this workspace." when it says Working over an idle workspace
- FSH-only (upstreamable): New workspace drafts you leave unsent, forks from **Fork chat from here** included, are listed under **Drafts** at the top of the sidebar. A draft joins the list once you leave its screen and then stays in place, highlighted while open; the list is ordered by when each draft first appeared in this session, so typing doesn't reorder it (after a restart it starts from last edit). A row shows the project and the first line of the text; clicking it reopens the draft and hovering shows a discard button. Before, a fork's draft kept its text but nothing led back to it once you switched to another workspace. A fork's chat history stays in memory only, so after an app restart its draft reopens without it
- FSH-only (upstreamable): the New workspace screen lists your most recently used projects on the selected host as **Recent projects** cards, under the composer on desktop and above the fields on mobile. Each card shows the setup the project's last agent ran with (model, mode, thinking); choosing a card selects the project and applies that setup in one click. Recency is the latest prompt, or the newest workspace. The daemon saves each project's last prompted setup on the project (`projectLastAgentSetup`), so it survives archiving that agent and its workspace; older hosts fall back to open agents only
- FSH-only (not upstream yet): the sidebar groups idle workspaces by what their agents reported instead of by whether the last turn was read. Plugins set `workState` (`waiting`/`blocked`/`working`/`done`) and `needsYou` on workspace summary items; needs-you and waiting go to Ready to review, working to Working, done to Done, and blocked (work waiting on other workspaces, a reviewer or CI; working wins over it) to a **Blocked** group below the others, marked with a yellow pause glyph on its header and rows (the Overview status pill uses the same yellow). Hosts before `blocked` drop it and group the workspace by its turn. The desktop dock badge counts by this grouping, so Blocked and reported-Done workspaces don't count. Live state (a running turn, a failure, a permission prompt) still wins; a workspace held in Working only by an idle agent's background shells (e.g. a dev server it started) is grouped by the report too; a live Monitor watch keeps it in Working
- FSH-only (not upstream yet): plugins' `inProgress` entries group an idle workspace in the sidebar, by the rule Overview uses for "nothing moving". Stuck entries at least as many as moving ones put it in Ready to review with "N not moving"; machines moving any entry (CI on a watched PR, a live background job) put it in Working with "N in progress" and a still dot instead of the spinning ring; entries that all wait on a requested review (`waitingOnReview`, from paseo-asks) put it in Blocked with "awaiting review". They rank with the other summary items, so an open ask still wins and moving work beats a Done card
- FSH-only (not upstream yet): plugins send status cards as facts (`cards`, and `agentId` on summary entries) and the app decides whether a workspace needs you, works, or is blocked or done in one function for the sidebar, dock badge and Overview ([docs/workspace-attention.md](docs/workspace-attention.md)). A card waiting on you whose agent only holds an ask in progress reads blocked; one with no ask at all gets a named Your move row per agent. Items without `cards` keep their `workState`
- FSH-only (not upstream yet): **Move to** in a workspace's menu puts an idle workspace in Ready to review, Done or Blocked by hand, on every device. The move holds until an agent there starts a turn (the daemon clears it) or publishes a newer status; live state still wins. It replaces Mark as read / Mark as unread: Done also reads the workspace, Ready to review also marks it unread. It's offered whenever the turn is idle, including a workspace held in Working by a report or a dev server; while a turn runs, fails or waits on a permission it isn't, and Mark as read stays for a failed turn. Gated on `server_info.features.workspaceManualGroup`; older hosts keep the old items
- FSH-only (upstreamable): the HTML file preview inlines the `.css` stylesheets and `.js`/`.mjs` scripts a page links from its own folder, so a page split across files (design storyboards, `index.html` + `styles.css`) renders styled instead of as bare markup. Hidden files, other file types, symlinks that resolve outside the folder, and remote URLs are not inlined; the preview's CSP is unchanged
- FSH-only (upstreamable): a search field at the top of Settings finds sections and individual settings ("code font", "scrollback", "restart daemon") in the app's language and opens the section. The searchable settings are a list in `packages/app/src/screens/settings/search/settings-search-index.ts`; add new setting rows there
- FSH-only (upstreamable): website e2e serves GitHub release and repo fixtures from `e2e/registry-server.mjs` through an optional `GITHUB_API_URL` override, so CI no longer gets 500s when shared runners hit GitHub's unauthenticated rate limit
- FSH-only (upstreamable): creating a worktree workspace no longer waits for the source checkout's git status. When you picked no branch and the status hasn't loaded, the daemon resolves the default base itself. That status request took up to five minutes on a busy daemon while the create itself took seconds
- FSH-only (upstreamable): while a workspace is being created, the New workspace screen shows **Start another**. It clears the form for the next workspace and lets the first one finish in the background without navigating to it; it appears in the sidebar when ready
- FSH-only (upstreamable): the five-minute workspace reconciliation sweep runs its git processes at a new low priority, labelled `workspace-reconciliation:full` in metrics. On a host with 200 workspaces each sweep is about 2,000 processes, and status requests from the app used to stall 45–60s behind it
- FSH-only (upstreamable): bare `file://` URLs in Markdown (chat, asks, plugin Markdown) are links, like bare `http(s)://` URLs, and open at the line in a `#L42` or `:42` suffix. Before, `file:///Users/…/index.html` in prose stayed plain text unless written as `[label](file:///…)`
- FSH-only (upstreamable): a Markdown table right under a text line, with no blank line between (like `**Widgets**` then `| A | B |`), renders as a table in chat, asks and plugin Markdown. GitHub allows it; the engine only started a table on a paragraph's first line, so the whole table showed as pipes
- FSH-only (upstreamable): inline-code paths with spaces in a folder or file name (`~/Dropbox/my notes/plan.pdf`) are file links when they start at `/`, `~/` or a drive and end in a file name. Any whitespace used to rule a token out, so such paths stayed plain text. Commands and lists of paths (`cat ~/a.md`, `~/a.md ~/b.md`, `/x.sh --watch`) stay text
- FSH-only (upstreamable): starting a worktree workspace in a repository with no commits, such as a fresh clone of an empty GitHub repo, opens a sheet instead of failing with `Base branch not found: main`. **Create main** makes the branch HEAD names with an empty first commit, pushes it to origin when there is one, and starts the worktree; **Use local checkout** starts in the checkout itself, which needs no commit. The daemon rejects the worktree with `repository_has_no_commits`, and `checkout.create_initial_branch.request` (with `dryRun` to read the branch name first) creates the branch. Gated on `server_info.features.checkoutCreateInitialBranch`
- FSH-only (upstreamable): when the last workspace you used was archived on another device, **Workspace unavailable** offers **Home** and **New workspace** instead of an unlabelled **Back**, and the app forgets that workspace, so the next launch opens the home screen instead of the same dead end. Links to an archived workspace still show its screen
- FSH-only (upstreamable): a plugin's `navigation.openAgent` takes an optional `timelinePosition: { epoch, seq }` and opens the chat scrolled to that timeline entry, opening its collapsed turn, on web and desktop. paseo-asks uses it for **Show in chat**, which jumps to the ask in its agent's chat
- FSH-only (upstreamable): when the workspace you have open is archived from outside the app (a plugin's **Post & archive**, the `paseo` CLI, an agent's `archive_workspace`), the app opens **New workspace** for its project, as its own Archive button does. Before, the screen stayed on **Workspace unavailable**. Links and reloaded URLs to a workspace that was already archived still show that screen
- FSH-only (upstreamable, requested in getpaseo/paseo#4876): terminals on web and desktop have 8 px of padding on every side. The phone app draws its own grid and is unchanged
- FSH-only (upstreamable): the plugin compiler no longer rejects a plugin whose dependency declarations reference type packages that are not installed, such as `@anthropic-ai/sdk` probing several `undici-types` paths. TypeScript tolerates those; only a plugin's own missing type imports still fail the build.
- FSH-only (upstreamable): a plugin provider can name one of its plugin's settings screens (`settingsScreen` on `registerProvider`), and its row in Settings → Providers then shows **Configure**, which opens that screen. Provider snapshot entries carry an optional `settingsScreen: { pluginId, screenId }`; older hosts send none and the row looks as before
- FSH-only (upstreamable): plugins can open matching links inside Paseo (`addLinkHandler`). A click on a matching chat or Markdown link runs the plugin; right click or long press offers Open in Paseo, Open in browser and Copy link. paseo-inbox uses it for GitHub PR links
- FSH-only (upstreamable): the chat composer shows that it has focus: its border turns the accent colour while you type, in the message or in a quote and its comment, like the focus ring on other inputs. On web and desktop, hovering it raises the border one step (`surface4`). Read-only and disabled composers keep the resting border. Before, the composer frame never changed, unlike every other text input
- FSH-only (upstreamable): the composer's background tasks panel lists each task on two lines, a status mark, its title and `Shell · 1m 10s`, with Stop as an icon button revealed on hover (always shown on phones). Choosing a task opens its detail in place of the list: Back, the title, `Running · Shell · 1m 28s`, the start time, the full command in a selectable monospace block that scrolls when long, and a full-width **Stop**. Compact sheets open it as a page of the sheet. The host reports no output for background work, so the detail shows none

Keep this list in sync with what's merged into `fsh`.

## Install the desktop app and plugins (macOS, Fedora)

Requires macOS 13 (Ventura) or newer on Apple Silicon, or x86_64 Linux with `dnf` (Fedora, RHEL and derivatives).
One script installs the latest FSH release, links the `paseo` CLI, and installs or updates the
[FSH plugins](#fsh-plugins). Run it again to update:

```bash
curl -fsSL https://raw.githubusercontent.com/fullstackhouse/paseo/fsh/scripts/install-fsh.sh | bash
```

When a newer build is out, the script quits Paseo and stops the daemon before swapping the app, so run it when no agent
is mid-turn. It asks first; `--yes` skips the question. Every FSH build reports the same `0.13.0-beta.1`, so neither
the app nor the daemon notices a swap underneath it — that's why the script stops both. It records the installed
release tag in `~/.paseo/fsh-release` and does nothing when that matches the latest (`--force` reinstalls).
`--tag <tag>` installs that release instead, test builds included (`--tag fsh-test-4d2a5d0`).

macOS builds are signed with the self-signed FSH certificate "Paseo FSH" (not notarized, not a Developer ID), so macOS
remembers your answers to its folder-access prompts (Documents, Downloads, network volumes) across updates. Ad-hoc
builds asked again after every update. You don't need to trust the certificate. Its public half is
`.github/fsh-macos-signing.crt`; the `.p12` is in GCP Secret Manager (`paseo-macos-signing-p12{,-password}`) and in the
fork secrets `PASEO_MACOS_SIGNING_P12_{BASE64,PASSWORD}`. Rotating it makes every Mac ask once more.

To see which build you're running, open Paseo → About Paseo: it shows the commit (`Version 0.13.0-beta.1 (fsh.<sha>)`),
the build time, and links to the release and the commit.

On macOS it also removes the Homebrew `paseo-fsh` or upstream `paseo` cask if either is installed, since `brew upgrade`
would put its own build back. On Linux it installs the RPM with `dnf` (into `/opt/Paseo`, CLI at
`~/.local/bin/paseo`) and asks for your password through `sudo`. The RPM's release field carries the CI run number, so
each build is a `dnf` upgrade of the last. Your `~/.paseo` data and hosts are kept. Plugins you installed from a local directory are left
alone. `--no-plugins` skips the plugin step.

Once installed, Paseo checks every 30 minutes whether GitHub's latest release is newer than its own build (`fshBuild`,
the release tag stamped into the app). If it is, an **Update available** callout appears at the bottom of the sidebar.
**Install & restart** runs this script with `--yes` in the background and writes its output to `fsh-update.log` in
the app's log folder (`~/Library/Logs/Paseo`, `~/.config/Paseo/logs` on Linux). With no terminal to type a `sudo`
password into, the Linux install asks through `pkexec`'s desktop dialog. Releases from before the Linux build have no
RPM, so Linux installs aren't offered them. Settings → App updates runs the same check. If the app was replaced on
disk some other way, the callout offers a plain restart. Builds from before this updater have no stamp, so run the
script by hand once.

Then install at least one agent CLI (Claude Code, Codex) and `gh`, both signed in. Paseo runs them; it doesn't ship
one.

A DMG built before the `hardenedRuntime=false` fix dies at launch on macOS 26 with
`Library not loaded: @rpath/Electron Framework.framework/Electron Framework` and
`different Team IDs`. Download a newer DMG, or re-sign the installed copy ad-hoc:

```bash
codesign --force --deep --sign - /Applications/Paseo.app
```

That drops hardened runtime, which is what blocked the load. It also drops the
entitlements, including `com.apple.security.device.audio-input` — so prefer a newer
DMG if you use voice input.

## Install the Android app

Our own build of the mobile app, from `fsh`: package `house.fullstack.paseo`, installs next to
the store app. Push notifications go through our own Expo project (`@fullstackhouse/paseo-fsh`)
and Firebase (`fsh-paseo-push`, managed in fsh-monorepo `infra/paseo-push`): the daemon sends
the notification text (agent name, message preview) through Expo and Google.

**FSH people: install it from Google Play.** Open
**[the internal test invite](https://play.google.com/apps/internaltest/4701430887974252619)** on the
phone, accept it, then install "Paseo FSH" from the Play Store. It updates itself. You must be on
the "FSH" tester list in Play Console (ask Jacek) and signed in to Play with that
`@fullstack.house` Google account. Every push to `fsh` uploads a new build to that track
(`fsh-android.yml`). Then continue at step 3 below.

**Everyone else, or without Play:**

1. On the phone, open **[paseo-fsh-arm64.apk](https://github.com/fullstackhouse/paseo/releases/download/fsh-android-latest/paseo-fsh-arm64.apk)**,
   a link that always serves the newest build, or scan:

   <img src="docs/fsh/android-apk-qr.png" width="160" alt="QR code: Paseo FSH Android APK">

   **Automatic updates:** install [Obtainium](https://github.com/ImranR98/Obtainium) and add an app:
   source URL `https://github.com/fullstackhouse/paseo`, **Filter release titles by regular
   expression** `^Paseo Android \d`, **Filter APKs by regular expression** `paseo-fsh-.*-arm64\.apk`.
   The title filter matters: most releases here are desktop DMGs with no APK.

2. Allow installs from that app when Android asks.
3. Allow notifications when the app asks.
4. Add hosts as a direct connection: e.g. `jaceks-macbook-pro.tailc790a0.ts.net`, port `443`,
   SSL on, plus the daemon password. Tailscale must be on.

Play installs and APK installs are the same app signed with the same key (Play App Signing uses
our key), so either can update the other. Every build is signed with the FSH key (GCP Secret Manager: `paseo-android-keystore`,
`paseo-android-keystore-password`; GitHub secrets `PASEO_ANDROID_KEYSTORE_BASE64`,
`PASEO_ANDROID_KEYSTORE_PASSWORD`). Android only accepts updates signed with the same key, so
never rotate it casually.

## FSH plugins

These work on upstream Paseo too (0.12+). The [install script](#install-the-desktop-app-and-plugins-macos-fedora) enables plugins and installs all of them on the local daemon. On another daemon:

```bash
paseo daemon config set pluginsEnabled true && paseo daemon reload
paseo plugin install git:fullstackhouse/<plugin>
paseo plugin ls   # should show "running"
```

- [paseo-asks](https://github.com/fullstackhouse/paseo-asks): what agents need from you (decisions, PRs to merge, manual steps), as a list with answer buttons
- [paseo-status](https://github.com/fullstackhouse/paseo-status): a plain-language status card per agent, written by the agent
- [paseo-limits](https://github.com/fullstackhouse/paseo-limits): Retry and Log in buttons on usage-limit, login and connection errors
- [paseo-prs](https://github.com/fullstackhouse/paseo-prs): composer pills for an agent's PRs, with Create PR when there is none
- [paseo-inbox](https://github.com/fullstackhouse/paseo-inbox): drafts reviews of the PRs you're asked to review, read and posted from a review screen; idle until you add sources and rules in Settings → Plugins → paseo-inbox
- [paseo-claude-cloud](https://github.com/fullstackhouse/paseo-claude-cloud): a **Claude (cloud)** provider that runs agents in Anthropic's cloud sandboxes (Managed Agents API), billed at API rates rather than your Claude subscription, with a dollar cap per session; unavailable until you add an Anthropic API key in Settings → Providers → Claude (cloud) → Configure
- [paseo-github-cloud](https://github.com/fullstackhouse/paseo-github-cloud): a **GitHub Copilot (cloud)** provider that runs GitHub Copilot cloud agent tasks as agents and opens `github.com/<owner>/<repo>/tasks/<id>` links as agents with their history; uses your `gh` login

Agents that already existed when a plugin was installed don't get its MCP tools. Start a new agent.

## Working on the fork

- **Upstreamable change**: open the PR against `getpaseo/paseo` from your personal fork, then merge
  its branch into `fsh` and add it to the list above.
- **FSH-only change**: open a PR against `fsh` on this repo. CI runs on it.
- **Refresh**: rebase `fsh` onto the latest stable upstream release tag (`v*`, no prerelease), dropping patches upstream merged. Before dropping one as upstreamed, diff what it adds against upstream's version and search the [FSH plugins](#fsh-plugins) for callers of anything upstream left out (#69's `latestTurn()` and #122's plain error text were dropped this way, which would have broken Asks, Status and Limits). A Paseo schedule tries this every Sunday: a low-risk result lands on `fsh` by itself; anything else stays a draft PR for you to land. Keep the
  `fsh`-only commits (this file, the pointers at the top of
  `README.md` / `CLAUDE.md`, `.github/workflows/fsh-desktop.yml`, `.github/workflows/fsh-android.yml`, `.github/workflows/fsh-cli.yml`, `scripts/install-fsh.sh`,
  the `fsh` variant in `packages/app/app.config.js` and `plugins/with-fsh-release-signing.js`).
- **Build**: every push to `fsh` (except edits to this file, `README.md` or `docs/fsh/`) builds the DMG, the Linux RPM and the Android APK
  and publishes a release for the desktop pair and one for Android (`fsh-*`, `fsh-android-*`). The desktop release
  waits for both: if one build fails, nothing ships, so macOS and Linux stay on the same commit. For a flaky build, use
  **Re-run failed jobs**.
- **Servers**: the same pushes build the Linux CLI and daemon bundle (`fsh-cli-*`, `.github/workflows/fsh-cli.yml`). The FSH agent box pins one by tag and sha256.
  The build runs upstream's packaged-app smoke test first. You can also start it by hand:
  Actions → FSH desktop build → Run workflow.
- **Test builds**: prereleases with the DMG and RPM, which the latest release never points at.
  - A PR with the `deploy` label publishes `fsh-pr<N>-<sha>` on every push.
  - Every push to an `fsh-rebase-*` branch publishes `fsh-test-<sha>` (seven-character sha). Their PRs always conflict
    with `fsh`, and GitHub runs no `pull_request` workflow for a conflicting PR, so the label can't work there.
  - A manual run on any other branch publishes `fsh-test-<sha>`.

  Install one from Settings → About → **Test builds**, the command palette (type "test build"), or
  `install-fsh.sh --tag <tag>`. A test build stamps `fshBuild` as `pr<N>-<sha>` / `test-<sha>`, so the app knows it runs
  one: the update check stays quiet, and **Back to stable** (Settings, or **Back to stable build** in the palette)
  reinstalls the latest release. Closing a PR deletes its `fsh-pr<N>-*` builds and the `fsh-test-*` builds of its
  branch (`pull_request_target`, which runs for conflicting PRs too).

- **Upstream workflows**: they trigger on pushes to `main` and on `v*` tags, and need upstream's
  secrets. Don't push `main` or `v*` tags here. Our release tags are `fsh-*`.
