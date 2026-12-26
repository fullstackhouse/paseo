import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";
import { StyleSheet, View } from "react-native";
import { PortalHost } from "@gorhom/portal";
import { WINDOW_OVERLAY_HOST_DATASET } from "@/components/desktop/titlebar-drag-region";
import {
  createFloatingPanelHosts,
  type FloatingPanelHostRect,
} from "@/components/ui/floating-panel-hosts";

export const DEFAULT_FLOATING_PANEL_PORTAL_HOST = "content-floating-panels";

const FloatingPanelPortalHostNameContext = createContext(DEFAULT_FLOATING_PANEL_PORTAL_HOST);

const portalHosts = createFloatingPanelHosts<View>();

export function measureFloatingPanelPortalHost(
  name: string,
): Promise<FloatingPanelHostRect | null> {
  return portalHosts.measure(name);
}

export function FloatingPanelPortalHostNameProvider({
  hostName,
  children,
}: {
  hostName: string;
  children: ReactNode;
}): ReactElement {
  return (
    <FloatingPanelPortalHostNameContext.Provider value={hostName}>
      {children}
    </FloatingPanelPortalHostNameContext.Provider>
  );
}

export function useFloatingPanelPortalHostName(): string {
  return useContext(FloatingPanelPortalHostNameContext);
}

const OverlayPanelHostNameContext = createContext<string | null>(null);

/**
 * Names the host that draws above a sheet or dialog, for the content inside it. The surrounding
 * screen's host is underneath, where a panel opened from that content would be hidden.
 */
export function OverlayPanelHostNameProvider({
  hostName,
  children,
}: {
  hostName: string;
  children: ReactNode;
}): ReactElement {
  return (
    <OverlayPanelHostNameContext.Provider value={hostName}>
      {children}
    </OverlayPanelHostNameContext.Provider>
  );
}

/** The host above the sheet or dialog this renders in, or the screen's own outside one. */
export function useTopPanelHostName(): string {
  const screenHostName = useFloatingPanelPortalHostName();
  return useContext(OverlayPanelHostNameContext) ?? screenHostName;
}

export function FloatingPanelPortalHost({
  name = DEFAULT_FLOATING_PANEL_PORTAL_HOST,
}: {
  name?: string;
}): ReactElement {
  const hostRef = useRef<View>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    return portalHosts.register(name, host);
  }, [name]);

  return (
    <View
      ref={hostRef}
      collapsable={false}
      dataSet={WINDOW_OVERLAY_HOST_DATASET}
      pointerEvents="box-none"
      style={styles.host}
    >
      <PortalHost name={name} />
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFill,
  },
});
