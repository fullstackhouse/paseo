import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RetainedPanelActivity } from "@/components/retained-panel";
import { AssistantSelectionCopySurface } from "./surface.web";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

// App sources compile against the classic JSX runtime, which expects React on the global, as the
// other browser tests here arrange.
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

function citeButton(): Element | null {
  return document.querySelector('[data-testid="assistant-selection-cite-button"]');
}

function ignoreCite() {}

function render(active: boolean) {
  return (
    <RetainedPanelActivity active={active}>
      <AssistantSelectionCopySurface onCite={ignoreCite}>
        <div data-testid="assistant-message">
          <div data-paseo-markdown-tag="p" id="cite-paragraph">
            A sentence worth citing.
          </div>
        </div>
      </AssistantSelectionCopySurface>
    </RetainedPanelActivity>
  );
}

it("drops the Cite button when its chat stops showing, while the selection stays", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(render(true)));

  const paragraph = document.getElementById("cite-paragraph");
  const text = paragraph?.firstChild;
  if (!(text instanceof Text)) throw new Error("Expected paragraph text");
  const range = document.createRange();
  range.setStart(text, 2);
  range.setEnd(text, 10);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  act(() => paragraph?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })));
  expect(citeButton()).not.toBeNull();

  // Switching workspace hides the chat without touching the selection.
  act(() => root.render(render(false)));
  expect(citeButton()).toBeNull();

  // Coming back does not resurrect a button for a stale selection.
  act(() => root.render(render(true)));
  expect(citeButton()).toBeNull();

  act(() => root.unmount());
});
