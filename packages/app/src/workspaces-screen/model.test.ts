import { describe, expect, it } from "vitest";
import {
  boardColumns,
  filterWorkspaceRows,
  groupWorkspaceRows,
  hostNotices,
  workspaceGroup,
  type WorkspaceRow,
} from "./model";

function row(name: string, patch: Partial<WorkspaceRow> = {}): WorkspaceRow {
  return {
    key: `mac:${name}`,
    serverId: "mac",
    workspaceId: name,
    name,
    projectKey: null,
    projectName: null,
    hostLabel: "studio-mac",
    offline: false,
    group: "moving",
    status: null,
    agentId: null,
    hasAgent: true,
    outdated: false,
    moves: [],
    movesAreAsks: false,
    waitsFor: [],
    due: null,
    since: null,
    ...patch,
  };
}

const namesOf = (rows: readonly WorkspaceRow[]) => rows.map((r) => r.name);
const layout = (rows: WorkspaceRow[], by: "status" | "project") =>
  groupWorkspaceRows(rows, by).map((section) => [section.key, section.rows.map((r) => r.name)]);

describe("workspaceGroup", () => {
  const group = (patch: Partial<Parameters<typeof workspaceGroup>[0]>) =>
    workspaceGroup({
      bucket: "done",
      snoozed: false,
      markedDone: false,
      cardState: null,
      ...patch,
    });

  it.each([
    ["needs_input", "needs_you"],
    ["failed", "needs_you"],
    ["attention", "needs_you"],
    ["running", "moving"],
    ["waiting", "moving"],
    ["blocked", "waiting"],
    ["done", "ready"],
  ] as const)("puts the sidebar's %s in %s", (bucket, expected) => {
    expect(group({ bucket })).toBe(expected);
  });

  it("keeps an idle workspace with unfinished work out of Ready to close", () => {
    expect(group({ cardState: "working" })).toBe("waiting");
    expect(group({ cardState: "done" })).toBe("ready");
    expect(group({ cardState: "working", markedDone: true })).toBe("ready");
    expect(group({ statusUnknown: true })).toBe("waiting");
  });

  it("doesn't ask for you while it is snoozed", () => {
    expect(group({ bucket: "attention", snoozed: true })).toBe("waiting");
  });
});

describe("boardColumns", () => {
  it("keeps a column for every status, in order, with the rows sorted as in the list", () => {
    const columns = boardColumns([
      row("new", { since: 20 }),
      row("old", { since: 10 }),
      row("done", { group: "ready" }),
    ]);
    expect(columns.map(({ group, rows }) => [group, namesOf(rows)])).toEqual([
      ["needs_you", []],
      ["moving", ["old", "new"]],
      ["waiting", []],
      ["ready", ["done"]],
    ]);
  });
});

describe("groupWorkspaceRows", () => {
  it("orders by status, then date, then the longest wait", () => {
    const rows = [
      row("done", { group: "ready" }),
      row("unknown", { group: "needs_you" }),
      row("also unknown", { group: "needs_you" }),
      row("new", { group: "needs_you", since: 20 }),
      row("old", { group: "needs_you", since: 10 }),
      row("later", { group: "needs_you", due: "2027-01-02", since: 1 }),
      row("overdue", { group: "needs_you", due: "2026-12-22", since: 30 }),
      row("moving"),
    ];
    expect(layout(rows, "status")).toEqual([
      ["needs_you", ["overdue", "later", "old", "new", "also unknown", "unknown"]],
      ["moving", ["moving"]],
      ["ready", ["done"]],
    ]);
  });

  it("puts the project with the most urgent row first", () => {
    const home = { projectKey: "home", projectName: "home" };
    const orbit = { projectKey: "orbit", projectName: "orbit" };
    const rows = [
      row("a", { ...orbit, group: "moving" }),
      row("b", { group: "waiting" }),
      row("c", { ...home, group: "ready" }),
      row("d", { ...home, group: "needs_you" }),
    ];
    expect(layout(rows, "project")).toEqual([
      ["project:home", ["d", "c"]],
      ["project:orbit", ["a"]],
      ["project:", ["b"]],
    ]);
  });
});

describe("filterWorkspaceRows", () => {
  const all = { serverId: null, query: "", matchesCategory: null };
  const rows = [
    row("Leaking roof", {
      projectName: "home",
      status: { state: "working", summary: "s", updatedAt: 1, goal: "Get the repair paid" },
    }),
    row("CI bill", { serverId: "box", hostLabel: "build-box" }),
  ];
  const names = (filter: Parameters<typeof filterWorkspaceRows>[1]) =>
    filterWorkspaceRows(rows, filter).map((r) => r.name);

  it("matches every word against the name, goal, project and host", () => {
    expect(names({ ...all, query: " REPAIR home " })).toEqual(["Leaking roof"]);
    expect(names({ ...all, query: "build" })).toEqual(["CI bill"]);
    expect(names({ ...all, query: "repair build" })).toEqual([]);
  });

  it("keeps a category's rows from every host, without those in no project", () => {
    const placed = [
      row("a", { projectKey: "home" }),
      row("b", { projectKey: "home", serverId: "box" }),
      row("c", { projectKey: "orbit" }),
      row("d"),
    ];
    const matchesCategory = (key: string) => key === "home";
    expect(filterWorkspaceRows(placed, { ...all, matchesCategory }).map((r) => r.name)).toEqual([
      "a",
      "b",
    ]);
  });

  it("keeps one host's rows", () => {
    expect(names({ ...all, serverId: "box" })).toEqual(["CI bill"]);
  });
});

describe("hostNotices", () => {
  const notices = (patch: Partial<Parameters<typeof hostNotices>[0]>) =>
    hostNotices({
      hosts: [
        { serverId: "mac", label: "studio-mac" },
        { serverId: "box", label: "build-box" },
      ],
      rows: [row("a")],
      offlineIds: new Set(),
      failedIds: new Set(),
      ...patch,
    });

  it("names an offline host only when none of its workspaces are listed", () => {
    expect(notices({ offlineIds: new Set(["mac", "box"]) })).toEqual([
      { serverId: "box", label: "build-box", kind: "offline" },
    ]);
  });

  it("names a host whose workspaces didn't load, with or without rows", () => {
    expect(
      notices({ failedIds: new Set(["mac", "box"]) }).map((n) => [n.serverId, n.kind]),
    ).toEqual([
      ["mac", "failed"],
      ["box", "failed"],
    ]);
  });

  it("says nothing while every host is online and loaded", () => {
    expect(notices({})).toEqual([]);
  });
});
