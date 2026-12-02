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

/**
 * A card row for one resource: its name and reading on a line, the bar, and what the reading is
 * made of.
 */
export function LoadMeterRow({
  label,
  valueText,
  percent,
  hint,
  showBorder,
  testID,
}: {
  label: string;
  valueText: string;
  percent: number | undefined;
  hint?: string | null;
  showBorder: boolean;
  testID?: string;
}) {
  return (
    <View style={[styles.row, showBorder ? styles.rowBorder : null]} testID={testID}>
      <View style={styles.rowLine}>
        <Text style={styles.rowLabel} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.rowValue}>{valueText}</Text>
      </View>
      <UsageMeter percent={percent ?? 0} tone={loadTone(percent)} />
      {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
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
  row: {
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[4],
    paddingHorizontal: theme.spacing[4],
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  rowLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: theme.spacing[3],
  },
  rowLabel: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  rowValue: {
    flexShrink: 0,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontVariant: ["tabular-nums"],
  },
  rowHint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
