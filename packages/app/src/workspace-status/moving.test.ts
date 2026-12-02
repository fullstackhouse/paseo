import { describe, expect, it } from "vitest";
import {
  NOTHING_MOVING_AFTER_MS,
  isEntryMoving,
  liveCardAgentIds,
  nextNothingMovingAt,
} from "./moving";

const now = 1_000_000_000;
const idle = {
  runningAgentIds: new Set<string>(),
  liveCardAgentIds: new Set<string>(),
  liveWork: false,
  now,
};
const entry = (updatedAt: number, extra: object = {}) => ({
  id: "A1",
  title: "t",
  updatedAt,
  ...extra,
});

describe("isEntryMoving", () => {
  it("moves until it has been unchanged for the threshold", () => {
    expect(isEntryMoving(entry(now - NOTHING_MOVING_AFTER_MS), idle)).toBe(true);
    expect(isEntryMoving(entry(now - NOTHING_MOVING_AFTER_MS - 1), idle)).toBe(false);
  });

  it("moves while watched, while live work runs, or while its agent runs a turn", () => {
    const old = now - 2 * NOTHING_MOVING_AFTER_MS;
    expect(isEntryMoving(entry(old, { watched: true }), idle)).toBe(true);
    expect(isEntryMoving(entry(old), { ...idle, liveWork: true })).toBe(true);
    const running = { ...idle, runningAgentIds: new Set(["agent-1"]) };
    expect(isEntryMoving(entry(old, { agentId: "agent-1" }), running)).toBe(true);
    expect(isEntryMoving(entry(old, { agentId: "agent-2" }), running)).toBe(false);
  });

  it("moves while its agent's card is live, such as a child running on another host", () => {
    const old = now - 2 * NOTHING_MOVING_AFTER_MS;
    const live = { ...idle, liveCardAgentIds: new Set(["agent-1"]) };
    expect(isEntryMoving(entry(old, { agentId: "agent-1" }), live)).toBe(true);
    expect(isEntryMoving(entry(old, { agentId: "agent-2" }), live)).toBe(false);
  });
});

describe("liveCardAgentIds", () => {
  it("names agents whose card is live or has live children", () => {
    const card = (agentId: string, fields: object = {}) => ({
      agentId,
      state: "working" as const,
      updatedAt: now,
      ...fields,
    });
    const items = [
      { cards: [card("live", { live: true }), card("idle")] },
      {},
      { cards: [card("waits", { state: "waiting_on_you", liveChildren: ["srv_b:c1"] })] },
    ];
    expect([...liveCardAgentIds(items)]).toEqual(["live", "waits"]);
  });
});

describe("nextNothingMovingAt", () => {
  it("is the earliest moment an unwatched entry stops moving", () => {
    expect(
      nextNothingMovingAt(
        [entry(now - 60_000), entry(now - 120_000), entry(now - 60_000, { watched: true })],
        now,
      ),
    ).toBe(now - 120_000 + NOTHING_MOVING_AFTER_MS + 1);
  });

  it("skips entries whose agent's card is live: they keep moving until the card changes", () => {
    const live = new Set(["agent-1"]);
    expect(
      nextNothingMovingAt([entry(now - 60_000, { agentId: "agent-1" })], now, live),
    ).toBeNull();
  });

  it("is null when every entry already stopped or is watched", () => {
    expect(nextNothingMovingAt([entry(now - 2 * NOTHING_MOVING_AFTER_MS)], now)).toBeNull();
    expect(nextNothingMovingAt([entry(now, { watched: true })], now)).toBeNull();
    expect(nextNothingMovingAt([], now)).toBeNull();
  });
});
