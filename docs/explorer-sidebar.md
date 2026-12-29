# Explorer sidebar and side pane

The Explorer sidebar and the side pane share panel implementations, but they have different shell
contracts.

| Surface          | Purpose                      | Lifecycle                                  |
| ---------------- | ---------------------------- | ------------------------------------------ |
| Explorer sidebar | Files and Changes navigation | Cmd+E shows or hides the dedicated dock    |
| Side pane        | Ordinary workspace content   | Created and closed like any workspace pane |
| Sheets           | Compact look-ups             | One tab each, on the app-wide sheet stack  |

## Panel host contract

Every panel registers its supported `PaneHost` values and presentation. Launchers derive
fixed-target labels and icons from that registration, filter by host, and never substitute one
panel type for another. Tab moves reject unsupported destinations, and placement resolves only to
a compatible pane.

Files and Changes are the Explorer defaults. Their panel manifests mark them as singletons,
so a pane’s + menu omits each while that pane already contains it. Closing one makes its menu
item available again. Other compatible tabs, including agents, terminals, files, and diffs,
can move between Explorer and main panes.
Keep panel implementations independent of either shell. `WorkspacePanelHost` owns mounting and
retention. The shared Explorer owns its tab rail; `ExplorerFrame` reads `trailing.placement`,
`trailing.width`, `trailing.minWidth`, and `trailing.containerWidth` directly from `ShellLayout`
(`useTrailingRegionLayout`) and owns visibility, activity, and close-gesture lifetime. Platform
adapters own drag handles and inset padding, with `ResizableDockFrame` restricting Reanimated
widths to active handle drags.
The host keeps three recently used tabs plus modified tabs; unmodified tabs beyond that budget
can remount. Native retained content stays live, while web chat uses its existing deferred Freeze.
Background workspaces retained in the workspace deck sit inside `ShellLayoutFreezeBoundary`, so
shell resizes do not rerender offscreen workspaces until they regain focus.

## Sheets

On compact layouts, files, subagents and plugin screens (an Inbox review) open in a sheet over the workspace, so the tab switcher
keeps only agents and terminals. A panel kind opts in with `compactSheet` in its manifest
(`packages/app/src/panels/panel-manifest.ts`), and the layout store's `openTab` decides between
sheet and tab, so callers open targets the same way on every layout. Each such sheet holds one
ordinary `WorkspaceTab` (`SheetTab` in the store) and is an `IsolatedBottomSheetModal` like every
other sheet in the app, so it sits on the one app-wide stack: a sheet opened from any sheet lands on
top of it, and closing the top sheet (drag, Close, backdrop, or Android Back) uncovers the one below.

