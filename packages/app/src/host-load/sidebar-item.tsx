import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { View, type PressableStateCallbackType } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useIsCompactFormFactor } from "@/constants/layout";
import { openSettingsFromSidebar } from "@/navigation/settings-navigation";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav/model";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { buildSettingsHostSectionRoute } from "@/utils/host-routes";
import { InlineLoadMeter } from "./meters";
import { memoryUsedPercent } from "./model";
import { useHostLoad } from "./queries";

function triggerStyle({ hovered }: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.trigger, hovered && styles.triggerHovered];
}

/**
 * The sidebar footer's host load entry: CPU and RAM meters for one host in a single line.
 * Pressing it opens that host's Load page. Polls only while it is the visible panel.
 */
export function HostLoadSidebarItem({ serverId }: { serverId: string }) {
  const { t, i18n } = useTranslation();
  const active = useRetainedPanelActive();
  const workspace = useActiveWorkspaceSelection();
  const isCompact = useIsCompactFormFactor();
  const { usage } = useHostLoad(serverId, active);
  const label = t(builtinSidebarNavLabelKey("host-load"));
  const locale = i18n.resolvedLanguage;
  const open = useCallback(() => {
    openSettingsFromSidebar({
      workspace,
      isCompact,
      route: buildSettingsHostSectionRoute(serverId, "load"),
    });
  }, [isCompact, serverId, workspace]);

  return (
    <PressHighlight
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={triggerStyle}
      highlightStyle={styles.triggerPressed}
      testID="sidebar-host-load"
    >
      <View style={styles.line}>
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
      </View>
    </PressHighlight>
  );
}

const styles = StyleSheet.create((theme) => ({
  trigger: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    // Same row geometry and leading rail as the Usage item and the footer icons.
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
  line: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    overflow: "hidden",
  },
}));
