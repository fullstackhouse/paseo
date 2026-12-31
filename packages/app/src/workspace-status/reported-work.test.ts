/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  workspaceSummaryStore,
  type WorkspaceSummaryItem,
} from "@/plugins/workspace-summary/store";
import { WORKING_GRACE_MS } from "./attention";
import {
  applyManualGroup,
  applyReportedWork,
  createReportedWorkLookup,
  isStatusDecidedByReport,
  useReportedWorkLookup,
} from "./reported-work";

let nextKey = 0;
function item(fields: Partial<WorkspaceSummaryItem>): WorkspaceSummaryItem {
  return {
    entryKey: nextKey++,
    serverId: "s",
    pluginId: "paseo-status",
    itemId: "status",
    workspaceId: "w",
    title: "Status",
    ...fields,
  };
}

const at = new Date("2026-11-12T10:00:00Z");

describe("applyReportedWork", () => {
  it("moves an unread finished turn to Working while the agent says it is still working", () => {
    expect(applyReportedWork({ status: "attention", enteredAt: at }, "working")).toEqual({
      status: "running",
      enteredAt: at,
    });
  });

  it("moves an unread finished turn to Done when the agent says it is done", () => {
    expect(applyReportedWork({ status: "attention", enteredAt: at }, "done").status).toBe("done");
  });

  it("raises a read workspace to Ready to review while something waits on the human", () => {
    expect(applyReportedWork({ status: "done", enteredAt: at }, "needs_you").status).toBe(
      "attention",
    );
  });

  it("moves a finished turn waiting on other workspaces, a reviewer or CI to Blocked", () => {
    expect(applyReportedWork({ status: "attention", enteredAt: at }, "blocked")).toEqual({
      status: "blocked",
      enteredAt: at,
    });
    expect(applyReportedWork({ status: "done", enteredAt: at }, "blocked").status).toBe("blocked");
  });

  it("never overrides live state", () => {
    for (const status of ["running", "failed", "needs_input"] as const) {
      const base = { status, enteredAt: at };
      expect(applyReportedWork(base, "done")).toBe(base);
      expect(applyReportedWork(base, "blocked")).toBe(base);
    }
  });

  it("lets the report group a workspace held Running only by background work", () => {
    const base = { status: "running" as const, runningFromBackgroundWork: true, enteredAt: at };
    expect(applyReportedWork(base, "needs_you")).toEqual({ status: "attention", enteredAt: at });
    expect(applyReportedWork(base, "done").status).toBe("done");
    expect(applyReportedWork(base, "working")).toBe(base);
    expect(applyReportedWork(base, null)).toBe(base);
  });

  it("moves a workspace whose agent waits on a watcher to Ready to review while it needs you", () => {
    const base = { status: "waiting" as const, enteredAt: at };
    expect(applyReportedWork(base, "needs_you")).toEqual({ status: "attention", enteredAt: at });
  });

  it("keeps a workspace whose agent waits on a watcher in Waiting for any other report", () => {
    const base = { status: "waiting" as const, enteredAt: at };
    for (const reported of ["working", "blocked", "done", null] as const) {
      expect(applyReportedWork(base, reported)).toBe(base);
    }
  });

  it("lets any report group a workspace waiting only on background shells", () => {
    const base = { status: "waiting" as const, runningFromBackgroundWork: true, enteredAt: at };
    expect(applyReportedWork(base, "needs_you").status).toBe("attention");
    expect(applyReportedWork(base, "blocked").status).toBe("blocked");
    expect(applyReportedWork(base, "done").status).toBe("done");
  });

  it("keeps turn state when nothing is reported", () => {
    const base = { status: "attention" as const, enteredAt: at };
    expect(applyReportedWork(base, null)).toBe(base);
  });
});

describe("createReportedWorkLookup", () => {
  it("folds per host and workspace", () => {
    const lookup = createReportedWorkLookup([
      item({ workspaceId: "a", workState: "working" }),
      item({ serverId: "other", workspaceId: "a", workState: "done" }),
      item({ workspaceId: "b", needsYou: true }),
    ]);
    expect(lookup("s", "a")).toBe("working");
    expect(lookup("other", "a")).toBe("done");
    expect(lookup("s", "b")).toBe("needs_you");
    expect(lookup("s", "c")).toBeNull();
  });
});

