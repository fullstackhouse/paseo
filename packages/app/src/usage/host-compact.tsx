import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useUsageDisplay } from "./display";
import { resolvePinnedUsage } from "./pinned";
import { useHostReportsUsage, useUsageHostReports } from "./queries";
import { UsageSourceIcon } from "./source-icon";
import type { UsageTone } from "./types";

export type HostUsageCompactSource = ReturnType<typeof useHostUsageCompactSources>[number];

/**
 * Every pinned window of the host's own accounts, at risk or not, in the user's used/remaining
 * reading. Empty while the host is offline, does not report usage, or has no reading yet. Polls
 * only while mounted.
 */
export function useHostUsageCompactSources(serverId: string) {
  const { t } = useTranslation();
  const reportsUsage = useHostReportsUsage(serverId);
  const { reports } = useUsageHostReports({
    serverId: reportsUsage ? serverId : null,
    shouldPoll: reportsUsage,
  });
  const { preferences } = useUsageDisplay(reports);
  // Windows only: balances keep to the Usage modal.
  return useMemo(
    () =>
      resolvePinnedUsage(reports, preferences, t).flatMap((source) => {
        const values = source.values.filter((value) => value.meter);
        return values.length > 0 ? [{ key: source.key, icon: source.icon, values }] : [];
      }),
    [preferences, reports, t],
  );
}

/** "[Claude] 31% 5h 80% wk" for a host's row in the Hosts menu, each window toned like its card. */
export function HostUsageCompact({
  serverId,
  sources,
}: {
  serverId: string;
  sources: HostUsageCompactSource[];
}) {
  return (
    <View style={styles.row} testID={`host-usage-compact-${serverId}`}>
      {sources.map((source) => (
        <View key={source.key} style={styles.source}>
          <UsageSourceIcon svg={source.icon} size={14} />
          {source.values.map((value) => (
            <Text
              key={value.key}
              style={percentStyle(value.meter?.tone ?? "default")}
              accessibilityLabel={value.label}
            >
              {value.valueText}
              {value.compactLabel === "" ? null : (
                <Text style={styles.windowLabel}>{` ${value.compactLabel}`}</Text>
              )}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function percentStyle(tone: UsageTone) {
  if (tone === "danger") return styles.percentDanger;
  if (tone === "warning") return styles.percentWarning;
  return styles.percent;
}

const styles = StyleSheet.create((theme) => ({
  // Shrinks so its own wrap applies inside a narrow row; web Views default to flexShrink 0.
  row: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: theme.spacing[3],
    rowGap: theme.spacing[1],
  },
  source: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
  },
  percent: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  percentWarning: {
    color: theme.colors.statusWarning,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  percentDanger: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  windowLabel: {
    color: theme.colors.foregroundMuted,
  },
}));
