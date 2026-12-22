import {
  useCallback,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { Pressable, Text, View, type NativeSyntheticEvent } from "react-native";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  MENU_ITEM_HEIGHT,
  MenuRoot,
  MenuSeparator,
  MenuSurface,
  MenuTrigger,
  useMenuContext,
  useMenuDepth,
  type MenuPageDefinition,
  type MenuTriggerState,
} from "@/components/ui/menu";
import { StatusRing } from "@/components/status-ring";
import { StatusWaitingRing } from "@/components/status-ring/waiting";
import { bySizing, resolveLayoutValue } from "@/components/ui/control-geometry";
import {
  HorizontalScrollBoundaryShades,
  useHorizontalScrollBoundary,
} from "@/components/ui/horizontal-scroll-boundary";
import { STATUS_RING_HALO_INSET } from "@/components/status-ring/geometry";
import { CHAT_COLUMN_RAIL_DATASET } from "@/chat-rail";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { usePanelAwareHorizontalScrollGesture } from "@/mobile-panels/gestures";
import { getStatusDotColor } from "@/utils/status-dot-color";
import { STATUS_INDICATOR_FILLED_DOT_SIZE } from "@/utils/status-indicator-geometry";
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";
import { EdgeFade } from "@/components/ui/edge-fade";
import { PILL_HEIGHT, pillStyles } from "@/components/ui/pill";
import { COMPOSER_PILL_CLEARANCE, resolveComposerPillClearance } from "./pill-styles";
import type { Theme } from "@/styles/theme";

const ThemedChevronRight = withUnistyles(ChevronRight);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const GROUP_CHEVRON_SIZE = 14;
/** How far the fade reaches above the pills, so text dissolves before it meets them. */
const FADE_OVERHANG = 12;

function fadeHeight(clearance: number): number {
  return clearance + PILL_HEIGHT + FADE_OVERHANG;
}

/** Solid through the gap under the pills and up to their middle. */
function fadeSolidFraction(clearance: number): number {
  return (clearance + PILL_HEIGHT / 2) / fadeHeight(clearance);
}

/**
 * The strip of pills where a pane's ambient trackers and plugin actions live.
 *
 * Trackers expose a count and a detail panel; plugin actions expose their own icon and text.
 * Trackers used to be stacked cards, so every one of them pushed the composer further down the
 * pane. Built-in and contributed pills share this one-line rail and its deterministic geometry
 * on every platform.
 *
 * The bar floats over the transcript. FSH: while it holds a pill, the transcript fades out behind
 * it, so no line shows cut in half in the gap above the composer.
 * Its host gives the scroll viewport a small bottom inset for as long as the bar is mounted, with
 * or without pills: that keeps the final footer clear, and pills that come and go every turn do not
 * move the transcript.
 */
export function ComposerTrackBar({
  children,
  trackViewportRef,
}: {
  children: ReactNode;
  trackViewportRef?: RefObject<View | null>;
}): ReactElement {
  const isCompact = useIsCompactFormFactor();
  const scrollGesture = usePanelAwareHorizontalScrollGesture();
  const scrollBoundary = useHorizontalScrollBoundary();
  const clearance = resolveComposerPillClearance(isCompact);
  // Pills render themselves or nothing, so only the track's width says whether any is there.
  const [hasPills, setHasPills] = useState(false);
  const updateBoundary = scrollBoundary.onContentSizeChange;
  const handleContentSizeChange = useCallback(
    (width: number) => {
      setHasPills(width > 0);
      updateBoundary(width);
    },
    [updateBoundary],
  );
  return (
    <View
      style={[styles.bar, isCompact ? styles.barCompact : styles.barWide]}
      dataSet={CHAT_COLUMN_RAIL_DATASET}
      pointerEvents="box-none"
    >
      {hasPills ? (
        <EdgeFade
          edge="bottom"
          solidFraction={fadeSolidFraction(clearance)}
          backdrop="surface0"
          style={isCompact ? styles.fadeCompact : styles.fadeWide}
          testID="composer-track-fade"
        />
      ) : null}
      <View ref={trackViewportRef} style={styles.trackViewport} pointerEvents="box-none">
        <GestureDetector gesture={scrollGesture}>
          <Animated.ScrollView
            testID="composer-track-scroll"
            style={styles.trackScroller}
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            onLayout={scrollBoundary.onLayout}
            onContentSizeChange={handleContentSizeChange}
            onScroll={scrollBoundary.onScroll}
            scrollEventThrottle={16}
          >
            <View style={styles.track} pointerEvents="box-none">
              {children}
            </View>
          </Animated.ScrollView>
        </GestureDetector>
        <HorizontalScrollBoundaryShades
          visible
          backdrop="surface"
          testIDPrefix="composer-track-scroll-shade"
          bottomInset={0}
          leftStyle={scrollBoundary.leftShadeStyle}
          rightStyle={scrollBoundary.rightShadeStyle}
        />
      </View>
    </View>
  );
}