describe("isStatusDecidedByReport", () => {
  it("holds for Ready to review and Done when something was reported", () => {
    expect(isStatusDecidedByReport({ status: "attention" }, "working")).toBe(true);
    expect(isStatusDecidedByReport({ status: "attention" }, "needs_you")).toBe(true);
    expect(isStatusDecidedByReport({ status: "done" }, "needs_you")).toBe(true);
    expect(isStatusDecidedByReport({ status: "done" }, "done")).toBe(true);
  });

  it("leaves the turn in charge without a report or for live states", () => {
    expect(isStatusDecidedByReport({ status: "attention" }, null)).toBe(false);
    expect(isStatusDecidedByReport({ status: "done" }, undefined)).toBe(false);
    for (const status of ["running", "failed", "needs_input"] as const) {
      expect(isStatusDecidedByReport({ status }, "done")).toBe(false);
    }
    expect(
      isStatusDecidedByReport({ status: "running", runningFromBackgroundWork: false }, "done"),
    ).toBe(false);
  });
});

describe("applyManualGroup", () => {
  const movedAt = "2026-11-12T10:00:00.000Z";
  const moved = (group: "attention" | "done" | "blocked") => ({ group, setAt: movedAt });

  it("puts an idle workspace in the group it was moved to, over the turn and the report", () => {
    const turn = { status: "attention" as const, enteredAt: at };
    expect(applyManualGroup(turn, turn, moved("done"), null)).toEqual({
      status: "done",
      enteredAt: at,
    });
    const reported = applyReportedWork(turn, "working");
    expect(applyManualGroup(turn, reported, moved("blocked"), null).status).toBe("blocked");
    const read = { status: "done" as const, enteredAt: at };
    expect(applyManualGroup(read, read, moved("attention"), null).status).toBe("attention");
  });

  it("never overrides live state", () => {
    for (const status of ["running", "failed", "needs_input"] as const) {
      const base = { status, enteredAt: at };
      expect(applyManualGroup(base, base, moved("done"), null)).toBe(base);
    }
    const devServer = {
      status: "running" as const,
      runningFromBackgroundWork: true,
      enteredAt: at,
    };
    expect(applyManualGroup(devServer, devServer, moved("done"), null).status).toBe("done");
  });

  it("moves a workspace whose agent waits on a watcher", () => {
    const turn = { status: "waiting" as const, enteredAt: at };
    const shown = applyReportedWork(turn, "needs_you");
    expect(applyManualGroup(turn, shown, moved("done"), null).status).toBe("done");
  });

  it("ends once an agent status is written after the move", () => {
    const turn = { status: "attention" as const, enteredAt: at };
    const before = Date.parse(movedAt) - 1;
    const after = Date.parse(movedAt) + 1;
    expect(applyManualGroup(turn, turn, moved("done"), before).status).toBe("done");
    expect(applyManualGroup(turn, turn, moved("done"), after)).toBe(turn);
  });

  it("keeps the current status without a move", () => {
    const turn = { status: "attention" as const, enteredAt: at };
    expect(applyManualGroup(turn, turn, null, null)).toBe(turn);
  });
});

describe("createReportedWorkLookup with status cards", () => {
  it("groups a waiting card whose agent only holds an ask in progress as blocked", () => {
    const now = 1_000_000_000;
    const lookup = createReportedWorkLookup(
      [
        item({ cards: [{ agentId: "a", state: "waiting_on_you", updatedAt: now }] }),
        item({
          pluginId: "paseo-asks",
          itemId: "asks",
          inProgress: [
            {
              id: "A1",
              title: "Request review on PR #65",
              agentId: "a",
              watched: true,
              waitingOnReview: true,
              updatedAt: now,
            },
          ],
        }),
      ],
      now,
    );
    expect(lookup("s", "w")).toBe("blocked");
  });
});

describe("createReportedWorkLookup updatedAt", () => {
  it("gives the newest agent status time per workspace", () => {
    const status = (updatedAt: number) => ({ state: "done" as const, summary: "s", updatedAt });
    const lookup = createReportedWorkLookup([
      item({ workspaceId: "a", status: status(10) }),
      item({ workspaceId: "a", pluginId: "other", status: status(30) }),
      item({ workspaceId: "b", workState: "working" }),
    ]);
    expect(lookup.updatedAt?.("s", "a")).toBe(30);
    expect(lookup.updatedAt?.("s", "b")).toBeNull();
  });
});

