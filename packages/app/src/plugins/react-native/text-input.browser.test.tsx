import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginImage } from "./images";
import { TextInput } from "./text-input.web";

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => vi.stubGlobal("React", React));

let mounted: { root: Root; container: HTMLDivElement } | null = null;

afterEach(() => {
  if (!mounted) return;
  const { root, container } = mounted;
  act(() => root.unmount());
  container.remove();
  mounted = null;
});

function mountField(onPasteImages?: (images: PluginImage[]) => void): HTMLTextAreaElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<TextInput multiline testID="field" onPasteImages={onPasteImages} />));
  mounted = { root, container };
  const field = container.querySelector("textarea");
  if (!field) throw new Error("field did not render");
  return field;
}

function paste(field: HTMLElement, items: { file?: File; text?: string }): ClipboardEvent {
  const data = new DataTransfer();
  if (items.file) data.items.add(items.file);
  if (items.text) data.setData("text/plain", items.text);
  const event = new ClipboardEvent("paste", {
    clipboardData: data,
    cancelable: true,
    bubbles: true,
  });
  field.dispatchEvent(event);
  return event;
}

// 1×1 transparent PNG.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function pngFile(): File {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (character) => character.charCodeAt(0));
  return new File([bytes], "shot.png", { type: "image/png" });
}

describe("plugin TextInput on web", () => {
  it("hands a pasted image to onPasteImages as base64 and keeps the paste out of the field", async () => {
    const onPasteImages = vi.fn();
    const field = mountField(onPasteImages);

    const event = paste(field, { file: pngFile() });

    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(onPasteImages).toHaveBeenCalledTimes(1));
    expect(onPasteImages).toHaveBeenCalledWith([{ data: PNG_BASE64, mimeType: "image/png" }]);
  });

  it("leaves a text paste to the field", () => {
    const onPasteImages = vi.fn();
    const field = mountField(onPasteImages);

    const event = paste(field, { text: "hello" });

    expect(event.defaultPrevented).toBe(false);
    expect(onPasteImages).not.toHaveBeenCalled();
  });

  it("leaves an image paste alone without a handler", () => {
    const field = mountField();

    const event = paste(field, { file: pngFile() });

    expect(event.defaultPrevented).toBe(false);
  });
});
