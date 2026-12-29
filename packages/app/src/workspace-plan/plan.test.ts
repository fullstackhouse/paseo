import { describe, expect, it } from "vitest";
import type { PluginWorkspaceMilestone, PluginWorkspaceStatus } from "@getpaseo/plugin/client";
import { derivePlan, describeDue } from "./plan";

const list = (
  ...groups: [PluginWorkspaceMilestone["state"], number][]
): PluginWorkspaceMilestone[] =>
  groups.flatMap(([state, count]) =>
    Array.from({ length: count }, (_, index) => ({
      id: `${state}${index + 1}`,
      title: `${state} ${index + 1}`,
      state,
    })),
  );

const card = (patch: Partial<PluginWorkspaceStatus> = {}): PluginWorkspaceStatus => ({
  state: "working",
  summary: "Paying works",
  updatedAt: 1,
  ...patch,
});

describe("derivePlan", () => {
  it("names the last finished, the current and the next, and counts the rest", () => {
    const milestones = list(["done", 3], ["current", 1], ["left", 3]);
    const plan = derivePlan(card({ progress: { done: 3, total: 7, was: 6, milestones } }), 2);
    expect(plan.count).toEqual({ done: 3, total: 7, was: 6 });
    expect(plan.done).toEqual({ titles: ["done 2", "done 3"], earlier: 1 });
    expect(plan.now).toEqual({ kind: "text", text: "current 1", due: null });
    expect(plan.left).toEqual({ titles: ["left 1", "left 2"], more: 1 });
    expect(plan.segments.map((segment) => segment.state)).toEqual(
      milestones.map((milestone) => milestone.state),
    );
  });

  it("counts finished ones that were left out of a long list, in three stretches", () => {
    const milestones = list(["done", 30], ["current", 1], ["left", 9]);
    const plan = derivePlan(card({ progress: { done: 41, total: 51, milestones } }), 1);
    expect(plan.done.earlier).toBe(40);
    expect(plan.segments).toEqual([
      { state: "done", weight: 41 },
      { state: "current", weight: 1 },
      { state: "left", weight: 9 },
    ]);
  });

  it("shows no total for work without an end, and never calls it finished", () => {
    const plan = derivePlan(card({ progress: { done: 35, milestones: list(["done", 2]) } }), 1);
    expect(plan.count).toEqual({ done: 35, total: null, was: null });
    expect(plan.now).toBeNull();
  });

  it("says everything is finished once nothing is current or left", () => {
    const progress = { done: 2, total: 2, milestones: list(["done", 2]) };
    expect(derivePlan(card({ progress, now: "Tidying up" }), 1).now).toEqual({ kind: "finished" });
  });

  it("falls back to what the agent is doing between milestones, and takes the first date", () => {
    const left = { done: 0, total: 1, milestones: list(["left", 1]) };
    expect(derivePlan(card({ progress: left, now: "Reading" }), 1).now).toEqual({
      kind: "text",
      text: "Reading",
      due: null,
    });
    const [first, second] = list(["current", 2]);
    const current = [
      { ...first!, due: "2027-02-01" },
      { ...second!, due: "2027-01-05" },
    ];
    const plan = derivePlan(card({ progress: { done: 0, total: 2, milestones: current } }), 1);
    expect(plan.now).toEqual({ kind: "text", text: "current 1 · current 2", due: "2027-01-05" });
  });

  it("uses the card's own lists until the agent lists milestones", () => {
    const plan = derivePlan(card({ done: ["Form", "Checks"], now: "Tests", next: ["Ship"] }), 1);
    expect(plan).toEqual({
      count: null,
      segments: [],
      done: { titles: ["Checks"], earlier: 1 },
      now: { kind: "text", text: "Tests", due: null },
      left: { titles: ["Ship"], more: 0 },
    });
    expect(derivePlan(card({ state: "done" }), 1).now).toEqual({ kind: "finished" });
    expect(derivePlan(card(), 1).now).toBeNull();
  });
});

describe("describeDue", () => {
  it("is overdue only once the day has passed", () => {
    const now = new Date(2027, 0, 2, 23, 59);
    expect(describeDue("2027-01-02", now)).toEqual({ label: "Jan 2", overdue: false });
    expect(describeDue("2027-01-01", now)).toEqual({ label: "Jan 1", overdue: true });
    expect(describeDue("soon", now)).toBeNull();
  });
});
