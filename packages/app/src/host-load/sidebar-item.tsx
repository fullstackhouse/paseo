import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { PressableStateCallbackType } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav/model";
import { useActiveServerId } from "@/usage/hosts";
import { useUsageHosts } from "@/usage/queries";
import { HostLoadCompact } from "./compact-load";
import { useHostLoad } from "./queries";

// The row is a glance, not a monitor: a reading every 10 s matches the daemon's own history.
const SIDEBAR_POLL_INTERVAL_MS = 10_000;

/**
 * The host the sidebar's Host load row reads, once it has a reading: the one on screen; before any
 * workspace is opened, the first connected host. Null while the row is off or the host is offline
 * or too old to report.
 */
export function useHostLoadSidebarServerId(enabled: boolean): string | null {
  const activeServerId = useActiveServerId();
  const hosts = useUsageHosts();
  const serverId = activeServerId ?? hosts.find((host) => host.isConnected)?.serverId ?? null;
  const { usage } = useHostLoad(serverId, enabled, SIDEBAR_POLL_INTERVAL_MS);
  return enabled && usage ? serverId : null;
}

/**
 * The sidebar footer's Host load row: CPU, RAM and the fullest disk of one host.
 * Pressing it opens that host's Load settings.
 */
export function HostLoadSidebarItem({
  serverId,
  onOpen,
}: {
  serverId: string;
  onOpen: (serverId: string) => void;
}) {
  const { t } = useTranslation();
  const open = useCallback(() => onOpen(serverId), [onOpen, serverId]);
  return (
    <PressHighlight
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={t(builtinSidebarNavLabelKey("host-load"))}
      style={triggerStyle}
      highlightStyle={styles.triggerPressed}
      testID="sidebar-host-load"
    >
      <HostLoadCompact serverId={serverId} pollIntervalMs={SIDEBAR_POLL_INTERVAL_MS} />
    </PressHighlight>
  );
}

function triggerStyle({ hovered }: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.trigger, hovered && styles.triggerHovered];
}

const styles = StyleSheet.create((theme) => ({
  // Same row geometry as the Usage row above it.
  trigger: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    minHeight: 28,
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
  },
  triggerHovered: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  triggerPressed: {
    backgroundColor: theme.colors.surface2,
  },
}));
