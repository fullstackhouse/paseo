import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import { reorderPinnedProjects, togglePinnedProject } from "./model";

interface PinnedProjectsStore {
  pinnedViewKeys: string[];
  togglePin: (viewKey: string) => void;
  /** Applies the order of the pins on screen; pins that aren't shown stay where they are. */
  reorderPins: (shownViewKeys: readonly string[]) => void;
}

const PinnedProjectsPersistedStateSchema = z.strictObject({
  pinnedViewKeys: z.array(z.string()),
});

/** Per-device, like project categories: pins are how this person arranges their sidebar. */
export const usePinnedProjectsStore = create<PinnedProjectsStore>()(
  persist(
    (set) => ({
      pinnedViewKeys: [],
      togglePin: (viewKey) =>
        set((state) => ({ pinnedViewKeys: togglePinnedProject(state.pinnedViewKeys, viewKey) })),
      reorderPins: (shownViewKeys) =>
        set((state) => ({
          pinnedViewKeys: reorderPinnedProjects(state.pinnedViewKeys, shownViewKeys),
        })),
    }),
    {
      name: "pinned-projects",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, PinnedProjectsPersistedStateSchema),
      partialize: (state) => ({ pinnedViewKeys: state.pinnedViewKeys }),
    },
  ),
);