describe("createReportedWorkLookup in-progress work", () => {
  const now = 1_000_000_000;
  const watched = (id: string, waitingOnReview = false) => ({
    id,
    title: id,
    watched: true,
    waitingOnReview,
    updatedAt: now,
  });

  it("folds in-progress work with the items under the existing rank", () => {
    const lookup = createReportedWorkLookup(
      [
        item({ workspaceId: "done-card", workState: "done" }),
        item({ workspaceId: "done-card", pluginId: "paseo-asks", inProgress: [watched("A1")] }),
        item({ workspaceId: "ask", needsYou: true }),
        item({ workspaceId: "ask", pluginId: "paseo-asks", inProgress: [watched("A1")] }),
        item({ workspaceId: "review", pluginId: "paseo-asks", inProgress: [watched("A1", true)] }),
        item({ workspaceId: "review", workState: "working" }),
      ],
      now,
    );
    expect(lookup("s", "done-card")).toBe("working");
    expect(lookup.items?.("s", "done-card")).toBe("done");
    expect(lookup("s", "ask")).toBe("needs_you");
    expect(lookup("s", "review")).toBe("working");
    expect(lookup.inProgress?.("s", "review")?.work).toBe("blocked");
    expect(lookup.inProgress?.("s", "nothing")).toBeNull();
  });

  it("keeps an idle agent's workspace working past ten minutes while its card is live", () => {
    const entry = { id: "A1", title: "t", agentId: "a", updatedAt: now - 30 * 60_000 };
    const card = { agentId: "a", state: "working" as const, updatedAt: now - 30 * 60_000 };
    const lookup = (live: boolean) =>
      createReportedWorkLookup(
        [
          item({ pluginId: "paseo-asks", inProgress: [entry] }),
          item({ cards: [{ ...card, ...(live ? { live } : {}) }] }),
        ],
        now,
      )("s", "w");
    expect(lookup(true)).toBe("working");
    expect(lookup(false)).toBe("needs_you");
  });

  it("ages entries by the time it was built, and counts a running or waiting workspace as live work", () => {
    const entry = { id: "A1", title: "t", updatedAt: now - 11 * 60_000 };
    const lookup = createReportedWorkLookup(
      [item({ pluginId: "paseo-asks", inProgress: [entry] })],
      now,
    );
    expect(lookup("s", "w", { status: "attention" })).toBe("needs_you");
    for (const status of ["running", "waiting"] as const) {
      expect(lookup("s", "w", { status, runningFromBackgroundWork: true })).toBe("working");
    }
    expect(
      createReportedWorkLookup(
        [item({ pluginId: "paseo-asks", inProgress: [entry] })],
        now - 60_000,
      )("s", "w"),
    ).toBe("working");
  });
});

describe("useReportedWorkLookup", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // The grace timer runs on the monotonic clock and Date.now() on the wall clock, which can step
  // back (an NTP correction after wake), so the timer can fire before Date.now() reaches its end.
  it("keeps regrouping after the grace timer fires before the wall clock reaches it", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const start = new Date("2026-12-10T06:56:00Z").getTime();
    vi.setSystemTime(start);
    const card = { agentId: "a", state: "working" as const, updatedAt: start, lastLiveAt: start };
    const registration = workspaceSummaryStore.add(
      { serverId: "s", pluginId: "paseo-status", resolveText: (text) => String(text) },
      { id: "status", workspaceId: "w", title: "Status", cards: [card] },
    );
    try {
      const { result } = renderHook(() => useReportedWorkLookup());
      expect(result.current("s", "w", { status: "attention" })).toBe("working");

      vi.setSystemTime(Date.now() - 2_000);
      act(() => {
        vi.advanceTimersByTime(WORKING_GRACE_MS);
      });
      // An hour on, with the plugin still reporting the same card.
      act(() => {
        vi.advanceTimersByTime(60 * 60_000);
        registration.update({ cards: [card] });
      });

      expect(result.current("s", "w", { status: "attention" })).toBeNull();
    } finally {
      registration.remove();
    }
  });
});