export interface ComposerTrackPillSegment {
  /** Leading mark — a dot, or the running ring. `null` draws the text on its own. */
  bucket: SidebarStateBucket | null;
  /** Short enough to stay on one line alongside its siblings: "1 failed", "2/7 tasks", "3". */
  text: string;
}

export interface ComposerTrackPillProps {
  /**
   * The whole pill, left to right, at most one segment per state. One segment is the common case;
   * a tracker whose children are in several states at once gives each state its own mark so none
   * of them is hidden behind the others.
   */
  segments: readonly ComposerTrackPillSegment[];
  /** Sheet header on compact. Popovers never show one. */
  panelTitle: string;
  testID: string;
  /** Spell out anything the segments abbreviate — a bare count reads as nothing out loud. */
  accessibilityLabel?: string;
  /** Panel body. Rendered into a popover on wide screens and a sheet on compact ones. */
  children: ReactNode;
  /** Pages a row can open in place of the list (`ComposerTrackRow` `opensPage`). */
  pages?: readonly MenuPageDefinition[];
  /** Controlled open state, for a pill something else can open; uncontrolled when omitted. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Size of the panel, not the pill: the pill is as wide as its label, the panel is not. The
 * ceiling is generous because the rows carry real content — a subagent's task description, a
 * task's active form — and there is nothing above the composer competing for the space. The
 * surface still shrinks to its content and clamps to the viewport.
 */
const PANEL_MIN_WIDTH = 280;
const PANEL_MAX_WIDTH = 620;
const PANEL_MAX_HEIGHT = 440;
/**
 * Gap between the pill and its panel. Wider than a dropdown's, because the panel is not a menu
 * hanging off a control — it is a surface parked over the composer, and it needs to read as
 * separate from the pill that opened it.
 */
const PANEL_OFFSET = 12;

export function ComposerTrackPill({
  segments,
  panelTitle,
  testID,
  accessibilityLabel,
  children,
  pages,
  open,
  onOpenChange,
}: ComposerTrackPillProps): ReactElement {
  return (
    <MenuRoot compactMode="sheet" open={open} onOpenChange={onOpenChange}>
      <ComposerTrackPillTrigger
        segments={segments}
        testID={testID}
        accessibilityLabel={accessibilityLabel ?? segments.map((segment) => segment.text).join(" ")}
      />
      <MenuSurface
        side="top"
        align="start"
        offset={PANEL_OFFSET}
        sheetTitle={panelTitle}
        pages={pages}
        minWidth={PANEL_MIN_WIDTH}
        maxWidth={PANEL_MAX_WIDTH}
        maxHeight={PANEL_MAX_HEIGHT}
        scrollable
        testID={`${testID}-panel`}
      >
        {children}
      </MenuSurface>
    </MenuRoot>
  );
}

function ComposerTrackPillTrigger({
  segments,
  testID,
  accessibilityLabel,
}: {
  segments: readonly ComposerTrackPillSegment[];
  testID: string;
  accessibilityLabel: string;
}): ReactElement {
  const { open } = useMenuContext("ComposerTrackPill");
  const accessibilityState = useMemo(() => ({ expanded: open }), [open]);
  // React Native Web does not map `accessibilityState.expanded` to `aria-expanded`, so the web
  // attribute is set by hand — the same workaround header toggles use.
  const ariaExpandedProps = isWeb ? { "aria-expanded": open } : null;
  const pillStyle = useCallback(
    ({ hovered, pressed, open: isOpen }: MenuTriggerState) => [
      pillStyles.body,
      (hovered || pressed || isOpen) && pillStyles.bodyActive,
    ],
    [],
  );
  const labelStyle = useMemo(() => [pillStyles.label, open && pillStyles.labelActive], [open]);

  return (
    <MenuTrigger
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      {...ariaExpandedProps}
      style={pillStyle}
    >
      <View style={styles.segments}>
        {segments.map((segment, index) => (
          <View
            key={segment.bucket ?? "plain"}
            style={styles.segment}
            testID={`${testID}-segment-${index}`}
          >
            <ComposerTrackMark bucket={segment.bucket} />
            <Text style={labelStyle} numberOfLines={1}>
              {segment.text}
            </Text>
          </View>
        ))}
      </View>
    </MenuTrigger>
  );
}

/**
 * Actions that apply to the whole panel rather than one row, such as Retry on a failed turn. Still
 * rows: they live on a menu surface, and the divider is what separates them from the list. An
 * action that applies to one group of rows belongs on that group's `ComposerTrackGroupHeader`.
 */
export function ComposerTrackActions({
  children,
  /** False when the list below is empty — a divider with nothing under it separates nothing. */
  divided = true,
}: {
  children: ReactNode;
  divided?: boolean;
}): ReactElement {
  return (
    <>
      {children}
      {divided ? <MenuSeparator /> : null}
    </>
  );
}

/**
 * The heading over a group of rows, with the group's own actions at its trailing edge. A group
 * that can fold is a row you press; its chevron says which way it is. Actions on the heading apply
 * to its rows only, so a bulk action names its scope by where it sits. Children are those actions.
 */
export function ComposerTrackGroupHeader({
  label,
  collapsed,
  onToggle,
  children,
  testID,
}: {
  label: string;
  /** Set only on a group that folds. */
  collapsed?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
  testID?: string;
}): ReactElement {
  const content = (
    <>
      <Text style={styles.groupLabel} numberOfLines={1}>
        {label}
      </Text>
      {/* After the label, so every group's label starts on the same rail whether it folds or not. */}
      {collapsed === undefined ? null : (
        <ThemedChevronRight
          size={GROUP_CHEVRON_SIZE}
          uniProps={mutedColorMapping}
          style={collapsed ? undefined : styles.chevronOpen}
        />
      )}
      {children ? <View style={styles.groupActions}>{children}</View> : null}
    </>
  );
  if (!onToggle) {
    return (
      <View style={styles.row} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <ComposerTrackRow
      accessibilityLabel={label}
      testID={testID}
      closeOnSelect={false}
      onPress={onToggle}
    >
      {content}
    </ComposerTrackRow>
  );
}

export interface ComposerTrackRowProps {
  /** A function child receives the row's own hover/press state, for hover-revealed actions. */
  children: ReactNode | ((state: { active: boolean }) => ReactNode);
  /** Rows that open something are pressable and fill on press or hover. A read-only row is not. */
  onPress?: () => void;
  /**
   * Dismiss the panel when this row is chosen. Same name, same default as `MenuItem`, because it
   * is the same decision: a row that navigates away is done with the panel, a row whose result
   * lands inside the panel is not.
   */
  closeOnSelect?: boolean;
  /**
   * A page of the panel this row opens in place of the list, instead of running `onPress`. The
   * panel stays open: Back returns to the list.
   */
  opensPage?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  /** The row's pressable, for a panel that hands focus back to the row that opened a view. */
  pressableRef?: Ref<View>;
}

/**
 * Whether a focus event came from the keyboard. On web a popover focuses its first row when it
 * opens and a clicked row keeps focus, and neither should look hovered; `:focus-visible` tells
 * those apart from Tab. Native has no pointer focus to rule out.
 */
function isKeyboardFocus(event: NativeSyntheticEvent<unknown>): boolean {
  if (!isWeb) return true;
  const target = event.target as unknown as Element | null;
  return target?.matches?.(":focus-visible") ?? false;
}

/**
 * One line in a track panel. Every track uses it, so a subagent and a task sit on the same rail
 * and the same rhythm however different their contents are — the panels are one surface family,
 * not one design per tracker.
 *
 * Hover lives on the outer plain View and press on the inner Pressable, per docs/hover.md: rows
 * carry action buttons, and a Pressable tracking its own hover fights every Pressable inside it.
 *
 * A press is a menu selection, not a bare callback: the panel is a menu surface, so dismissal —
 * and on iOS the wait for UIKit to finish tearing the sheet down before the action runs — belongs
 * to the engine that opened it. The row only decides whether choosing it ends the panel.
 */
export function ComposerTrackRow({
  children,
  onPress,
  closeOnSelect = true,
  opensPage,
  disabled = false,
  accessibilityLabel,
  testID,
  pressableRef,
}: ComposerTrackRowProps): ReactElement {
  const { selectItem, openSub } = useMenuContext("ComposerTrackRow");
  const depth = useMenuDepth();
  const [hovered, setHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setHovered(true), []);
  const handlePointerLeave = useCallback(() => setHovered(false), []);
  // Keyboard focus anywhere in the row counts as hover, so Tab never lands on a hidden action.
  const [focused, setFocused] = useState(false);
  const handleFocus = useCallback(
    (event: NativeSyntheticEvent<unknown>) => setFocused(isKeyboardFocus(event)),
    [],
  );
  const handleBlur = useCallback(() => setFocused(false), []);
  const handleSelect = useCallback(() => {
    if (opensPage) {
      selectItem(() => openSub({ id: opensPage, depth }), false);
      return;
    }
    selectItem(onPress, closeOnSelect);
  }, [closeOnSelect, depth, onPress, openSub, opensPage, selectItem]);

  const itemDataSet = useMemo(
    () => ({ menuItem: "true", menuDisabled: disabled ? "true" : "false" }),
    [disabled],
  );

  const renderRow = useCallback(
    (active: boolean) => (
      <View style={active ? styles.rowActive : styles.row}>
        {typeof children === "function" ? children({ active }) : children}
      </View>
    ),
    [children],
  );
  const renderPressed = useCallback(
    ({ pressed }: { pressed: boolean }) => renderRow(hovered || focused || pressed),
    [focused, hovered, renderRow],
  );

  if (!onPress && !opensPage) {
    return <View accessibilityLabel={accessibilityLabel}>{renderRow(false)}</View>;
  }

  return (
    <View
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <Pressable
        ref={pressableRef}
        accessibilityRole="menuitem"
        dataSet={itemDataSet}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        disabled={disabled}
        onPress={handleSelect}
      >
        {renderPressed}
      </Pressable>
    </View>
  );
}

/**
 * A segment's state mark. Running is the ring every other running indicator in the app uses; the
 * rest are the dot it grows from.
 *
 * Each one is sized to the glyph you can see rather than to a slot wide enough for the largest of
 * them. The mark leads the pill, so a box wider than its glyph is padding on both sides at once:
 * it holds the dot off the pill's leading edge while the label runs flush to the trailing one, and
 * it opens a gap to its own label as wide as the gap to the next segment. The ring's halo is
 * knockout for marks that sit on top of an icon, and nothing sits under this one, so it comes off
 * too — leaving every mark's visible edge on the same rail whatever state it is in.
 */
export function ComposerTrackMark({
  bucket,
}: {
  bucket: SidebarStateBucket | null;
}): ReactElement | null {
  if (!bucket) {
    return null;
  }
  if (bucket === "running") {
    return (
      <View style={styles.ringMark}>
        <StatusRing />
      </View>
    );
  }
  if (bucket === "waiting") {
    return (
      <View style={styles.ringMark}>
        <StatusWaitingRing />
      </View>
    );
  }
  return <View style={dotColorStyle(bucket)} />;
}

function dotColorStyle(bucket: Exclude<SidebarStateBucket, "running" | "waiting">) {
  switch (bucket) {
    case "needs_input":
      return styles.dotNeedsInput;
    case "failed":
      return styles.dotFailed;
    case "attention":
      return styles.dotAttention;
    case "done":
      return styles.dotDone;
    case "blocked":
      return styles.dotBlocked;
  }
}

const styles = StyleSheet.create((theme) => {
  // Colours come from the one bucket-to-colour map so the pill cannot drift from the status dots
  // everywhere else, and are baked into each variant so the style prop stays a stable object.
  const statusDot = (bucket: Exclude<SidebarStateBucket, "running" | "waiting">) => ({
    width: STATUS_INDICATOR_FILLED_DOT_SIZE,
    height: STATUS_INDICATOR_FILLED_DOT_SIZE,
    borderRadius: theme.borderRadius.full,
    backgroundColor: getStatusDotColor({ theme, bucket, showDoneAsInactive: true }) ?? undefined,
  });

  // The rail every panel row sits on: inset from the panel edge so the fill is a rounded block
  // inside it, and tall enough that revealing an action button cannot resize the row.
  //
  // Touch and pointer sizing differ here and only here. A finger needs the row a menu row gets
  // on touch (`MENU_ITEM_HEIGHT` is always its touch value at `xs`); a pointer does not, and the
  // popover keeps its density.
  const trackRow = {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    minHeight: bySizing({
      touch: resolveLayoutValue(MENU_ITEM_HEIGHT, { compactLayout: true }),
      pointer: 32,
    }),
    marginHorizontal: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: bySizing({ touch: theme.spacing[2], pointer: theme.spacing[1] }),
    borderRadius: theme.borderRadius.md,
  } as const;

  return {
    bar: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      paddingHorizontal: theme.spacing[4],
    },
    fadeCompact: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      height: fadeHeight(COMPOSER_PILL_CLEARANCE.compact),
    },
    fadeWide: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      height: fadeHeight(COMPOSER_PILL_CLEARANCE.wide),
    },
    barCompact: {
      paddingBottom: COMPOSER_PILL_CLEARANCE.compact,
    },
    barWide: {
      paddingBottom: COMPOSER_PILL_CLEARANCE.wide,
    },
    trackViewport: {
      width: "100%",
      maxWidth: theme.contentMaxWidth,
      minWidth: 0,
      flexGrow: 0,
      flexShrink: 1,
    },
    // Only as wide as its pills, so the rest of the row passes touches to the transcript. The
    // scroller can't use box-none for that: Android's horizontal ScrollView won't scroll with it.
    trackScroller: {
      alignSelf: "flex-start",
      // Web sizes a flex-start scroller to its content, so without a cap it overflows the bar.
      maxWidth: "100%",
    },
    track: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[1],
    },
    row: trackRow,
    groupLabel: {
      flexShrink: 1,
      flexBasis: "auto",
      minWidth: 0,
      fontSize: theme.fontSize.sm,
      color: theme.colors.foregroundMuted,
    },
    groupActions: {
      marginLeft: "auto",
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[1],
    },
    chevronOpen: {
      transform: [{ rotate: "90deg" }],
    },
    rowActive: { ...trackRow, backgroundColor: theme.colors.surface2 },
    // Segments sit twice as far apart as a mark sits from its own text, so a count reads as
    // belonging to the mark on its left rather than to the words on its right.
    segments: {
      flexDirection: "row",
      alignItems: "center",
      flexShrink: 1,
      minWidth: 0,
      gap: theme.spacing[4],
    },
    segment: {
      flexDirection: "row",
      alignItems: "center",
      flexShrink: 1,
      minWidth: 0,
      gap: theme.spacing[2],
    },
    // Trims the ring's halo so the circle you can see is the box, like the dot's box is the dot.
    ringMark: {
      margin: -STATUS_RING_HALO_INSET,
    },
    dotNeedsInput: statusDot("needs_input"),
    dotFailed: statusDot("failed"),
    dotAttention: statusDot("attention"),
    dotDone: statusDot("done"),
    dotBlocked: statusDot("blocked"),
  };
});
