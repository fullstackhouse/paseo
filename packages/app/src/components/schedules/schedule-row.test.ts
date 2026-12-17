import { describe, expect, it } from "vitest";
import { resolveRowLayout } from "@/components/schedules/schedule-row";

// The list's side padding and the pinned sidebar, as the Schedules screen lays them out.
const LIST_PADDING = 2 * 24;
const PINNED_SIDEBAR = 320;

function listWidth(windowWidth: number, sidebar = 0): number {
  return windowWidth - sidebar - LIST_PADDING;
}

describe("resolveRowLayout", () => {
  it("keeps every column, Host included, when Name still gets its minimum", () => {
    expect(resolveRowLayout(944, true)).toBe("columns");
    expect(resolveRowLayout(listWidth(1280), true)).toBe("columns");
  });

  it("moves the host under the name when only Host does not fit", () => {
    expect(resolveRowLayout(943, true)).toBe("columns-no-host");
    expect(resolveRowLayout(828, true)).toBe("columns-no-host");
  });

  it("stacks rows when Name would be squeezed even without Host", () => {
    expect(resolveRowLayout(827, true)).toBe("stacked");
    expect(resolveRowLayout(827, false)).toBe("stacked");
  });

  it("keeps columns down to the narrower threshold with a single host", () => {
    expect(resolveRowLayout(828, false)).toBe("columns");
  });

  it("stacks a 1024px window with the sidebar pinned and three hosts", () => {
    expect(resolveRowLayout(listWidth(1024, PINNED_SIDEBAR), true)).toBe("stacked");
  });

  it("drops the Host column in a 1280px window with the sidebar pinned and three hosts", () => {
    expect(resolveRowLayout(listWidth(1280, PINNED_SIDEBAR), true)).toBe("columns-no-host");
  });
});
