import { describe, expect, it } from "vitest";
import { hasRoomForColumns } from "./schedule-row";

describe("hasRoomForColumns", () => {
  // Fixed columns, gaps, row padding and card border: 548 without Host, 664 with it.
  it("puts rows on one line only when Name keeps 280px", () => {
    expect(hasRoomForColumns(828, false)).toBe(true);
    expect(hasRoomForColumns(827, false)).toBe(false);
    expect(hasRoomForColumns(944, true)).toBe(true);
    expect(hasRoomForColumns(943, true)).toBe(false);
  });

  it("stacks a 1024px window's rows when the sidebar is pinned and there are several hosts", () => {
    // 1024 less the 320px sidebar and the list's 24px gutters.
    expect(hasRoomForColumns(1024 - 320 - 48, true)).toBe(false);
  });
});
