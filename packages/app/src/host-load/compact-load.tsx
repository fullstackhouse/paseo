import type { HostResourceUsage } from "@getpaseo/protocol/messages";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { UsageTone } from "@/usage/types";
import { formatPercent, fullestDiskPercent, loadTone, memoryUsedPercent } from "./model";
import { useHostLoad } from "./queries";

/**
 * "CPU 83% RAM 53% Disk 71%" for the sidebar's Host load row; a value turns warning or danger
 * with the host's load, and Disk is the fullest volume. Nothing while the host is offline or too
 * old to report. Polls only while mounted, every `pollIntervalMs`. The Hosts menu reads the load
 * itself and renders `HostLoadValues`.
 */
export function HostLoadCompact({
  serverId,
  pollIntervalMs,
}: {
  serverId: string;
  pollIntervalMs?: number;
}) {
  const { usage } = useHostLoad(serverId, true, pollIntervalMs);
  if (!usage) return null;
  return <HostLoadValues serverId={serverId} usage={usage} />;
}

/** The values of `HostLoadCompact`, for a caller that already holds the host's reading. */
export function HostLoadValues({
  serverId,
  usage,
}: {
  serverId: string;
  usage: HostResourceUsage;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const cpu = usage.cpu.usagePercent;
  const ram = memoryUsedPercent(usage);
  const disk = fullestDiskPercent(usage);
  return (
    <View style={styles.row} testID={`host-load-compact-${serverId}`}>
      <Text style={styles.label}>{t("hostLoad.cpu")}</Text>
      <Text style={valueStyle(loadTone(cpu))}>{formatPercent(cpu, locale)}</Text>
      <Text style={styles.label}>{t("hostLoad.ramShort")}</Text>
      <Text style={valueStyle(loadTone(ram))}>{formatPercent(ram, locale)}</Text>
      {disk === undefined ? null : (
        <>
          <Text style={styles.label}>{t("hostLoad.diskShort")}</Text>
          <Text style={valueStyle(loadTone(disk))}>{formatPercent(disk, locale)}</Text>
        </>
      )}
    </View>
  );
}

function valueStyle(tone: UsageTone) {
  if (tone === "danger") return styles.valueDanger;
  if (tone === "warning") return styles.valueWarning;
  return styles.value;
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: theme.spacing[1],
  },
  label: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  value: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
    marginRight: theme.spacing[1],
  },
  valueWarning: {
    color: theme.colors.statusWarning,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
    marginRight: theme.spacing[1],
  },
  valueDanger: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
    marginRight: theme.spacing[1],
  },
}));
