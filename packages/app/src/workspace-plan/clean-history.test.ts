import { describe, expect, it } from "vitest";
import { cleanHistory } from "./clean-history";
import { timelineRows } from "./timeline";

const drawn = { id: "drawn", title: "All pages are drawn", state: "done" };

describe("cleanHistory", () => {
  it("keeps a good page as it is", () => {
    const page = {
      agentId: "a",
      timeline: [
        { kind: "start", at: 1, goal: "Print a booklet" },
        { kind: "finished", at: 2, milestone: drawn, earlier: true },
        { kind: "dropped", at: 3, milestones: [drawn] },
      ],
      earlierMissing: true,
      updates: [{ at: 3, state: "working", summary: "Inking" }],
      before: 4,
    };
    expect(cleanHistory(page)).toEqual(page);
  });

  it("drops what it can't draw, and what is left still draws", () => {
    const history = cleanHistory({
      timeline: [
        null,
        { kind: "added", at: 1 },
        { kind: "dropped", at: 1, milestones: [null] },
        { kind: "finished", at: 1 },
        { kind: "reopened", at: 1, milestone: { id: "x", title: 5, state: "left" } },
        { kind: "goal", at: 1, goal: {} },
        { kind: "goal", goal: "No time" },
        { kind: "renamed", at: 1 },
        { kind: "start", at: 1, goal: 7 },
      ],
      updates: [
        null,
        { at: 1, state: "working", summary: {} },
        { at: 1, state: "odd", summary: "x" },
      ],
      before: "3",
    });
    expect(history).toEqual({
      agentId: null,
      timeline: [{ kind: "start", at: 1 }],
      updates: [],
      before: null,
    });
    expect(timelineRows(history, null, false).map((row) => row.kind)).toEqual(["start"]);
  });

  it.each([undefined, null, "no", {}, { timeline: [] }])("refuses %j", (page) => {
    expect(() => cleanHistory(page)).toThrow("no history");
  });
});
