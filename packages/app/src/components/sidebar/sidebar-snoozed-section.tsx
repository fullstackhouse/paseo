import { useMemo } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useSessionStore } from "@/stores/session-store";

// A stable string so the store selector only re-renders when a count changes.
function selectBlockedCounts(state: ReturnType<typeof useSessionStore.getState>): string {
  const parts: string[] = [];
  for (const [serverId, session] of Object.entries(state.sessions)) {
    let count = 0;
    for (const workspace of session?.workspaces?.values() ?? []) {
      if (workspace.snoozedAt && workspace.status === "needs_input") count += 1;
    }
    if (count > 0) parts.push(`${serverId}\u0000${count}`);
  }
  return parts.join("\u0001");
}

/**
 * The Snoozed section header's counts of agents blocked on you, one per host. Only a host set to
 * "badge" shows its count; "silent" shows nothing and "wake" wakes the workspace before it would
 * be counted.
 */
export function SnoozedBlockedCounts() {
  const encoded = useSessionStore(selectBlockedCounts);
  const counts = useMemo(
    () =>
      encoded
        ? encoded.split("\u0001").map((part) => {
            const [serverId, count] = part.split("\u0000");
            return { serverId: serverId ?? "", count: Number(count) };
          })
        : [],
    [encoded],
  );
  if (counts.length === 0) return null;
  return (
    <View style={styles.row}>
      {counts.map(({ serverId, count }) => (
        <SnoozedBlockedCount key={serverId} serverId={serverId} count={count} />
      ))}
    </View>
  );
}

function SnoozedBlockedCount({ serverId, count }: { serverId: string; count: number }) {
  const { t } = useTranslation();
  const { config } = useDaemonConfig(serverId);
  if (config?.snoozedPermission !== "badge") return null;
  return (
    <Text
      style={styles.blockedCount}
      accessibilityLabel={t("sidebar.snoozed.blocked", { count })}
      testID="sidebar-snoozed-blocked-count"
    >
      {count}
    </Text>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  blockedCount: {
    color: theme.colors.statusDotWarning,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.semibold,
  },
}));