Overview is the one panel with a sheet that no main pane hosts. A plugin's `open({ panelId:
"paseo/overview" })` shows it in a sheet on compact layouts even while the Explorer has its own Overview
tab, since that tab sits in a closed drawer; asking for the Explorer opens the drawer. With no pane to
become a tab in, the sheet closes when the layout widens.

Because that stack is app-wide and hidden workspace screens stay mounted, a sheet is not presented
until its workspace has been on screen. A target opened in a workspace before the user gets there
waits in the store and appears on arrival.

A subagent chosen from the subagents list is the exception. It opens as a page of the list's own
sheet and replaces the list in place: Back returns to the list, Close ends both, and Open parent
closes the list, landing on the pane the list was opened from. The store's `selectSheetTab` describes
the `SheetTab` a reveal would show without opening it, so the page never enters `sheetsByWorkspace`.
See [menus.md](menus.md#a-page-that-fills-the-sheet) for the page contract.

The store keeps `sheetsByWorkspace` in opening order and never reorders it, because moving a sheet
remounts its panel. Revealing a target that already has a sheet uncovers that sheet by closing the
ones above it, except ones holding unsaved work, which stay where they are. Opening a sheet as a tab
dismisses the sheets above it, since the tab would sit under them. The stack is not persisted.

Both kinds render the same `SheetPane` (`packages/app/src/screens/workspace/sheet-pane/`): the
header (icon, title, Back when there is a list to return to, Open as tab, Close), the pane, its
bottom inset, and its focus. Only the container differs, a workspace sheet in `sheet-tabs.tsx` or a
menu page in `sheet-pane/page.tsx`, so a fix to what a sheet shows lands in one place. The
container owns Android Back; the pane never subscribes to it.

Sheets are modal and cover both compact sidebars as well as the workspace. The header drags the
sheet through `SheetDragArea`, because the panel scrolls on its own and content panning would fight
it. Its trailing rail holds icon buttons only (`SheetHeaderIconButton`): Open as tab is the
full-screen glyph beside Close, so the title keeps its width. Compact sheets use the app overlay
host: a workspace-local host sits behind the app-level left sidebar. The sheet pane bridge
(`useSheetPaneBridge`) preserves existing editing sessions, caches, file-link resolution and
supported navigation context without moving their providers. Keep this capability at the workspace
boundary; new sheet callers must not assemble provider internals. Wide layouts retain local hosting
and pane geometry. Both hosts forward the same Gorhom modal queue; neither creates another stack.
See
[floating-panels.md Gotcha 7](floating-panels.md#gotcha-7--a-sheet-cannot-read-context-from-its-call-site).

A sheet holding unsaved work is never implicitly displaced; only its guarded close removes it.
Moving its tab to another host remounts the panel, and the file editor keeps unsaved text in the
mounted view, so the move would drop it. Widening the layout is the known exception: it still moves
the sheet's tab into a pane, and edits the autosave has not started writing are lost.

## Explorer sidebar

`packages/app/src/workspace-tabs/explorer-sidebar.ts` owns show, hide, toggle, and view selection.
One Explorer host stays beside the center column across compact overlays and docks. Keep its
providers and gesture roots at the same React position when width or appearance changes. The
workspace route preserves panel ancestry during appearance updates. Appearance-dependent leaves
subscribe to theme changes; the file editor reconfigures its existing editor theme compartment.
Ordinary leaf routes retain the stack appearance policy.
The shell is outside the workspace split canvas so it divides the full workspace, including the header. It has its own resize handle and one persisted width shared by every workspace, so switching workspaces never resizes it. Main-pane splits
never read or modify that width.

`packages/app/src/workspace-tabs/open-supporting-view.ts` owns semantic Changes and pull-request
opens. Compact and wide native layouts select the matching workspace tab in Explorer. Desktop Changes opens
follow the shared diff preference. Desktop pull requests use their Main panel, On the side, or
Explorer sidebar setting. Automatic PR discovery follows that preference once per workspace without
interrupting the user's work. Closing the tab opts that workspace out of future automatic opens,
even for a different PR; moving or reordering it remains the user's choice.
Callers request the content and never choose the shell.
The composer Changes pill is a two-stage desktop action: it first reveals Explorer on Changes, then
routes later presses to the working diff through the shared diff preference.

The persisted layout still contains the Explorer pane so tabs survive reloads. The renderer removes
that pane from the workspace split tree and docks it separately. Persisted identifiers retain the
literal `"explorer"` pane id and `explorerPaneIdByWorkspace` key for compatibility.

Explorer uses the shared workspace tab row and ordinary tab context menus. Files and Changes
hide their close buttons through the panel manifest; close them from the tab context menu.
Other tabs reveal the close control on hover. Compact layouts show no inline close on any tab,
since a narrow X beside the label is easy to hit by accident; the long-press menu closes it.
Compact tabs also keep their natural width and the rail scrolls as soon as they overflow, while
pointer layouts shrink tabs toward the clickable minimum first. A rail that scrolls never truncates.
The + menu opens compatible panels in the dock, including Agent and terminal profiles. Compact
layouts omit Diff from it because compact Changes shows each file's diff inline.
Web also supports dragging agents and terminals into Explorer.
Bulk-close actions apply only to the dock's tabs. Explorer tabs can be reordered and dragged
between compatible panes, but the dock cannot be split or maximized. Selecting an Explorer tab
does not change workspace focus. Web dragging shares the workspace drag scope; compact layouts
accept only reordering inside the source pane.

A composer plugin pill opts into an Explorer tab with `presentation: "side-panel"`.
Its identity is the plugin, button and agent. The badge closes the selected visible tab; otherwise
it reveals Explorer and selects that tab. Existing tabs in a main split move into Explorer when
opened from the badge. Resizing preserves the mounted form. The tab resolves the current button
registration independently of the chat; see the
[button lifecycle contract](../public-docs/plugins/reference.md#updates-and-lifecycle).
Compact pills keep their existing sheet.

Cmd+E shows or hides Explorer without changing its selected view. All layouts use the same
workspace tabs, launcher, and panel host. Below 600 points the shell is the swipeable Explorer
overlay; at 600 points and above it reserves width beside the workspace. Native docking keeps its
touch resize handle. Full workspace splits remain a separate web-only capability.

Desktop can also show Explorer when you enter a workspace: Settings → Open location → **Entering a
workspace opens the Explorer sidebar** (Never / When something needs you / Always, the default).
`packages/app/src/workspace-attention/` owns it. Attention items are pending permissions, plugin
workspace summary items with `needsYou`, failed agents, and the PR's failed checks, readiness to
merge, or merge. Each item has a key, and the first unseen one decides. **Explorer sidebar opens on** picks the tab.
Under **Overview**, the default, Explorer opens on Overview when its Your move lists the item. While an agent runs,
Your move hides PR items, so those open the PR tab instead, as does any item in a workspace whose Overview tab was
closed (`pickAttentionTab`). Under **The tab that needs you**, the item picks it:
the plugin's panel, the PR tab, or the current tab for agent items, whose tab lives in the main pane. The decision runs once per
entry, never while you stay. A navigation from outside the workspace that reveals an Explorer tab (a plugin screen opened
with `location: "explorer"`) skips it for the entry that follows, so the tab you asked for stays selected. Tab clicks
inside the workspace don't count (`workspace-attention/explicit-reveal.ts`). Hiding Explorer with the toggle records the keys present then
(`explorerAttentionByWorkspace`), so it stays hidden until a new key appears; under Always it otherwise
reopens on every entry.

The dock reserves at least 240 points (or the active panel's `minWidth`, derived once in
`useActiveWorkspaceExplorerIntent` for `ShellLayoutProvider`) and the workspace 360. App navigation
yields in the same synchronous `solveShellLayout` pass when it cannot share the remaining width
with both. This keeps a portrait tablet from rendering three unusably narrow columns or jumping
narrow-then-wide on open; widening restores navigation without changing its saved open state.

Compact panel gestures own overlay visibility; the workspace layout owns its tab selection and
contents on every platform. Explicit pane destinations bypass compact sheet placement, so choosing
a panel in Explorer's + menu keeps it there. Ordinary compact file and subagent look-ups still use
the sheet policy. Resolving an existing main tab reveals center immediately; a new file sheet
keeps Explorer underneath and closing the sheet uncovers it. Semantic navigation resolves the
actual destination before revealing it, including deduplicated targets.

Compact overlay selection and saved dock visibility are independent. Folding changes geometry,
not either mode’s visibility intent. Native workspace retention remains one workspace; web retains
up to ten with its existing inactive TTL.

PR discovery belongs to the active workspace: split layouts discover while active, and other
layouts discover while Explorer is active. The rail requests summary status; selected visible PR
content also requests timeline data. Inactive consumers read cached data without request demand.
Discovery uses ordinary PR tabs and their existing once-per-workspace close opt-out.

Overview is an Explorer-only singleton tab that summarizes the workspace on desktop
(`packages/app/src/panels/overview-panel.tsx`). It answers five questions in order, and shows each fact once. The design
is the storyboard in `.ai/prototypes/overview-v3/`; In progress and the Status age come from
`.ai/prototypes/overview-in-progress/`.

- **What is this?** The workspace name, then the status card's goal as its subtitle (the project name without one).
  No ⋯ menu: archive, editor and branch actions live in the workspace header and the sidebar.
- **Where does it stand?** The summary item that carries `status` (paseo-status), as one line: a dot and state word,
  then "· updated 8h ago" and the agent's summary. "Now" stays in the Status tab; next to the summary it repeated the
  same progress. When someone prompted an agent after the card's last update and no agent runs now, the line dims and
  says so. A Working card in a workspace that runs nothing (no agent turn, subagent or background work: the workspace
  isn't `running`) adds "Nothing is running in this workspace." in the warning tone: the agent forgot the card, or its
  work died. Without a card, nothing.
- **What do I do?** Your move: what waits on you, in the attention ladder's order (permission prompts, one row per
  plugin `entries` item such as an ask, failed agents), then Archive. Git steps and failing checks are not moves: the
  agent handles git, and the Pull requests section shows the facts. The first item is a card with its actions; the rest
  are one-line rows. A plain tool permission is answered in place with its own actions; plans and questions open the
  agent. A summary item with an `EntryComponent` renders its entries itself (`plugins/workspace-summary/entry-view.tsx`),
  so an ask is answered in place too. Archive is its own row, only once the work shipped: the branch PR merged, or a
  current status card says done (its PRs may live in other repos). It never shows while an agent runs, and only in a
  worktree or after a merge. It shows when the header's primary git action is Archive or a leftover pull, push or
  update from base; a commit or PR step means work that isn't in the PR yet, so Archive waits. A merged PR ends one agent's job, not the workspace's: while the host still counts the workspace running (an idle agent's background shell, monitor or subagent), the newest status card says working or blocked, the plugins' report is working, blocked or needs you, or a plugin lists anything in progress, Archive stays in the header (`isWorkStillOpen`, `deriveYourMove`). The report is the plugin's verdict, the same one that groups the sidebar, so it includes your open asks and the merged agent's own card. Live work holds Archive even when the report says done: paseo-status counts only agents with a card. The card holds it even after paseo-status stops believing it (a Working card with nothing live for 5 minutes). Archive also waits while a permission prompt or a failed agent is listed: their workspace status outranks running, so another agent's live work would no longer show. Your move shows no placeholder while Archive waits: In progress, below it, lists what it waits for. With nothing to do, nothing: no section and no "nothing needs you" line.
- **What moves without me?** In progress: what plugins' agents have taken on (`inProgress` entries, such as asks the
  agent works on) and the root agents with a running turn, working subagents or live background work
  (`agent.background_work.*`, gated on `features.agentBackgroundWork`). Under an agent, its subagents fold into one line
  worded like its track pill, and each background job gets its own line. Every time is "since it last changed": an
  entry's `updatedAt`, an agent's last activity, a job's start. Rows go oldest first across kinds (`deriveInProgress`),
  five, then Show all. An entry reads "nothing moving" in the warning tone when its agent runs no turn, the workspace
  has no live background work, it isn't `watched`, and it hasn't changed for 10 minutes. The workspace sidebar groups
  by the same rule (`workspace-status/moving.ts`; grouping in `public-docs/plugins/reference.md`). It sees no
  per-agent turns, so it counts a running workspace as live work: on such a row it never says "not moving". Pressing an agent or job line
  opens the agent; the subagents line opens the agent and its subagents list (`requestSubagentsTrackOpen`); an entry
  opens in place with the item's `EntryComponent`, which gets `nothingMoving`. One row is open across Your move and In
  progress (`openMoveKey`, `pinOpenMove`): the first Your move entry that expands, even below a permission prompt, until the human picks another; an In progress row never opens by itself. Hidden when nothing moves.
- **Context**: one-line facts the blocks above don't say, under a rule, and nothing when there are none: From (the
  nearest ancestor's workspace), Started (the workspaces the focused agent started), the PR or a branch with something
  to report, Agents when several root agents share the workspace, and plugin
  facts. Each lineage row carries one state word, from that workspace's status card, else its agents
  (`overview/model.ts`).

Summary items route by shape (`partitionSummaryItems`): `status` → Status, `needsYou` or `entries` → Your move,
`inProgress` → In progress, anything else → More. Entering a workspace adds the tab once, first in the rail. Like Files and Changes it has no inline
close; closing it from the tab menu opts that workspace out, as with Lineage. **Always** shows Explorer on it when nothing
needs you.

Lineage is an Explorer-only singleton tab that lists the focused agent's parents and the agents it
started, with the workspace each one runs in (`packages/app/src/panels/lineage-panel.tsx`). The
focused agent is the agent in the focused tab, else the workspace's most recently active root agent;
selecting the Lineage tab doesn't change it, because Explorer tabs never take workspace focus. The
sidebar shows nothing that links two workspaces, so the tab is added in the background, once per
workspace, the first time a relative runs in a different workspace. It uses the same close opt-out
as the PR tab (`lineageTabAutoOpenedByWorkspace`). Relatives come from parent labels already in
the session store, including `paseo.detached-from`, so a detached relative stays listed and is marked
"Detached". A parent the client hasn't loaded stays in the chain as "Not loaded".

## Side pane

`packages/app/src/workspace-tabs/open-beside.ts` owns content opened beside the user's work. The
layout store remembers one ordinary pane per workspace. The first side open creates a full-height
right split around the workspace root; later side opens reuse it. Only the `split-panes` layout
mode opens beside. Compact and single-pane layouts (touch tablets) open the same target in the main
pane, so callers never check whether splits render.

Removing a pane clears its remembered id; a later side open creates a new pane. The last visible
ordinary pane stays when its final tab closes and shows the New launcher. An empty workspace does
not automatically create an agent draft tab; choosing Agent opens one. Explorer cannot replace the
workspace canvas, even when visible. Restoring a saved layout enforces the same rule while preserving Explorer and saved
tab content. There is no hidden side-pane lifecycle.

Placement intent still controls existing tabs:

| Mode      | New target                  | Existing target                   |
| --------- | --------------------------- | --------------------------------- |
| `pane`    | opens in the requested pane | moves to the requested pane       |
| `prefer`  | opens in the requested pane | stays where the user placed it    |
| `focused` | opens in the focused pane   | focuses it where it already lives |
| `ambient` | opens in a compatible pane  | focuses it where it already lives |

Explicit **Open to Side** uses `pane`. Implicit opens use `prefer`, so a preference affects only a
new target and never yanks an existing tab out of a user-selected pane.

## Routing preferences

Desktop **Settings → Layout → Open location** has independent Main panel or On the side choices for
Explorer Files, diffs, chat files, files opened from diffs, and subagents. They default to Main
panel. Mobile ignores them.

Pull requests have a three-way open location: Main panel, On the side, or Explorer sidebar. Explorer
sidebar is the default. Compact layouts always open pull requests in Explorer regardless of this
desktop preference.

Panels request an implicit open through the narrow `openPreferredTarget(target, source)` pane
contract. Entry points outside panels use `openPreferredWorkspaceTarget`. Do not branch on a
specific shell inside a panel.
