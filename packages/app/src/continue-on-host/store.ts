import { create } from "zustand";
import type { ContinueSource } from "./form-model";

interface OpenContinueSheet {
  /** Mounts a fresh form per open. */
  openId: number;
  source: ContinueSource;
  /** False while the sheet animates closed. */
  visible: boolean;
}

interface ContinueOnHostStoreState {
  sheet: OpenContinueSheet | null;
  /** Last destination picked per source host, for this app session. */
  lastHostBySource: Record<string, string>;
  open: (source: ContinueSource) => void;
  close: () => void;
  dismiss: () => void;
  rememberHost: (input: { sourceServerId: string; destinationServerId: string }) => void;
}

export const useContinueOnHostStore = create<ContinueOnHostStoreState>()((set) => ({
  sheet: null,
  lastHostBySource: {},
  open: (source) =>
    set((state) => ({ sheet: { openId: (state.sheet?.openId ?? 0) + 1, source, visible: true } })),
  close: () => set((state) => (state.sheet ? { sheet: { ...state.sheet, visible: false } } : {})),
  dismiss: () => set({ sheet: null }),
  rememberHost: ({ sourceServerId, destinationServerId }) =>
    set((state) => ({
      lastHostBySource: { ...state.lastHostBySource, [sourceServerId]: destinationServerId },
    })),
}));
