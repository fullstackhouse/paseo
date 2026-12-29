import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import type { GroupBy } from "@/workspaces-screen/model";

interface WorkspacesViewState {
  groupBy: GroupBy;
  setGroupBy: (groupBy: GroupBy) => void;
}

const PersistedStateSchema = z.object({ groupBy: z.enum(["status", "project"]) });

/** How this device last arranged the Workspaces screen. Separate from the sidebar's grouping. */
export const useWorkspacesViewStore = create<WorkspacesViewState>()(
  persist(
    (set) => ({
      groupBy: "status",
      setGroupBy: (groupBy) => set({ groupBy }),
    }),
    {
      name: "workspaces-view",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedStateSchema),
      partialize: ({ groupBy }) => ({ groupBy }),
    },
  ),
);
