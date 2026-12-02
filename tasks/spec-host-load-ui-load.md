# Host load — cards (L, E)

Map: [spec-host-load-ui-map.md](./spec-host-load-ui-map.md). Spec: [spec-host-load.md](./spec-host-load.md).

## Area-wide

- **Who.** Someone running agents on one or more hosts who wants to know whether a host is overloaded and why.
- **Device.** Desktop first; the same pages render on mobile, the sidebar row sits in the drawer's footer.
- **Freshness.** Values refresh every 3 s while visible, and polling stops while the app is in the background.
- **Thresholds.** A meter turns warning at 80% and danger at 90%. Inline meters (sidebar, About) stay grey below
  80%; the Load page meters are always coloured.
- **Unknown.** A value the host could not read shows "—", never 0.
- **Old hosts.** A host without the feature shows "Update this host to see its load".
- **Permissions.** `daemon.read` on the host.

## L1 Load page (P1)

- **Short.** One host's CPU, memory and disks, and which workspace is using them.
- **Change.** New.
- **Extended.** Resources lists CPU (with cores and load average), Memory (used of total) and one row per disk
  holding Paseo's home or a workspace (used of total, free). Workspaces is a table of the processes the daemon and
  terminal worker started, grouped by the workspace whose directory they run in, highest CPU first. CPU is a share
  of one core, so 200% is two cores. "Paseo" is the daemon and terminal worker; "Other" is anything they started
  outside every workspace.
- **Feature.** `daemon.read`
- **Get here.** Host settings → Load; the sidebar meter; a host row on Settings → About.
- **Shows.** Title "Load"; Resources card with three meters; Workspaces section with an info tip and columns Name,
  CPU, Memory, Procs, Agents.
- **Scenarios.** A test suite pegs four cores in one worktree; a host at 94% memory with three agents running.
- **Variants.** Normal load; one workspace busy (CPU danger); several disks; a quiet host (only the Paseo row);
  first load; offline host; old host.
- **Edge cases.** The host could not read its load → "Unable to read host load" with the reason. Offline → "Host
  is offline". Old host → "Update this host to see its load". A Windows host shows Resources only, without
  Workspaces. Paseo and Other rows are not tappable.

## E1 Settings · About (P1)

- **Short.** Every host's load at a glance.
- **Change.** Changed — a Host load card is new above Connected hosts: one row per host with CPU, RAM and the
  fullest disk.
- **Extended.** Each row links to that host's Load page. Meters are grey until a value reaches 80%.
- **Get here.** Settings → About.
- **Shows.** Host load card: host name, then CPU, RAM and Disk meters with their percent. Connected hosts below,
  unchanged.
- **Variants.** Two hosts, one overloaded; one host offline; one host on an old version.
- **Edge cases.** An offline host shows "Host is offline" in place of its meters. An old host shows "Update this
  host to see its load".

## E2 Sidebar footer (P1)

- **Short.** The active host's CPU and RAM, always in view.
- **Change.** Changed — a Host load row is new above the footer icons, on by default.
- **Extended.** Shows the host of the active workspace, else the first connected host that reports load. Clicking
  it opens that host's Load page. Hidden while no connected host supports the feature.
- **Get here.** Always visible at the bottom of the sidebar.
- **Shows.** "CPU" bar and percent, "RAM" bar and percent, on one line.
- **Variants.** Normal; CPU in warning; CPU in danger; together with the Usage row.
- **Edge cases.** The active host goes offline → the row switches to the next connected host that reports load,
  or disappears when there is none.

## E3 Settings · Sidebar (P1)

- **Short.** Where the Host load row is hidden, shown or moved.
- **Change.** Changed — the Footer card lists a Host load row after Usage, shown by default.
- **Extended.** Same controls as every footer row: show/hide and move up/down. Hiding it is per device.
- **Get here.** Settings → Sidebar.
- **Shows.** Footer card: Usage (hidden), Host load (shown), plugin rows.
- **Variants.** Default; Host load hidden.
- **Edge cases.** None beyond the other footer rows.
