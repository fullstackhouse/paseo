import { useCallback } from "react";
import { useAppSettings } from "@/hooks/use-settings";
import { useSidebarNavItems } from "@/sidebar-nav";
import { setUsageAlwaysInSidebar } from "./preferences";

/**
 * Whether the sidebar footer shows the Usage item: the same switch as Settings > Sidebar.
 * Window rows pin to the summary only while it is on.
 */
export function useUsageInSidebar(): {
  inSidebar: boolean;
  setInSidebar: (visible: boolean) => void;
} {
  const { items, setVisible } = useSidebarNavItems("footer");
  const inSidebar = items.some((item) => item.key === "usage" && item.visible);
  const setInSidebar = useCallback(
    (visible: boolean) => setVisible("usage", visible),
    [setVisible],
  );
  return { inSidebar, setInSidebar };
}

/** FSH: whether the sidebar shows every pinned window, or only those about to run out. */
export function useUsageAlwaysInSidebar(): {
  alwaysInSidebar: boolean;
  setAlwaysInSidebar: (always: boolean) => void;
} {
  const { settings, updateSettings } = useAppSettings();
  const setAlwaysInSidebar = useCallback(
    (always: boolean) => {
      void updateSettings((current) => ({ usage: setUsageAlwaysInSidebar(current.usage, always) }));
    },
    [updateSettings],
  );
  return { alwaysInSidebar: settings.usage.alwaysInSidebar, setAlwaysInSidebar };
}
