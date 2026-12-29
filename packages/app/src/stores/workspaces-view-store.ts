import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ALL_HOSTS_OPTION_ID } from "@/components/hosts/host-picker";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import type { GroupBy } from "@/workspaces-screen/model";

interface WorkspacesViewState {
  groupBy: GroupBy;
  setGroupBy: (groupBy: GroupBy) => void;
  /** The host and search it is narrowed to, until the app restarts. */
  host: string;
  setHost: (host: string) => void;
  query: string;
  setQuery: (query: string) => void;
}

const PersistedStateSchema = z.object({ groupBy: z.enum(["status", "project"]) });

/** How this device last showed the Workspaces screen. Its grouping is separate from the sidebar's. */
export const useWorkspacesViewStore = create<WorkspacesViewState>()(
  persist(
    (set) => ({
      groupBy: "status",
      setGroupBy: (groupBy) => set({ groupBy }),
      host: ALL_HOSTS_OPTION_ID,
      setHost: (host) => set({ host }),
      query: "",
      setQuery: (query) => set({ query }),
    }),
    {
      name: "workspaces-view",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedStateSchema),
      partialize: ({ groupBy }) => ({ groupBy }),
    },
  ),
);
