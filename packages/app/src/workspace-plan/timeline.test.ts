import { describe, expect, it } from "vitest";
import type { PluginStatusTimelineEvent, PluginWorkspaceMilestone } from "@getpaseo/plugin/client";
import { timelineRows, VISIBLE_FINISHED } from "./timeline";

const m = (
  id: string,
  state: PluginWorkspaceMilestone["state"],
  extra: Partial<PluginWorkspaceMilestone> = {},
): PluginWorkspaceMilestone => ({ id, title: `Title ${id}`, state, ...extra });

const START: PluginStatusTimelineEvent = { kind: "start", at: 1, goal: "Sell gift cards" };

describe("timelineRows", () => {
  it("tells the job in order: how it started, what changed, what happens now, what is left", () => {
    const timeline: PluginStatusTimelineEvent[] = [
      START,
      { kind: "finished", at: 1, milestone: m("a", "done"), earlier: true },
      { kind: "goal", at: 2, goal: "Sell and redeem gift cards" },
      { kind: "added", at: 2, milestones: [m("c", "left"), m("d", "left")] },
      { kind: "dropped", at: 3, milestones: [m("x", "left"), m("y", "left")] },
      { kind: "goal", at: 4, goal: "Redeem gift cards" },
      { kind: "finished", at: 5, milestone: m("b", "done", { ref: "PR 7" }) },
      { kind: "reopened", at: 6, milestone: m("a", "current") },
    ];
    const progress = {
      done: 1,
      total: 3,
      milestones: [
        m("b", "done"),
        m("a", "current", { due: "2027-01-02" }),
        m("c", "left", { ref: "A4" }),
      ],
    };
    expect(timelineRows({ timeline }, progress, false).map(({ key: _key, ...row }) => row)).toEqual(
      [
        { kind: "start", at: 1, goal: "Sell gift cards", first: true },
        { kind: "done", at: null, title: "Title a" },
        { kind: "goal", at: 2, goal: "Sell and redeem gift cards", latest: false },
        { kind: "added", at: 2, count: 2 },
        { kind: "dropped", at: 3, title: "Title x" },
        { kind: "dropped", at: 3, title: "Title y" },
        { kind: "goal", at: 4, goal: "Redeem gift cards", latest: true },
        { kind: "done", at: 5, title: "Title b", ref: "PR 7" },
        { kind: "reopened", at: 6, title: "Title a" },
        { kind: "current", title: "Title a", due: "2027-01-02" },
        { kind: "left", title: "Title c", ref: "A4", due: null },
      ],
    );
  });

  it("folds the oldest finished ones, and unfolds them on request", () => {
    const finished = Array.from({ length: VISIBLE_FINISHED + 3 }, (_, index) => ({
      kind: "finished" as const,
      at: index + 2,
      milestone: m(String(index), "done"),
    }));
    const timeline = [START, ...finished];
    const rows = timelineRows({ timeline }, null, false);
    expect(rows.slice(0, 3)).toMatchObject([
      { kind: "start" },
      { kind: "fold", count: 3 },
      { kind: "done", title: "Title 3" },
    ]);
    expect(rows).toHaveLength(VISIBLE_FINISHED + 2);
    expect(timelineRows({ timeline }, null, true)).toHaveLength(timeline.length);
  });

  it("lists nothing left for work without an end", () => {
    const progress = { done: 9, milestones: [m("a", "current"), m("b", "left")] };
    expect(timelineRows({ timeline: [] }, progress, false).map((row) => row.kind)).toEqual([
      "current",
    ]);
  });

  it("says when the first updates are missing, and doesn't call the first goal the start", () => {
    const rows = timelineRows({ timeline: [START], earlierMissing: true }, null, false);
    expect(rows).toMatchObject([{ kind: "missing" }, { kind: "start", first: false }]);
  });

  it("ignores a kind of event it doesn't know", () => {
    const timeline = [START, { kind: "paused", at: 2 } as never];
    expect(timelineRows({ timeline }, null, false)).toHaveLength(1);
  });
});
