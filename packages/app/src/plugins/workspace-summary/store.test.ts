import { describe, expect, it } from "vitest";
import { HostHandlerStore } from "./status-handlers";
import { WorkspaceSummaryStore } from "./store";

const owner = {
  serverId: "s",
  pluginId: "paseo-asks",
  resolveText: (text: unknown) => String(text),
};

describe("WorkspaceSummaryStore", () => {
  it("groups items per workspace and keeps the array stable between unrelated changes", () => {
    const store = new WorkspaceSummaryStore();
    const one = store.add(owner, {
      id: "asks",
      workspaceId: "w1",
      title: "Asks",
      count: 1,
      needsYou: true,
    });
    store.add(owner, { id: "asks", workspaceId: "w2", title: "Asks" });
    const before = store.forWorkspace("s", "w1");
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ itemId: "asks", count: 1, needsYou: true });

    store.add({ ...owner, pluginId: "other" }, { id: "x", workspaceId: "w2", title: "X" });
    expect(store.forWorkspace("s", "w1")).toBe(before);

    one.update({ count: 2, key: "ask-2" });
    expect(store.forWorkspace("s", "w1")[0]).toMatchObject({
      count: 2,
      key: "ask-2",
      needsYou: true,
    });
  });

  it("removes an item and ignores updates after removal", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, { id: "asks", workspaceId: "w", title: "Asks" });
    item.remove();
    item.update({ needsYou: true });
    expect(store.forWorkspace("s", "w")).toEqual([]);
  });

  it("rejects a duplicate item for the same workspace and a missing workspace", () => {
    const store = new WorkspaceSummaryStore();
    store.add(owner, { id: "asks", workspaceId: "w", title: "Asks" });
    expect(() => store.add(owner, { id: "asks", workspaceId: "w", title: "Asks" })).toThrow(
      /Duplicate/,
    );
    expect(() => store.add(owner, { id: "asks", workspaceId: " ", title: "Asks" })).toThrow(
      /workspace id/,
    );
  });
  it("keeps a valid work state and clears it on null", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, {
      id: "status",
      workspaceId: "w",
      title: "Status",
      workState: "working",
    });
    expect(store.forWorkspace("s", "w")[0]?.workState).toBe("working");
    item.update({ workState: "blocked" });
    expect(store.forWorkspace("s", "w")[0]?.workState).toBe("blocked");
    item.update({ workState: null });
    expect(store.forWorkspace("s", "w")[0]?.workState).toBeUndefined();
    item.update({ workState: "bogus" as never });
    expect(store.forWorkspace("s", "w")[0]?.workState).toBeUndefined();
  });

  it("keeps a well-formed status and clears a malformed one", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, {
      id: "status",
      workspaceId: "w",
      title: "Status",
      status: { state: "blocked", summary: " Needs approval ", now: "", goal: " ", updatedAt: 5 },
    });
    expect(store.forWorkspace("s", "w")[0]?.status).toEqual({
      state: "blocked",
      summary: "Needs approval",
      updatedAt: 5,
    });
    item.update({ status: { state: "working", goal: " Ship it ", summary: "x", updatedAt: 6 } });
    expect(store.forWorkspace("s", "w")[0]?.status?.goal).toBe("Ship it");
    item.update({ status: { state: "bogus", summary: "x", updatedAt: 1 } as never });
    expect(store.forWorkspace("s", "w")[0]?.status).toBeNull();
    item.update({ status: { state: "done", summary: "", updatedAt: 1 } });
    expect(store.forWorkspace("s", "w")[0]?.status).toBeNull();
  });

  it("keeps well-formed milestones and steps, and no progress without a milestone", () => {
    const store = new WorkspaceSummaryStore();
    const status = { state: "working", summary: "x", updatedAt: 1 } as const;
    const pay = { id: "pay", title: " Buyers can pay ", state: "done", due: "", ref: " PR 7 " };
    const item = store.add(owner, {
      id: "status",
      workspaceId: "w",
      title: "Status",
      status: {
        ...status,
        done: ["Form built", " ", 4],
        next: "soon",
        progress: {
          done: 1,
          total: 2,
          was: Number.NaN,
          milestones: [
            pay,
            { ...pay, title: "Repeated id" },
            { id: "x", title: "Unknown state", state: "maybe" },
            { id: "mail", title: "Receipts are mailed", state: "left", due: "2027-01-02" },
          ],
        },
      } as never,
    });
    expect(store.forWorkspace("s", "w")[0]?.status).toEqual({
      ...status,
      done: ["Form built"],
      progress: {
        done: 1,
        total: 2,
        milestones: [
          { id: "pay", title: "Buyers can pay", state: "done", ref: "PR 7" },
          { id: "mail", title: "Receipts are mailed", state: "left", due: "2027-01-02" },
        ],
      },
    });
    item.update({ status: { ...status, progress: { done: 3, total: 3, milestones: [] } } });
    expect(store.forWorkspace("s", "w")[0]?.status).toEqual(status);
  });

  it("keeps well-formed blockers on a blocked status only", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, {
      id: "status",
      workspaceId: "w",
      title: "Status",
      status: {
        state: "blocked",
        summary: "Waiting",
        updatedAt: 1,
        blockedBy: [
          {
            kind: "pr",
            label: " #42 Fix ",
            detail: "open · checks failing",
            url: "https://github.com/a/b/pull/42",
            tone: "danger",
          },
          { kind: "agent", label: "Migrate", agentId: "a1", workspaceId: "w2", tone: "bogus" },
          { kind: "other", label: "Bad link", url: "javascript:alert(1)" },
          { kind: "ticket", label: "Unknown kind" },
          { kind: "person", label: " " },
        ] as never,
      },
    });
    expect(store.forWorkspace("s", "w")[0]?.status?.blockedBy).toEqual([
      {
        kind: "pr",
        label: "#42 Fix",
        detail: "open · checks failing",
        url: "https://github.com/a/b/pull/42",
        tone: "danger",
      },
      { kind: "agent", label: "Migrate", agentId: "a1", workspaceId: "w2" },
      { kind: "other", label: "Bad link" },
    ]);
    item.update({
      status: {
        state: "working",
        summary: "x",
        updatedAt: 2,
        blockedBy: [{ kind: "person", label: "Mo" }],
      },
    });
    expect(store.forWorkspace("s", "w")[0]?.status?.blockedBy).toBeUndefined();
  });

  it("keeps well-formed pull requests and the stale flag", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, {
      id: "prs",
      workspaceId: "w",
      title: "PRs",
      pullRequestsStale: true,
      pullRequests: [
        {
          id: "a",
          number: 231,
          title: " Tree ",
          url: "https://github.test/pull/231",
          state: "open",
          facts: "2 failing",
          tone: "danger",
        },
        {
          id: "a",
          number: 232,
          title: "Repeat",
          url: "https://github.test/pull/232",
          state: "open",
        },
        { id: "b", number: 58, title: "Linked", url: "javascript:alert(1)", state: "open" },
        { id: "c", number: 59, title: "Odd", url: "https://github.test/pull/59", state: "weird" },
        {
          id: "d",
          number: 60,
          title: "Plugin",
          url: "https://github.test/pull/60",
          state: "merged",
          repo: "paseo-prs",
          tone: "loud",
        },
      ] as never,
    });
    expect(store.forWorkspace("s", "w")[0]).toMatchObject({
      pullRequestsStale: true,
      pullRequests: [
        {
          id: "a",
          number: 231,
          title: "Tree",
          url: "https://github.test/pull/231",
          state: "open",
          facts: "2 failing",
          tone: "danger",
        },
        {
          id: "d",
          number: 60,
          title: "Plugin",
          url: "https://github.test/pull/60",
          state: "merged",
          repo: "paseo-prs",
        },
      ],
    });
    item.update({ pullRequests: [] });
    expect(store.forWorkspace("s", "w")[0]?.pullRequests).toEqual([]);
  });

  it("drops entries without an id or title", () => {
    const store = new WorkspaceSummaryStore();
    store.add(owner, {
      id: "asks",
      workspaceId: "w",
      title: "Asks",
      entries: [
        { id: "A4", title: "Backoff?", detail: " Decision " },
        { id: "", title: "No id" },
        { id: "A5", title: " " },
      ],
    });
    expect(store.forWorkspace("s", "w")[0]?.entries).toEqual([
      { id: "A4", title: "Backoff?", detail: "Decision" },
    ]);
  });

  it("keeps the first entry when ids repeat", () => {
    const store = new WorkspaceSummaryStore();
    store.add(owner, {
      id: "asks",
      workspaceId: "w",
      title: "Asks",
      entries: [
        { id: "A1", title: "First" },
        { id: "A2", title: "Other" },
        { id: " A1 ", title: "Repeat" },
      ],
    });
    expect(store.forWorkspace("s", "w")[0]?.entries).toEqual([
      { id: "A1", title: "First" },
      { id: "A2", title: "Other" },
    ]);
  });

  it("keeps valid in-progress entries and drops malformed ones", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, {
      id: "asks",
      workspaceId: "w",
      title: "Asks",
      inProgress: [
        {
          id: "A158",
          title: " PR #2104 ",
          waitingOn: " CI running ",
          tone: "success",
          agentId: "agent-1",
          watched: true,
          updatedAt: 100,
        },
        { id: "A159", title: "No time", updatedAt: Number.NaN },
        { id: "A160", title: " ", updatedAt: 1 },
        { id: "A158", title: "Repeat", updatedAt: 2 },
        // @ts-expect-error a plugin can send any tone
        { id: "A161", title: "Odd tone", tone: "loud", waitingOn: " ", updatedAt: 3 },
      ],
    });
    expect(store.forWorkspace("s", "w")[0]?.inProgress).toEqual([
      {
        id: "A158",
        title: "PR #2104",
        waitingOn: "CI running",
        tone: "success",
        agentId: "agent-1",
        watched: true,
        updatedAt: 100,
      },
      { id: "A161", title: "Odd tone", updatedAt: 3 },
    ]);
    item.update({ inProgress: [] });
    expect(store.forWorkspace("s", "w")[0]?.inProgress).toEqual([]);
  });

  it("keeps waitingOnReview only on a watched entry", () => {
    const store = new WorkspaceSummaryStore();
    store.add(owner, {
      id: "asks",
      workspaceId: "w",
      title: "Asks",
      inProgress: [
        { id: "A1", title: "Review", watched: true, waitingOnReview: true, updatedAt: 1 },
        { id: "A2", title: "Checks", watched: true, waitingOnReview: false, updatedAt: 1 },
        { id: "A3", title: "Unwatched", waitingOnReview: true, updatedAt: 1 },
        // @ts-expect-error a plugin can send anything
        { id: "A4", title: "Odd", watched: true, waitingOnReview: "yes", updatedAt: 1 },
      ],
    });
    expect(store.forWorkspace("s", "w")[0]?.inProgress).toEqual([
      { id: "A1", title: "Review", watched: true, waitingOnReview: true, updatedAt: 1 },
      { id: "A2", title: "Checks", watched: true, updatedAt: 1 },
      { id: "A3", title: "Unwatched", updatedAt: 1 },
      { id: "A4", title: "Odd", watched: true, updatedAt: 1 },
    ]);
  });

  it("keeps valid status cards, one per agent, and an entry's agent", () => {
    const store = new WorkspaceSummaryStore();
    const item = store.add(owner, {
      id: "status",
      workspaceId: "w",
      title: "Status",
      entries: [{ id: "A1", title: "Merge?", agentId: " agent-1 " }],
      cards: [
        {
          agentId: "agent-1",
          state: "waiting_on_you",
          updatedAt: 10,
          answered: true,
          live: true,
          lastLiveAt: 5,
          liveChildren: ["child", " "],
        },
        { agentId: "agent-1", state: "done", updatedAt: 20 },
        // @ts-expect-error a plugin can send any state
        { agentId: "agent-2", state: "sleeping", updatedAt: 1 },
        { agentId: "agent-3", state: "done", updatedAt: Number.NaN },
        { agentId: "agent-4", state: "working", updatedAt: 3, lastLiveAt: Number.NaN },
      ],
    });
    const [state] = store.forWorkspace("s", "w");
    expect(state?.entries).toEqual([{ id: "A1", title: "Merge?", agentId: "agent-1" }]);
    expect(state?.cards).toEqual([
      {
        agentId: "agent-1",
        state: "waiting_on_you",
        updatedAt: 10,
        answered: true,
        live: true,
        lastLiveAt: 5,
        liveChildren: ["child"],
      },
      { agentId: "agent-4", state: "working", updatedAt: 3 },
    ]);
    item.update({ cards: [] });
    expect(store.forWorkspace("s", "w")[0]?.cards).toEqual([]);
  });

  it("keeps a card's own status text, and the card without it when the text is malformed", () => {
    const store = new WorkspaceSummaryStore();
    const status = { state: "working" as const, summary: " Drawing pages ", updatedAt: 10 };
    store.add(owner, {
      id: "status",
      workspaceId: "w",
      title: "Status",
      cards: [
        { agentId: "agent-1", state: "working", updatedAt: 10, status },
        {
          agentId: "agent-2",
          state: "done",
          updatedAt: 11,
          status: { state: "done", summary: " ", updatedAt: 11 },
        },
      ],
    });
    expect(store.forWorkspace("s", "w")[0]?.cards).toEqual([
      {
        agentId: "agent-1",
        state: "working",
        updatedAt: 10,
        status: { state: "working", summary: "Drawing pages", updatedAt: 10 },
      },
      { agentId: "agent-2", state: "done", updatedAt: 11 },
    ]);
  });

  it("keeps the entry component across updates", () => {
    const store = new WorkspaceSummaryStore();
    const EntryComponent = () => null;
    const item = store.add(owner, { id: "asks", workspaceId: "w", title: "Asks", EntryComponent });
    item.update({ count: 1, EntryComponent: () => null } as never);
    expect(store.forWorkspace("s", "w")[0]?.EntryComponent).toBe(EntryComponent);
  });
});

describe("HostHandlerStore", () => {
  it("uses a host's newest handler and falls back to the one before when it stops", () => {
    const store = new HostHandlerStore<() => Promise<{ asked: number }>>();
    const older = async () => ({ asked: 1 });
    const newer = async () => ({ asked: 2 });
    let changes = 0;
    const unsubscribe = store.subscribe(() => {
      changes += 1;
    });

    const removeOlder = store.add("s", older);
    const removeNewer = store.add("s", newer);
    expect(store.forHost("s")).toBe(newer);
    expect(store.forHost("other")).toBeNull();

    removeNewer();
    expect(store.forHost("s")).toBe(older);
    removeOlder();
    expect(store.forHost("s")).toBeNull();
    expect(changes).toBe(4);
    unsubscribe();
  });
});
