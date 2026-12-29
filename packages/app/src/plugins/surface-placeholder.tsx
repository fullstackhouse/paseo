import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useHostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import type { Theme } from "@/styles/theme";
import { BlockedPluginState } from "./blocked-plugin-state";
import { usePluginExecutionDecision } from "./execution-approval";
import { usePluginCatalogStatus } from "./registry";
import {
  describePluginSurfacePlaceholder,
  resolvePluginSurfacePlaceholder,
  type PluginSurfacePlaceholderStatus,
} from "./surface-contribution";

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);

export function usePluginSurfacePlaceholderStatus(
  serverId: string,
): PluginSurfacePlaceholderStatus {
  const connectionStatus = useHostRuntimeConnectionStatus(serverId);
  const catalogStatus = usePluginCatalogStatus(serverId);
  return resolvePluginSurfacePlaceholder({ connectionStatus, catalogStatus });
}

/** What stands in for a plugin screen its host can't render now, and why. */
export function PluginSurfacePlaceholder({
  serverId,
  pluginId,
  hostLabel = null,
}: {
  serverId: string;
  pluginId: string;
  /** Names the plugin's host, for a place that doesn't already show which host that is. */
  hostLabel?: string | null;
}) {
  const status = usePluginSurfacePlaceholderStatus(serverId);
  const decision = usePluginExecutionDecision(serverId, pluginId);
  if (status === "loading") {
    return (
      <View
        testID="plugin-surface-loading"
        accessibilityRole="progressbar"
        accessibilityLabel="Loading plugin"
        style={styles.loading}
      >
        <ThemedLoadingSpinner size="large" uniProps={mutedColorMapping} />
        {hostLabel ? <Text style={styles.loadingText}>{`Waiting for ${hostLabel}…`}</Text> : null}
      </View>
    );
  }
  if (decision === "declined" && status === "unavailable") {
    return <BlockedPluginState serverId={serverId} pluginId={pluginId} />;
  }
  return (
    <Text style={styles.errorText}>{describePluginSurfacePlaceholder(status, hostLabel)}</Text>
  );
}

const styles = StyleSheet.create((theme) => ({
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
  },
  loadingText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  errorText: {
    color: theme.colors.statusDanger,
    padding: theme.spacing[4],
  },
}));
