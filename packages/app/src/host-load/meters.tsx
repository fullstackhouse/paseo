import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { UsageMeter } from "@/usage/meter";
import { formatPercent, loadTone } from "./model";

/**
 * A meter in one line: a muted label, a bar, the percent. Grey while the reading is normal, so a
 * row of them stays quiet until one crosses a threshold. `percent` is undefined when unknown.
 */
export function InlineLoadMeter({
  label,
  percent,
  locale,
}: {
  label: string;
  percent: number | undefined;
  locale?: string;
}) {
  const tone = loadTone(percent);
  const text = formatPercent(percent, locale);
  return (
    <View style={styles.inline} accessible accessibilityLabel={`${label} ${text}`}>
      <Text style={styles.inlineLabel} numberOfLines={1}>
        {label}
      </Text>
      <UsageMeter
        percent={percent ?? 0}
        tone={tone}
        quiet={tone === "default"}
        style={styles.inlineTrack}
      />
      <Text style={styles.inlineValue} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  inline: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
  },
  inlineLabel: {
    flexShrink: 0,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  inlineTrack: {
    flex: 1,
    minWidth: 16,
  },
  inlineValue: {
    flexShrink: 0,
    minWidth: 32,
    textAlign: "right",
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
}));
