# Specs

FSH specs and design research for the `fsh` fork of Paseo. Upstream has no `docs/specs/`, so these stay
`fsh`-only.

Naming: `SPEC-{NNN}-{YYYY-MM-DD}-{kebab-title}.md`, based on [SPEC-000-template.md](./SPEC-000-template.md).
The date is the day the spec was first written. Companion files share the spec's prefix and add a suffix, such
as the UI map and cards of a design atlas (`SPEC-{NNN}-{YYYY-MM-DD}-{kebab-title}-ui-map.md`,
`…-ui-<area>.md`, generated into `.ai/prototypes/<slug>/`). A spec that needs several documents is a folder
with the same name and a `README.md` (SPEC-011).

## Index

<!-- This table is the number-allocation ledger: take the next {NNN} from here and add
     your row in the same commit that creates the spec — otherwise parallel branches
     collide on the same number. -->

| SPEC                                                     | Date       | Title                                                         | Status                                     | Description                                                                                                                                                                                             |
| -------------------------------------------------------- | ---------- | ------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [001](./SPEC-001-2026-11-09-explorer-lineage.md)         | 2026-11-09 | Lineage tab in the Explorer sidebar                           | Implemented                                | One tab answers where a workspace came from and which agents it started, across workspaces (#65, #66)                                                                                                   |
| [002](./SPEC-002-2026-11-11-explorer-auto-open.md)       | 2026-11-11 | Open Explorer when entering a workspace                       | Implemented                                | Explorer opens when something in the workspace needs you, instead of staying hidden until toggled (#83)                                                                                                 |
| [003](./SPEC-003-2026-11-11-explorer-overview.md)        | 2026-11-11 | Overview tab in the Explorer sidebar                          | Implemented; layout superseded by SPEC-004 | Gathers what it takes to move a workspace forward into one Explorer tab (#82)                                                                                                                           |
| [004](./SPEC-004-2026-11-17-overview-v2.md)              | 2026-11-17 | Overview v2: where am I, what's the status, what's my move    | Implemented                                | Overview re-laid out around re-orienting on entering a workspace; storyboard in `.ai/prototypes/overview-v2/` (#111)                                                                                    |
| [005](./SPEC-005-2026-11-20-overview-simplify.md)        | 2026-11-20 | Overview, simplified: title → goal → status → your move       | Implemented                                | Removes repeats from SPEC-004 and puts the four things read on entry at the top; storyboard in `.ai/prototypes/overview-v3/` (#143)                                                                     |
| [006](./SPEC-006-2026-11-23-overview-tree.md)            | 2026-11-23 | Overview without git moves, with the workspace's tree and PRs | Implemented                                | Your move stops offering git steps the agents do; Overview shows the workspace tree and lists PRs at the end; atlas in `.ai/prototypes/overview-tree/` (#185)                                           |
| [007](./SPEC-007-2026-11-25-overview-in-progress.md)     | 2026-11-25 | Overview shows work in progress                               | Implemented                                | Overview lists work moving without the human: subagents, background shells, in-progress asks; atlas in `.ai/prototypes/overview-in-progress/` (#237, paseo-asks#91)                                     |
| [008](./SPEC-008-2026-11-25-sidebar-in-progress.md)      | 2026-11-25 | Sidebar groups a workspace by its work in progress            | Implemented                                | An idle workspace with work still in progress leaves Ready to review; atlas in `.ai/prototypes/sidebar-in-progress/` (#240, paseo-asks#92)                                                              |
| [009](./SPEC-009-2026-12-02-host-load.md)                | 2026-12-02 | Host load                                                     | Implemented                                | CPU, memory, disk and per-workspace usage per host, so an overloaded host and its cause show at a glance; atlas in `.ai/prototypes/host-load/` (#352, #355)                                             |
| [010](./SPEC-010-2026-12-02-continue-on-another-host.md) | 2026-12-02 | Continue on another host                                      | Stage 1 implemented; stage 2 Draft         | Fork or move a chat to another host without giving hosts authority over each other (#360, #365); stage 2, agents suggesting the move, is not built; atlas in `.ai/prototypes/continue-on-another-host/` |
| [011](./SPEC-011-2026-12-03-browser/README.md)           | 2026-12-03 | Browsers in Paseo: signed-in web tasks for agents             | Draft                                      | One place to resume browser work: today's browser, the approaches tried (#127, #133, #168, #170, #174) and their state; nothing built (#369)                                                            |
| [012](./SPEC-012-2026-12-03-idle-cache-compaction.md)    | 2026-12-03 | Compact idle Claude agents before their prompt cache expires  | Draft                                      | `/compact` an idle agent with a large context before its 1h prompt cache expires                                          |
