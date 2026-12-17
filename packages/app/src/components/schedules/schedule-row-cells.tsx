import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import Check from "lucide-react-native/icons/check";
import CircleX from "lucide-react-native/icons/circle-x";
import { useCallback, type ReactElement } from "react";
import { Text, View, type PressableProps, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { bySizing, mapLayout, TOUCH_TARGET } from "@/components/ui/control-geometry";
import { PressHighlight } from "@/components/ui/press-highlight";
import { StatusBadge, type StatusBadgeVariant } from "@/components/ui/status-badge";
import { isNative } from "@/constants/platform";
import { useRelativeTimeLabel, useTimeAgo } from "@/hooks/use-time-ago";
import type { ScheduleDerivedState } from "@/schedules/schedule-derivation";
import type { ScheduleLastRun, ScheduleLastRunTarget } from "@/schedules/schedule-list-model";
import { FONT_SIZE, ICON_SIZE, type Theme } from "@/styles/theme";
import { describeNextRun, type ScheduleWhenLabel } from "@/utils/schedule-format";

const ThemedArrowUpRight = withUnistyles(ArrowUpRight);
const ThemedCheck = withUnistyles(Check);
const ThemedCircleX = withUnistyles(CircleX);

const successColorMapping = (theme: Theme) => ({ color: theme.colors.statusSuccess });
const dangerColorMapping = (theme: Theme) => ({ color: theme.colors.statusDanger });
const warningColorMapping = (theme: Theme) => ({ color: theme.colors.statusWarning });

/**
 * How far the Last run's hit area overhangs its content, so on touch it is at least 44pt tall
 * however short its text renders, without moving the content or making the row taller. A near
 * miss opens the run, not the editor.
 */
const LAST_RUN_HIT_OVERHANG = bySizing({
  touch: (TOUCH_TARGET - FONT_SIZE.sm) / 2,
  pointer: 0,
});

const needsYouArrow = <ThemedArrowUpRight size={ICON_SIZE.xs} uniProps={warningColorMapping} />;

function countSuffix(count: number): string {
  return count > 1 ? ` · ${count}` : "";
}

/** The cadence in words, or the raw cron in mono. */
export function ScheduleWhenText({ when }: { when: ScheduleWhenLabel }): ReactElement {
  return <Text style={when.mono ? styles.whenMono : styles.cellText}>{when.text}</Text>;
}

function TimeAgo({ startedAt }: { startedAt: string }): ReactElement {
  const label = useTimeAgo(new Date(startedAt));
  return <Text style={styles.cellText}>{label}</Text>;
}

function failedRunLabel(reason: string | null): string {
  return reason ? `Open failed run: ${reason}` : "Open failed run";
}

/**
 * How the last run went. Needs you opens the waiting run's agent (or that run, when it has none);
 * Failed always opens the failed run, whose page has Open agent. With `showReason`, Failed's
 * reason sits under it inside the same pressable: a sibling below would cover the hit area's
 * overhang and open the editor.
 */
export function ScheduleLastRunCell({
  lastRun,
  onOpen,
  showReason,
  testID,
}: {
  lastRun: ScheduleLastRun;
  onOpen: (target: ScheduleLastRunTarget) => void;
  showReason: boolean;
  testID?: string;
}): ReactElement {
  switch (lastRun.kind) {
    case "needs-you":
      return (
        <LastRunPressable
          target={lastRun.target}
          onOpen={onOpen}
          label={`Open run that needs you${countSuffix(lastRun.count)}`}
          testID={testID}
        >
          <StatusBadge
            label={`Needs you${countSuffix(lastRun.count)}`}
            variant="warning"
            size="xs"
            trailing={needsYouArrow}
          />
        </LastRunPressable>
      );
    case "failed": {
      const reason = showReason ? lastRun.reason : null;
      return (
        <LastRunPressable
          target={lastRun.target}
          onOpen={onOpen}
          label={failedRunLabel(reason)}
          testID={testID}
        >
          <View style={styles.failedCell}>
            <View style={styles.inline}>
              <ThemedCircleX size={ICON_SIZE.sm} uniProps={dangerColorMapping} />
              <Text style={styles.failedText}>{`Failed${countSuffix(lastRun.count)}`}</Text>
              <TimeAgo startedAt={lastRun.startedAt} />
            </View>
            {reason ? <Text style={styles.reason}>{reason}</Text> : null}
          </View>
        </LastRunPressable>
      );
    }
    case "succeeded":
      return (
        <View style={styles.inline} testID={testID}>
          <ThemedCheck size={ICON_SIZE.sm} uniProps={successColorMapping} />
          <TimeAgo startedAt={lastRun.startedAt} />
        </View>
      );
    case "running":
      return (
        <View style={styles.inline} testID={testID}>
          <View style={styles.runningDot} />
          <Text style={styles.runningText}>Running</Text>
        </View>
      );
    case "time":
      return (
        <View style={styles.inline} testID={testID}>
          <TimeAgo startedAt={lastRun.startedAt} />
        </View>
      );
    case "never":
      return (
        <View style={styles.inline} testID={testID}>
          <Text style={styles.cellText}>Never</Text>
        </View>
      );
  }
}

function LastRunPressable({
  target,
  onOpen,
  label,
  style = lastRunPressableStyle,
  testID,
  children,
}: {
  target: ScheduleLastRunTarget;
  onOpen: (target: ScheduleLastRunTarget) => void;
  label: string;
  style?: PressableProps["style"];
  testID?: string;
  children: ReactElement;
}): ReactElement {
  const handlePress = useCallback(() => onOpen(target), [onOpen, target]);
  return (
    <PressHighlight
      // Inside the row's own button: a nested <button> is invalid on the web.
      accessibilityRole={isNative ? "button" : undefined}
      accessibilityLabel={label}
      onPress={handlePress}
      hitSlop={4}
      style={style}
      highlightStyle={styles.pressablePressed}
      testID={testID}
    >
      {children}
    </PressHighlight>
  );
}

function lastRunPressableStyle({ pressed }: PressableStateCallbackType) {
  return [styles.pressable, pressed && styles.pressablePressed];
}

function failedReasonPressableStyle({ pressed }: PressableStateCallbackType) {
  return [styles.reasonPressable, pressed && styles.pressablePressed];
}

/**
 * A failed run's reason, in full, under a stacked row's meta line. It opens the run as Failed
 * does, since it covers the lower part of Failed's hit area. It has no overhang of its own.
 */
export function ScheduleFailedReason({
  lastRun,
  onOpen,
}: {
  lastRun: ScheduleLastRun;
  onOpen: (target: ScheduleLastRunTarget) => void;
}): ReactElement | null {
  if (lastRun.kind !== "failed" || !lastRun.reason) {
    return null;
  }
  return (
    <LastRunPressable
      target={lastRun.target}
      onOpen={onOpen}
      label={failedRunLabel(lastRun.reason)}
      style={failedReasonPressableStyle}
    >
      <Text style={styles.reason}>{lastRun.reason}</Text>
    </LastRunPressable>
  );
}

const STATE_BADGES: Partial<
  Record<ScheduleDerivedState, { label: string; variant: StatusBadgeVariant }>
> = {
  paused: { label: "Paused", variant: "muted" },
  targetGone: { label: "Agent gone", variant: "error" },
  finished: { label: "Finished", variant: "muted" },
  expired: { label: "Expired", variant: "muted" },
};

/** When it runs next, or why it won't: Paused, Agent gone, Finished, Expired. */
export function ScheduleNextRunCell({
  state,
  nextRunAt,
}: {
  state: ScheduleDerivedState;
  nextRunAt: string | null;
}): ReactElement {
  const badge = STATE_BADGES[state];
  if (badge) {
    return (
      <View style={styles.inline}>
        <StatusBadge label={badge.label} variant={badge.variant} size="xs" />
      </View>
    );
  }
  return <NextRunText nextRunAt={nextRunAt} />;
}

function parseNextRunAt(nextRunAt: string | null): Date | null {
  const date = nextRunAt ? new Date(nextRunAt) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

/** "in 5m" that keeps itself current, as the Last run's time does. */
function NextRunText({ nextRunAt }: { nextRunAt: string | null }): ReactElement {
  const label = useRelativeTimeLabel(parseNextRunAt(nextRunAt), describeNextRun);
  return <Text style={styles.cellText}>{label || "—"}</Text>;
}

const styles = StyleSheet.create((theme) => ({
  cellText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  whenMono: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.mono,
  },
  inline: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: theme.spacing[1],
  },
  failedText: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
    textDecorationLine: "underline",
    textDecorationStyle: "dotted",
  },
  runningDot: {
    width: 6,
    height: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.statusDotRunning,
  },
  runningText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  pressable: {
    alignSelf: "flex-start",
    borderRadius: theme.borderRadius.base,
    paddingVertical: LAST_RUN_HIT_OVERHANG,
    marginVertical: mapLayout(LAST_RUN_HIT_OVERHANG, (overhang) => -overhang),
  },
  pressablePressed: {
    opacity: theme.opacity[50],
  },
  reasonPressable: {
    alignSelf: "flex-start",
    borderRadius: theme.borderRadius.base,
  },
  failedCell: {
    gap: theme.spacing[1],
  },
  reason: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
  },
}));
