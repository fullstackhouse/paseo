import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PointerEvent as RNPointerEvent,
} from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { isWeb } from "@/constants/platform";
import type { Theme } from "@/styles/theme";
import { UsageMeter } from "@/usage/meter";
import {
  chartPaths,
  chartX,
  chartY,
  nearestPoint,
  type ChartFrame,
  type HistoryPoint,
} from "./history-model";
import { formatPercent, loadTone } from "./model";

const PLOT_HEIGHT = 48;

export type HistoryWindow = Omit<ChartFrame, "width" | "height">;

/**
 * One resource on the Load page: its name and live reading, the last hour as a chart, and what the
 * reading is made of. A host without history (too old, or just started) shows a bar instead.
 * Hovering (web) or touching (native) the chart shows the reading at that time.
 */
export function ResourceRow({
  label,
  percent,
  hint,
  history,
  window,
  showBorder,
  testID,
}: {
  label: string;
  percent: number | undefined;
  hint?: string | null;
  history: HistoryPoint[] | null;
  window: HistoryWindow | null;
  showBorder: boolean;
  testID?: string;
}) {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const [hovered, setHovered] = useState<HistoryPoint | undefined>(undefined);
  const tone = loadTone(hovered?.value ?? percent);
  const valueText = formatPercent(hovered ? hovered.value : percent, locale);

  return (
    <View style={[styles.row, showBorder ? styles.rowBorder : null]} testID={testID}>
      <View style={styles.rowLine}>
        <Text style={styles.rowLabel} numberOfLines={1}>
          {label}
        </Text>
        <Text style={valueStyle(tone)}>
          {hovered ? `${formatTime(hovered.at, locale)} · ${valueText}` : valueText}
        </Text>
      </View>
      {history && window ? (
        <HistoryPlot
          label={label}
          points={history}
          window={window}
          hovered={hovered}
          onHover={setHovered}
        />
      ) : (
        <UsageMeter percent={percent ?? 0} tone={loadTone(percent)} />
      )}
      {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
    </View>
  );
}

/** "1 h ago … Now" under the last row, once the rows show charts. */
export function HistoryAxis() {
  const { t } = useTranslation();
  return (
    <View style={styles.axis}>
      <Text style={styles.rowHint}>{t("hostLoad.history.start")}</Text>
      <Text style={styles.rowHint}>{t("hostLoad.history.now")}</Text>
    </View>
  );
}

function HistoryPlot({
  label,
  points,
  window,
  hovered,
  onHover,
}: {
  label: string;
  points: HistoryPoint[];
  window: HistoryWindow;
  hovered: HistoryPoint | undefined;
  onHover: (point: HistoryPoint | undefined) => void;
}) {
  const [width, setWidth] = useState(0);
  const plotRef = useRef<View>(null);
  const frame: ChartFrame = useMemo(
    () => ({ ...window, width, height: PLOT_HEIGHT }),
    [window, width],
  );
  const paths = useMemo(() => chartPaths(points, frame), [points, frame]);
  const cursor = useMemo(
    () =>
      hovered?.value === undefined
        ? null
        : { x: chartX(hovered.at, frame), y: chartY(hovered.value, frame) },
    [hovered, frame],
  );

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  }, []);
  const moveTo = useCallback(
    (x: number) => {
      if (width <= 0) return;
      const share = Math.min(1, Math.max(0, x / width));
      onHover(nearestPoint(points, window.start + share * (window.end - window.start)));
    },
    [onHover, points, width, window.end, window.start],
  );
  const clear = useCallback(() => onHover(undefined), [onHover]);
  const onPointerMove = useCallback(
    (event: RNPointerEvent) => {
      // Web only: the plot's DOM node gives the pointer's position inside it.
      const node = plotRef.current as unknown as HTMLElement | null;
      if (!node) return;
      moveTo(event.nativeEvent.clientX - node.getBoundingClientRect().left);
    },
    [moveTo],
  );
  const onTouch = useCallback(
    (event: GestureResponderEvent) => moveTo(event.nativeEvent.locationX),
    [moveTo],
  );

  return (
    <View
      ref={plotRef}
      style={styles.plot}
      onLayout={onLayout}
      accessibilityLabel={label}
      {...(isWeb
        ? { onPointerMove, onPointerLeave: clear }
        : {
            onStartShouldSetResponder: () => true,
            onResponderGrant: onTouch,
            onResponderMove: onTouch,
            onResponderRelease: clear,
            onResponderTerminate: clear,
            onResponderTerminationRequest: () => true,
          })}
    >
      {width > 0 ? (
        <ThemedHistorySvg
          width={width}
          line={paths.line}
          area={paths.area}
          cursor={cursor}
          uniProps={historyColors}
        />
      ) : null}
    </View>
  );
}

function HistorySvg({
  width,
  line,
  area,
  cursor,
  lineColor,
  gridColor,
  surfaceColor,
}: {
  width: number;
  line: string;
  area: string;
  cursor: { x: number; y: number } | null;
  lineColor: string;
  gridColor: string;
  surfaceColor: string;
}) {
  return (
    <Svg width={width} height={PLOT_HEIGHT}>
      <Line
        x1={0}
        x2={width}
        y1={PLOT_HEIGHT - 0.5}
        y2={PLOT_HEIGHT - 0.5}
        stroke={gridColor}
        strokeWidth={1}
      />
      <Path d={area} fill={lineColor} fillOpacity={0.08} />
      <Path
        d={line}
        stroke={lineColor}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
      {cursor ? (
        <>
          <Line
            x1={cursor.x}
            x2={cursor.x}
            y1={0}
            y2={PLOT_HEIGHT}
            stroke={gridColor}
            strokeWidth={1}
          />
          <Circle
            cx={cursor.x}
            cy={cursor.y}
            r={4}
            fill={lineColor}
            stroke={surfaceColor}
            strokeWidth={2}
          />
        </>
      ) : null}
    </Svg>
  );
}

const ThemedHistorySvg = withUnistyles(HistorySvg);

function historyColors(theme: Theme) {
  return {
    lineColor: theme.colors.foreground,
    gridColor: theme.colors.border,
    surfaceColor: theme.colors.surface1,
  };
}

function valueStyle(tone: ReturnType<typeof loadTone>) {
  if (tone === "danger") return styles.valueDanger;
  if (tone === "warning") return styles.valueWarning;
  return styles.value;
}

function formatTime(at: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(at);
}

const styles = StyleSheet.create((theme) => ({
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
  value: {
    flexShrink: 0,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontVariant: ["tabular-nums"],
  },
  valueWarning: {
    flexShrink: 0,
    color: theme.colors.statusWarning,
    fontSize: theme.fontSize.base,
    fontVariant: ["tabular-nums"],
  },
  valueDanger: {
    flexShrink: 0,
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.base,
    fontVariant: ["tabular-nums"],
  },
  rowHint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  plot: {
    height: PLOT_HEIGHT,
  },
  axis: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[4],
    paddingBottom: theme.spacing[3],
  },
}));
