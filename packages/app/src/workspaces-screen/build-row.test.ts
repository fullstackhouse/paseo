import type { PluginWorkspaceStatus } from "@getpaseo/plugin/client";
import { describe, expect, it } from "vitest";
import type { SidebarWorkspaceEntry } from "@/hooks/sidebar-workspaces-view-model";
import type { WorkspaceSummaryItem } from "@/plugins/workspace-summary/store";
import type { Agent } from "@/stores/session-store";
import { buildRow } from "./build-row";
import type { WorkspaceRow } from "./model";

const NOW = Date.UTC(2026, 0, 7, 12);
const labels = {
  permission: "Permission required",
  failed: "Stopped",
  unrecorded: "Unrecorded",
  finished: "See what it finished",
};

// Only the fields a row reads.
const entry = (patch: Partial<SidebarWorkspaceEntry> = {}) =>
  ({
    workspaceKey: "mac:booklet",
    serverId: "mac",
    workspaceId: "booklet",
    name: "Print the booklet",
    projectViewKey: "press",
    projectName: "Press",
    statusBucket: "running",
    statusEnteredAt: new Date(NOW),
    ...patch,
  }) as SidebarWorkspaceEntry;

const agent = (patch: Partial<Agent> = {}) =>
  ({
    id: "a1",
    status: "idle",
    pendingPermissions: [],
    lastUserMessageAt: null,
    archivedAt: null,
    ...patch,
  }) as Agent;

function statusItem(patch: Partial<PluginWorkspaceStatus> = {}): WorkspaceSummaryItem {
  const status = { state: "working", summary: "Inking", updatedAt: NOW, ...patch } as const;
  return {
    entryKey: 1,
    serverId: "mac",
    pluginId: "status",
    itemId: "status",
    workspaceId: "booklet",
    title: "Status",
    status,
    cards: [{ agentId: "a1", state: status.state, updatedAt: status.updatedAt, status }],
  };
}

const build = (patch: Partial<Parameters<typeof buildRow>[0]> = {}) =>
  buildRow({
    entry: entry(),
    hostLabel: "studio-mac",
    offline: false,
    items: [],
    agents: [agent()],
    markedDone: false,
    agentTitle: () => null,
    labels,
    ...patch,
  });

const titles = (row: WorkspaceRow) => row.moves.map((move) => move.title);

describe("buildRow", () => {
  it("has no status, and says since when, for an agent that never published one", () => {
    expect(build()).toMatchObject({
      status: null,
      agentId: null,
      hasAgent: true,
      group: "moving",
      moves: [],
      since: NOW,
    });
    expect(build({ agents: [agent({ archivedAt: new Date(NOW) })] }).hasAgent).toBe(false);
  });

  it("names every permission and ask you have to answer", () => {
    const permission = { id: "p1", name: "Bash", title: "Run the printer" };
    const row = build({
      entry: entry({ statusBucket: "needs_input" }),
      agents: [agent({ pendingPermissions: [permission] as Agent["pendingPermissions"] })],
      items: [
        {
          ...statusItem(),
          entryKey: 2,
          itemId: "asks",
          title: "Questions",
          status: undefined,
          cards: undefined,
          needsYou: true,
          entries: [
            { id: "Q1", title: "Which cover?" },
            { id: "Q2", title: "Which paper?" },
          ],
        },
      ],
    });
    expect(row.group).toBe("needs_you");
    expect(titles(row)).toEqual(["Run the printer", "Which cover?", "Which paper?"]);
    expect(row.moves.map((move) => move.entry?.entryId ?? null)).toEqual([null, "Q1", "Q2"]);
    expect(row.movesAreAsks).toBe(false);
  });

  it("falls back to the card's words, and to looking at the result", () => {
    const needsInput = entry({ statusBucket: "needs_input" });
    const waiting = statusItem({ state: "waiting_on_you", summary: "Pick a cover" });
    expect(build({ entry: needsInput, items: [waiting] })).toMatchObject({
      moves: [{ title: "Pick a cover", entry: { entryId: "a1" } }],
      movesAreAsks: true,
    });
    expect(build({ entry: entry({ statusBucket: "attention" }) })).toMatchObject({
      moves: [{ title: "See what it finished", entry: null }],
      movesAreAsks: false,
    });
    expect(
      titles(
        build({ entry: entry({ statusBucket: "failed" }), agents: [agent({ status: "error" })] }),
      ),
    ).toEqual(["Stopped"]);
  });

  it("is outdated once you replied after the card and the turn ended", () => {
    const replied = { lastUserMessageAt: new Date(NOW + 1) };
    expect(build({ items: [statusItem()], agents: [agent(replied)] }).outdated).toBe(true);
    const running = agent({ ...replied, status: "running" });
    expect(build({ items: [statusItem()], agents: [running] }).outdated).toBe(false);
    expect(build({ items: [statusItem()] }).outdated).toBe(false);
  });

  it("tells each waiting chat's own words when a workspace has several", () => {
    const item = statusItem({ state: "waiting_on_you", summary: "Pick a cover" });
    const older = { state: "waiting_on_you", summary: "Pick a paper", updatedAt: NOW - 1 } as const;
    item.cards = [
      ...(item.cards ?? []),
      { agentId: "a2", state: older.state, updatedAt: older.updatedAt, status: older },
    ];
    const row = build({
      entry: entry({ statusBucket: "needs_input" }),
      agents: [agent(), agent({ id: "a2" })],
      items: [item],
    });
    expect(titles(row).sort()).toEqual(["Pick a cover", "Pick a paper"]);
  });

  it("puts a snoozed workspace in Waiting and asks nothing of you", () => {
    const snoozed = entry({ statusBucket: "failed", snoozedAt: "2026-01-07T12:00:00Z" });
    const row = build({ entry: snoozed, agents: [agent({ status: "error" })] });
    expect(row).toMatchObject({ group: "waiting", moves: [] });
  });

  it("doesn't call work finished when its host is offline and its status is missing", () => {
    const idle = entry({ statusBucket: "done" });
    expect(build({ entry: idle }).group).toBe("ready");
    expect(build({ entry: idle, offline: true }).group).toBe("waiting");
  });
});
