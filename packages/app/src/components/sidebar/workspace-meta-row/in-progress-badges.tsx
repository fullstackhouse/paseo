import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleDashed from "lucide-react-native/icons/circle-dashed";
import Eye from "lucide-react-native/icons/eye";
import { HOST_BADGE_ICON_SIZE } from "@/hosts/host-badge";
import type { Theme } from "@/styles/theme";
import type { InProgressBadge } from "./in-progress-items";

const ThemedCircleAlert = withUnistyles(CircleAlert);
const ThemedCircleDashed = withUnistyles(CircleDashed);
const ThemedEye = withUnistyles(Eye);

const warningMapping = (theme: Theme) => ({ color: theme.colors.statusWarning });
const mutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

/** The badges on the meta line, after the row's own items and before plugin items. */
export function InProgressBadges({ badges }: { badges: readonly InProgressBadge[] }) {
  return badges.map((badge) => <InProgressBadgeItem key={badge.kind} badge={badge} />);
}

function InProgressBadgeItem({ badge }: { badge: InProgressBadge }) {
  const { t } = useTranslation();
  if (badge.kind === "notMoving") {
    return (
      <View style={styles.item} testID="sidebar-workspace-not-moving">
        <ThemedCircleAlert size={HOST_BADGE_ICON_SIZE} uniProps={warningMapping} />
        <Text style={styles.warningText} numberOfLines={1}>
          {t("sidebar.inProgress.notMoving", { count: badge.count })}
        </Text>
      </View>
    );
  }
  if (badge.kind === "inProgress") {
    return (
      <View style={styles.item} testID="sidebar-workspace-in-progress">
        <ThemedCircleDashed size={HOST_BADGE_ICON_SIZE} uniProps={mutedMapping} />
        <Text style={styles.mutedText} numberOfLines={1}>
          {t("sidebar.inProgress.inProgress", { count: badge.count })}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.item} testID="sidebar-workspace-awaiting-review">
      <ThemedEye size={HOST_BADGE_ICON_SIZE} uniProps={mutedMapping} />
      <Text style={styles.mutedText} numberOfLines={1}>
        {badge.count > 1
          ? t("sidebar.inProgress.awaitingReviewCount", { count: badge.count })
          : t("sidebar.inProgress.awaitingReview")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // Short counts that explain the row's group, so they keep their width; the branch, project and
  // labels give way first.
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  warningText: {
    color: theme.colors.statusWarning,
    fontSize: theme.fontSize.sm,
    lineHeight: 16,
  },
  mutedText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: 16,
  },
}));
