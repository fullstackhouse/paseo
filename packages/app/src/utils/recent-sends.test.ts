import { describe, expect, it } from "vitest";
import { createRecentSends } from "./recent-sends";

describe("createRecentSends", () => {
  it("holds a send for the window, then lets the next one through", () => {
    const sends = createRecentSends(60_000);
    sends.mark("ws-1", undefined, 1_000);
    expect(sends.isRecent("ws-1", 60_999)).toBe(true);
    expect(sends.isRecent("ws-2", 2_000)).toBe(false);
    expect(sends.isRecent("ws-1", 61_000)).toBe(false);
  });

  it("holds past the window while the send's own condition holds", () => {
    const sends = createRecentSends(60_000);
    let running = true;
    sends.mark("ws-1", () => running, 1_000);
    expect(sends.isRecent("ws-1", 120_000)).toBe(true);
    running = false;
    expect(sends.isRecent("ws-1", 120_000)).toBe(false);
    // Once released it stays released.
    running = true;
    expect(sends.isRecent("ws-1", 120_000)).toBe(false);
  });

  it("forgets a failed send", () => {
    const sends = createRecentSends(60_000);
    sends.mark("ws-1", undefined, 1_000);
    sends.forget("ws-1");
    expect(sends.isRecent("ws-1", 1_001)).toBe(false);
  });
});
