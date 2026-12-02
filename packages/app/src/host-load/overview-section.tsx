import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { settingsStyles } from "@/styles/settings";
import { InlineLoadMeter } from "./meters";
import { fullestDiskPercent, memoryUsedPercent } from "./model";
import { useHostLoad } from "./queries";

/**
 * A host's CPU, memory and fullest disk on one line, for its Connected hosts row in About, so an
 * overloaded host stands out across all of them. Nothing while the host is offline (the row says
 * so); a hint when the host is too old to report. Polls only while mounted.
 */
export function HostLoadInlineMeters({ serverId }: { serverId: string }) {
  const { t, i18n } = useTranslation();
  const { isConnected, supported, usage } = useHostLoad(serverId);
  const locale = i18n.resolvedLanguage;

  if (!isConnected) return null;
  if (!supported)
    return <Text style={settingsStyles.rowHint}>{t("hostLoad.updateHostShort")}</Text>;

  return (
    <View style={styles.meters} testID={`host-load-meters-${serverId}`}>
      <InlineLoadMeter
        label={t("hostLoad.cpu")}
        percent={usage?.cpu.usagePercent}
        locale={locale}
      />
      <InlineLoadMeter
        label={t("hostLoad.ramShort")}
        percent={usage ? memoryUsedPercent(usage) : undefined}
        locale={locale}
      />
      <InlineLoadMeter
        label={t("hostLoad.diskShort")}
        percent={usage ? fullestDiskPercent(usage) : undefined}
        locale={locale}
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  meters: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[4],
  },
}));
