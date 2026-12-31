import type { PluginWorkspaceStatus } from "@getpaseo/plugin/client";
import { describe, expect, it } from "vitest";
import type { WorkspaceMove } from "./model";
import { rowPlan } from "./row-plan";

const status = (patch: Partial<PluginWorkspaceStatus> = {}): PluginWorkspaceStatus => ({
  state: "waiting_on_you",
  summary: "The cover is yours to pick",
  updatedAt: 0,
  done: ["Pages are drawn", "Paper is ordered"],
  now: "Waiting for you to pick the cover",
  next: ["You: pick the cover", "Print the booklet"],
  ...patch,
});

const move = (title: string): WorkspaceMove => ({ key: title, title, entry: null });

describe("rowPlan", () => {
  it("says what it needs from you once, in the move", () => {
    const plan = rowPlan({ status: status(), moves: [move("Which cover?")], movesAreAsks: true });
    expect(plan?.now).toBeNull();
    expect(plan?.left).toEqual({ titles: ["Print the booklet"], more: 0 });
    expect(plan?.done).toEqual({ titles: ["Paper is ordered"], earlier: 1 });
  });

  it("keeps what happens now while the agent still works", () => {
    const plan = rowPlan({
      status: status({ state: "working", now: "Inking page 9" }),
      moves: [move("Which cover?")],
      movesAreAsks: true,
    });
    expect(plan?.now).toMatchObject({ text: "Inking page 9" });
  });

  it("keeps the whole card when nothing else says what it needs", () => {
    const plan = rowPlan({ status: status(), moves: [], movesAreAsks: false });
    expect(plan?.now).toMatchObject({ text: "Waiting for you to pick the cover" });
    expect(plan?.left).toEqual({ titles: ["You: pick the cover"], more: 1 });
  });

  it("keeps the card's words when the move is a permission", () => {
    const plan = rowPlan({
      status: status(),
      moves: [move("Run the printer")],
      movesAreAsks: false,
    });
    expect(plan?.now).toMatchObject({ text: "Waiting for you to pick the cover" });
    expect(plan?.left).toEqual({ titles: ["You: pick the cover"], more: 1 });
  });

  it("keeps your steps that are more than it asked", () => {
    const plan = rowPlan({
      status: status({ next: ["You: pick the cover", "You: pay the printer", "Print"] }),
      moves: [move("Which cover?")],
      movesAreAsks: true,
    });
    expect(plan?.left).toEqual({ titles: ["You: pay the printer"], more: 1 });
  });

  it("leaves a step that only starts with the word", () => {
    const plan = rowPlan({
      status: status({ next: ["Your proof is printed", "YouTube trailer"] }),
      moves: [move("Which cover?")],
      movesAreAsks: true,
    });
    expect(plan?.left.titles).toEqual(["Your proof is printed"]);
  });

  it("has no plan without a status", () => {
    expect(
      rowPlan({ status: null, moves: [move("Permission required")], movesAreAsks: false }),
    ).toBeNull();
  });
});
