import { useState, useSyncExternalStore, type ReactNode } from "react";
import { SurfaceErrorBoundary } from "./surface-error-boundary";

/**
 * Where a plugin screen's `setHeaderActions` node waits for the header. The header reads it on its
 * own, so a screen that sets a fresh node on every render re-renders the header, not itself.
 */
export interface HeaderActionsSlot {
  set(node: ReactNode | null): void;
  get(): ReactNode | null;
  subscribe(listener: () => void): () => void;
}

export function createHeaderActionsSlot(): HeaderActionsSlot {
  let current: ReactNode | null = null;
  const listeners = new Set<() => void>();
  return {
    set(node) {
      const next = node ?? null;
      if (next === current) return;
      current = next;
      for (const listener of listeners) listener();
    },
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** A slot that starts empty again whenever `key` changes, such as another screen or other params. */
export function useHeaderActionsSlot(key: string): HeaderActionsSlot {
  const [entry, setEntry] = useState(() => ({ key, slot: createHeaderActionsSlot() }));
  if (entry.key === key) return entry.slot;
  const next = { key, slot: createHeaderActionsSlot() };
  setEntry(next);
  return next.slot;
}

/**
 * The slot's node, in the header. `wrap` puts it under the plugin's installation, as the screen is;
 * contexts the screen sets up inside itself don't reach it. A throw hides the node, not the screen,
 * until the screen sets another one.
 */
export function HeaderActionsOutlet({
  slot,
  installation,
  wrap,
}: {
  slot: HeaderActionsSlot;
  installation: object;
  wrap(node: ReactNode): ReactNode;
}) {
  const node = useSyncExternalStore(slot.subscribe, slot.get, slot.get);
  if (node === null) return null;
  return (
    <SurfaceErrorBoundary
      installation={installation}
      Surface={slot}
      resetKey={node}
      renderError={renderNothing}
    >
      {wrap(node)}
    </SurfaceErrorBoundary>
  );
}

function renderNothing(): null {
  return null;
}
