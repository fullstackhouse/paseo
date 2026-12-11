import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useUsageDisplay } from "./display";
import { resolvePinnedUsage } from "./pinned";
import { useHostReportsUsage, useUsageHostReports } from "./queries";
import { UsageSourceIcon } from "./source-icon";
import type { UsageTone } from "./types";
import { useRelativeTimeTick } from "./use-relative-time-tick";

/**
 * "[Claude] 31% 5h 80% wk" for a host's row in the Hosts menu: every pinned window of the host's
 * own accounts, at risk or not, in the user's used/remaining reading. Nothing while the host is
 * offline, does not report usage, or has no reading yet. Polls only while mounted.
 */
export function HostUsageCompact({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const reportsUsage = useHostReportsUsage(serverId);
  const reports = useUsageHostReports({
    serverId: reportsUsage ? serverId : null,
    shouldPoll: reportsUsage,
  });
  const { preferences } = useUsageDisplay(reports);
  const now = useRelativeTimeTick({ enabled: reportsUsage });
  const sources = useMemo(
    () => resolvePinnedUsage(reports, preferences, now, t, { atRiskOnly: false }),
    [now, preferences, reports, t],
  );
  if (sources.length === 0) return null;
  return (
    <View style={styles.row} testID={`host-usage-compact-${serverId}`}>
      {sources.map((source) => (
        <View key={source.key} style={styles.source}>
          <UsageSourceIcon svg={source.icon} size={14} />
          {source.windows.map((window) => (
            <Text
              key={window.key}
              style={percentStyle(window.tone)}
              accessibilityLabel={window.label}
            >
              {window.percentText}
              {window.compactLabel === "" ? null : (
                <Text style={styles.windowLabel}>{` ${window.compactLabel}`}</Text>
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
  row: {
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
