// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileHtmlPreview } from "./html-preview.web";

const READY = "paseo-html-preview-ready";

afterEach(cleanup);

/** What the preview posts to its frame once the frame says it is ready. */
function deliveredDocument(frame: HTMLElement, source: unknown = undefined): unknown[] {
  const window = (frame as HTMLIFrameElement).contentWindow;
  if (!window) throw new Error("frame has no window");
  const post = vi.spyOn(window, "postMessage").mockImplementation(() => undefined);
  act(() => {
    globalThis.window.dispatchEvent(
      new MessageEvent("message", { data: READY, source: (source ?? window) as Window }),
    );
  });
  return post.mock.calls.map((call) => call[0]);
}

describe("FileHtmlPreview on web", () => {
  it("loads a changed document in a new frame", () => {
    const view = render(<FileHtmlPreview html="<h1>First plan</h1>" testID="preview" />);
    const firstFrame = view.getByTestId("preview");

    view.rerender(<FileHtmlPreview html="<h1>Changed plan</h1>" testID="preview" />);
    const changedFrame = view.getByTestId("preview");

    expect(changedFrame).not.toBe(firstFrame);
    const [document] = deliveredDocument(changedFrame);
    expect(document).toContain("Content-Security-Policy");
    expect(document).toContain("Changed plan");
  });

  it("loads a page at its anchor and keeps the frame when a later open names another", () => {
    const html = "<h1 id=Q1>Plan</h1>";
    const view = render(<FileHtmlPreview html={html} anchor="Q1" revision={1} testID="preview" />);
    const frame = view.getByTestId("preview");
    const src = frame.getAttribute("src");
    expect(src).toMatch(/^data:text\/html[^#]*#Q1$/);

    view.rerender(<FileHtmlPreview html={html} anchor="Q2" revision={2} testID="preview" />);

    expect(view.getByTestId("preview")).toBe(frame);
    // Changing the attribute would add a browser history entry for each open.
    expect(frame.getAttribute("src")).toBe(src);
  });

  it("answers only its own frame", () => {
    const view = render(<FileHtmlPreview html="<h1>Plan</h1>" testID="preview" />);
    const other = render(<iframe title="other" data-testid="other" sandbox="" />).getByTestId(
      "other",
    ) as HTMLIFrameElement;

    expect(deliveredDocument(view.getByTestId("preview"), other.contentWindow)).toEqual([]);
  });

  it("keeps the frame URL short for a document over Chromium's 2 MB URL limit", () => {
    const html = `<h1>Atlas</h1>${"<p>Zmiana I · 06:00–14:00</p>".repeat(100_000)}`;
    expect(html.length).toBeGreaterThan(2 * 1024 * 1024);

    const view = render(<FileHtmlPreview html={html} testID="preview" />);
    const frame = view.getByTestId("preview");

    expect((frame.getAttribute("src") ?? "").length).toBeLessThan(4096);
    const [document] = deliveredDocument(frame);
    expect(typeof document === "string" && document.endsWith(html)).toBe(true);
  });
});
