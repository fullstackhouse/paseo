import { create } from "zustand";
import { useUsageInSidebar } from "./in-sidebar";

/**
 * Whether the wide footer's Usage item has a row to show. The item owns its reports and publishes
 * this, so the footer's icon line can offer the Usage icon exactly while the row is away.
 */
export const useUsageFooterRow = create<{ shown: boolean }>()(() => ({ shown: false }));

/** FSH: whether the wide footer shows the Usage row; otherwise its icon line has the Usage icon. */
export function useUsageFooterRowShown(): boolean {
  const { inSidebar } = useUsageInSidebar();
  const shown = useUsageFooterRow((state) => state.shown);
  return inSidebar && shown;
}
