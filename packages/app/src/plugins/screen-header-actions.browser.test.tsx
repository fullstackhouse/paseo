import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHeaderActionsSlot, HeaderActionsOutlet } from "./screen-header-actions";

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const mounted: { root: Root; container: HTMLDivElement }[] = [];

function mount(node: ReactNode): void {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push({ root, container });
}

afterEach(() => {
  for (const entry of mounted.splice(0)) {
    act(() => entry.root.unmount());
    entry.container.remove();
  }
  vi.restoreAllMocks();
});

function query(testID: string): HTMLElement | null {
  const found = document.querySelector(`[data-testid="${testID}"]`);
  return found instanceof HTMLElement ? found : null;
}

const installation = {};

function wrapInInstallation(node: ReactNode): ReactNode {
  return <div data-testid="installation">{node}</div>;
}

function Header({ slot }: { slot: ReturnType<typeof createHeaderActionsSlot> }) {
  return (
    <div>
      <HeaderActionsOutlet slot={slot} installation={installation} wrap={wrapInInstallation} />
      <span data-testid="close">Close</span>
    </div>
  );
}

function Throws(): ReactNode {
  throw new Error("header control failed");
}

describe("screen header actions", () => {
  it("draws the node a screen sets, under the plugin's installation, and clears it on null", () => {
    const slot = createHeaderActionsSlot();
    mount(<Header slot={slot} />);
    expect(query("installation")).toBeNull();

    act(() => slot.set(<span data-testid="filter">Work</span>));
    expect(query("filter")?.textContent).toBe("Work");
    expect(query("installation")?.contains(query("filter"))).toBe(true);

    act(() => slot.set(null));
    expect(query("filter")).toBeNull();
    expect(query("installation")).toBeNull();
  });

  it("hides a node that throws and keeps the rest of the header", () => {
    const slot = createHeaderActionsSlot();
    mount(<Header slot={slot} />);

    act(() => slot.set(<Throws />));
    expect(query("installation")).toBeNull();
    expect(query("close")?.textContent).toBe("Close");

    act(() => slot.set(<span data-testid="filter">Work</span>));
    expect(query("filter")?.textContent).toBe("Work");
  });

  it("does not notify the header when the screen sets the node it already shows", () => {
    const slot = createHeaderActionsSlot();
    const listener = vi.fn();
    slot.subscribe(listener);
    const node = <span>Work</span>;

    slot.set(node);
    slot.set(node);
    slot.set(null);
    slot.set(undefined);

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
