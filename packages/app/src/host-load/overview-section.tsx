import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useRouter } from "expo-router";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SettingsRevealText } from "@/components/settings/reveal-text";
import { useHosts } from "@/runtime/host-runtime";
import type { HostProfile } from "@/types/host-connection";
import { settingsStyles } from "@/styles/settings";
import { buildSettingsHostSectionRoute } from "@/utils/host-routes";
import { InlineLoadMeter } from "./meters";
import { fullestDiskPercent, memoryUsedPercent } from "./model";
import { useHostLoad } from "./queries";

/**
 * Every host with its CPU, memory and fullest disk in one row, so an overloaded host stands out
 * across all of them. A row opens that host's Load page. Polls only while mounted.
 */
export function HostLoadOverviewSection() {
  const { t } = useTranslation();
  const hosts = useHosts();
  if (hosts.length === 0) return null;
  return (
    <SettingsSection title={t("hostLoad.overviewTitle")} testID="host-load-overview">
      <View style={settingsStyles.card}>
        {hosts.map((host, index) => (
          <HostLoadOverviewRow key={host.serverId} host={host} showBorder={index > 0} />
        ))}
      </View>
    </SettingsSection>
  );
}

function HostLoadOverviewRow({ host, showBorder }: { host: HostProfile; showBorder: boolean }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { isConnected, supported, usage } = useHostLoad(host.serverId);
  const open = useCallback(() => {
    router.push(buildSettingsHostSectionRoute(host.serverId, "load"));
  }, [host.serverId, router]);
  const style = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.row,
      showBorder && settingsStyles.rowBorder,
      Boolean(hovered) && styles.rowHovered,
    ],
    [showBorder],
  );
  const locale = i18n.resolvedLanguage;

  let status: string | null = null;
  if (!isConnected) status = t("hostLoad.offline");
  else if (!supported) status = t("hostLoad.updateHostShort");

  return (
    <PressHighlight
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`${host.label}, ${t("hostLoad.title")}`}
      style={style}
      highlightStyle={styles.rowPressed}
      testID={`host-load-overview-row-${host.serverId}`}
    >
      <SettingsRevealText style={settingsStyles.rowTitle} numberOfLines={1}>
        {host.label}
      </SettingsRevealText>
      {status ? (
        <Text style={settingsStyles.rowHint}>{status}</Text>
      ) : (
        <View style={styles.meters}>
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
      )}
    </PressHighlight>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
  },
  rowHovered: {
    backgroundColor: theme.colors.surface2,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface3,
  },
  meters: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[4],
  },
}));
