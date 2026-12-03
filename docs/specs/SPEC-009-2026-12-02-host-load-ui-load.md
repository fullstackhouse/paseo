# Host load — cards (L, E)

Map: [SPEC-009-2026-12-02-host-load-ui-map.md](./SPEC-009-2026-12-02-host-load-ui-map.md). Spec: [SPEC-009-2026-12-02-host-load.md](./SPEC-009-2026-12-02-host-load.md).

## Area-wide

- **Who.** Someone running agents on one or more hosts who wants to know whether a host is overloaded and why.
- **Device.** Desktop first; the same pages render on mobile, the Hosts menu opens from the drawer's footer.
- **Freshness.** Values refresh every 3 s while visible (the Hosts menu only while it is open), and polling stops while the app is
  in the background.
- **Thresholds.** A meter turns warning at 80% and danger at 90%. About's inline meters stay grey and the Hosts menu's
  figures stay muted below 80%; the Load page meters are always coloured.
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
  outside every workspace. Each Resources row (CPU, Memory, every disk) charts its last hour under its reading, over
  a fixed one-hour window, 0–100%, from one reading every 10 s; the line breaks where readings are missing or more
  than 30 s apart. A "1 h ago … Now" axis closes the card. The reading turns warning at 80% and danger at 90%.
  Hovering a chart turns its row's reading into the time and value under the pointer. Until two readings exist, or
  on a host too old to keep history, the rows show bars instead and there is no axis.
- **Feature.** `daemon.read`
- **Get here.** A Connected hosts row on Settings → About; host settings → Load.
- **Shows.** Title "Load"; Resources card, one row per resource: label, live reading, a 48px chart of the last
  hour (bars without history), and the row's hint; Workspaces section with an info tip and columns Name,
  CPU, Memory, Procs, Agents.
- **Scenarios.** A test suite pegs four cores in one worktree; a host at 94% memory with three agents running.
- **Variants.** Normal load; one workspace busy (CPU danger); several disks; a quiet host (only the Paseo row);
  first load; offline host; old host; a full hour of charts with a gap; a chart hovered (time · value).
- **Edge cases.** The host could not read its load → "Unable to read host load" with the reason. Offline → "Host
  is offline". Old host → "Update this host to see its load". A Windows host shows Resources only, without
  Workspaces. Paseo and Other rows are not tappable. Fewer than two readings, or a host too old to keep history →
  bars in the rows and no axis, as in s1–s9.
- **Unused states.** s12 (collecting readings: the bars show until two readings exist, as in normal load).

## E1 Settings · About (P1)

- **Short.** Every host's load at a glance, in the Connected hosts list.
- **Change.** Changed — each Connected hosts row gains a line of CPU, RAM and Disk meters under the host name, and
  the whole row opens that host's Load page.
- **Extended.** Disk is the host's fullest disk. Meters are grey until a value reaches 80%. The row highlights on
  hover. The version stays on the right.
- **Get here.** Settings → About.
- **Shows.** About card, unchanged. Connected hosts: per host its name, then "CPU [bar] 13% RAM [bar] 47% Disk
  [bar] 68%", and its version on the right.
- **Variants.** Two hosts, one overloaded; one host offline; one host on an old version.
- **Edge cases.** An offline host shows no meters; its row says "Offline" where the version was. A host too old to
  report shows "Update this host to see its load" under its name.

## E4 Hosts menu (P1)

- **Short.** Each host's CPU and RAM, one click from anywhere.
- **Change.** Changed — each host row gains "CPU 11% RAM 47%" before its gear button.
- **Extended.** The popover opened by the server icon in the sidebar footer. Figures are small and muted, and a
  value turns warning at 80% and danger at 90%. They refresh only while the menu is open. Clicking a row still
  switches host; the gear opens that host's settings, where Load is one section.
- **Get here.** The server icon in the sidebar footer.
- **Shows.** Per host: status dot, host name, its address truncated in muted text, CPU and RAM, gear button.
  "Add host" below the rows.
- **Variants.** Normal; one host with CPU in danger; a host offline or too old, without figures.
- **Edge cases.** An offline host, or one too old to report, shows no figures; the row is otherwise unchanged.
