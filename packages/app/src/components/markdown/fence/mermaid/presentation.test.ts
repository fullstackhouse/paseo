import { describe, expect, it } from "vitest";
import { getDiagramPreviewHeight, MAX_PREVIEW_HEIGHT, MIN_PREVIEW_HEIGHT } from "./presentation";

describe("getDiagramPreviewHeight", () => {
  it("follows the frame width for a diagram wider than the frame", () => {
    expect(getDiagramPreviewHeight({ width: 1600, height: 400 }, 400)).toBe(100);
  });

  it("keeps a diagram narrower than the frame at its natural height", () => {
    expect(getDiagramPreviewHeight({ width: 200, height: 300 }, 400)).toBe(300);
  });

  it("caps a tall diagram", () => {
    expect(getDiagramPreviewHeight({ width: 400, height: 2000 }, 400)).toBe(MAX_PREVIEW_HEIGHT);
  });

  it("leaves room for the expand button on a very wide diagram", () => {
    expect(getDiagramPreviewHeight({ width: 4000, height: 200 }, 400)).toBe(MIN_PREVIEW_HEIGHT);
  });

  it("uses the natural height before the frame is measured", () => {
    expect(getDiagramPreviewHeight({ width: 1600, height: 400 }, 0)).toBe(400);
  });
});
