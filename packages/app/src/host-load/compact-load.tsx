import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { UsageTone } from "@/usage/types";
import { formatPercent, loadTone, memoryUsedPercent } from "./model";
import { useHostLoad } from "./queries";

/**
 * "CPU 83% RAM 53%" for a host's row in the Hosts menu; a value turns warning or danger with the
 * host's load. Nothing while the host is offline or too old to report. Polls only while mounted,
 * so only while the menu is open.
 */
export function HostLoadCompact({ serverId }: { serverId: string }) {
  const { t, i18n } = useTranslation();
  const { usage } = useHostLoad(serverId);
  if (!usage) return null;
  const locale = i18n.resolvedLanguage;
  const cpu = usage.cpu.usagePercent;
  const ram = memoryUsedPercent(usage);
  return (
    <View style={styles.row} testID={`host-load-compact-${serverId}`}>
      <Text style={styles.label}>{t("hostLoad.cpu")}</Text>
      <Text style={valueStyle(loadTone(cpu))}>{formatPercent(cpu, locale)}</Text>
      <Text style={styles.label}>{t("hostLoad.ramShort")}</Text>
      <Text style={valueStyle(loadTone(ram))}>{formatPercent(ram, locale)}</Text>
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
