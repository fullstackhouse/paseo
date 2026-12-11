import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Switch } from "@/components/ui/switch";

/**
 * Shown on a fork's New workspace screen: once the new agent starts, archive the workspace the
 * chat was forked from. Off for every fork, so an archive is never a leftover choice.
 */
export function ArchiveForkSourceSwitch({
  compact,
  value,
  onValueChange,
  disabled,
}: {
  compact: boolean;
  value: boolean;
  /** Null hides the switch: the draft is not a fork. */
  onValueChange: ((value: boolean) => void) | null;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  if (!onValueChange) return null;
  const label = t("newWorkspace.archiveForkSource.label");
  return (
    <View style={compact ? styles.compact : styles.wide}>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        testID="new-workspace-archive-fork-source"
      />
      <View style={styles.text}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{t("newWorkspace.archiveForkSource.hint")}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // Lines up with the composer's border, like the Import session pill.
  wide: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    marginTop: theme.spacing[3],
  },
  compact: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    marginTop: theme.spacing[2],
  },
  text: {
    flexShrink: 1,
  },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
