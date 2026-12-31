import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ALL_HOSTS_OPTION_ID } from "@/components/hosts/host-picker";
import type { ProjectCategorySelection } from "@/projects/categories/model";
import { useProjectCategoriesStore } from "@/projects/categories/store";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import type { GroupBy, WorkspacesLayout } from "@/workspaces-screen/model";

interface WorkspacesViewState {
  layout: WorkspacesLayout;
  setLayout: (layout: WorkspacesLayout) => void;
  groupBy: GroupBy;
  setGroupBy: (groupBy: GroupBy) => void;
  /** The host and search it is narrowed to, until the app restarts. */
  host: string;
  setHost: (host: string) => void;
  /** The project category picked on this screen; `undefined` shows the sidebar's. */
  category: ProjectCategorySelection | undefined;
  setCategory: (category: ProjectCategorySelection) => void;
  query: string;
  setQuery: (query: string) => void;
}

const PersistedStateSchema = z.object({
  groupBy: z.enum(["status", "project"]),
  // Missing in what an app without the board saved.
  layout: z.enum(["list", "board"]).default("list"),
});

/** How this device last showed the Workspaces screen. Its grouping is separate from the sidebar's. */
export const useWorkspacesViewStore = create<WorkspacesViewState>()(
  persist(
    (set) => ({
      layout: "list",
      setLayout: (layout) => set({ layout }),
      groupBy: "status",
      setGroupBy: (groupBy) => set({ groupBy }),
      host: ALL_HOSTS_OPTION_ID,
      setHost: (host) => set({ host }),
      category: undefined,
      setCategory: (category) => set({ category }),
      query: "",
      setQuery: (query) => set({ query }),
    }),
    {
      name: "workspaces-view",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedStateSchema),
      partialize: ({ groupBy, layout }) => ({ groupBy, layout }),
    },
  ),
);

// Switching the sidebar's category moves this screen along, whatever was picked here before.
useProjectCategoriesStore.subscribe((state, previous) => {
  if (state.selection === previous.selection) return;
  // Without a pick there is nothing to drop, and writing before this store has loaded would
  // overwrite the saved grouping.
  if (useWorkspacesViewStore.getState().category === undefined) return;
  useWorkspacesViewStore.setState({ category: undefined });
});
