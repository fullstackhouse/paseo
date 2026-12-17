import History from "lucide-react-native/icons/rotate-ccw-clock";
import MoreVertical from "lucide-react-native/icons/ellipsis-vertical";
import Pause from "lucide-react-native/icons/pause";
import Pencil from "lucide-react-native/icons/pencil";
import Play from "lucide-react-native/icons/play";
import RotateCw from "lucide-react-native/icons/rotate-cw";
import Trash2 from "lucide-react-native/icons/trash";
import { useCallback, useState, type ReactElement } from "react";
import { Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProviderIcon } from "@/components/provider-icons";
import {
  ScheduleFailedReason,
  ScheduleLastRunCell,
  ScheduleNextRunCell,
  ScheduleWhenText,
} from "@/components/schedules/schedule-row-cells";
import { isNative } from "@/constants/platform";
import { useIsCompactFormFactor } from "@/constants/layout";
import { settingsStyles } from "@/styles/settings";
import { SPACING, type Theme } from "@/styles/theme";
import type { ScheduleListRow, ScheduleLastRunTarget } from "@/schedules/schedule-list-model";
import { scheduleProductName, type ScheduleWhenLabel } from "@/utils/schedule-format";
import type { ScheduleSummary } from "@getpaseo/protocol/schedule/types";

// Themed lucide wrappers — module-scope so only the icon re-renders on theme
// change (never call useUnistyles in render). See docs/unistyles.md.
const ThemedPencil = withUnistyles(Pencil);
const ThemedHistory = withUnistyles(History);
const ThemedPause = withUnistyles(Pause);
const ThemedPlay = withUnistyles(Play);
const ThemedRotateCw = withUnistyles(RotateCw);
const ThemedTrash2 = withUnistyles(Trash2);
const ThemedKebab = withUnistyles(MoreVertical);

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const foregroundColorMapping = (theme: Theme) => ({ color: theme.colors.foreground });
const destructiveColorMapping = (theme: Theme) => ({ color: theme.colors.destructive });

const MENU_ICON_SIZE = 14;
const PROVIDER_ICON_SIZE = 16;

// Pending flags for each action so the parent table can wire a mutation hook
// and the row reflects in-flight state without owning the mutation itself.
export interface ScheduleRowPending {
  pause?: boolean;
  resume?: boolean;
  runNow?: boolean;
  delete?: boolean;
}

export interface ScheduleRowActions {
  onEdit: () => void;
  onViewRuns: () => void;
  onPause: () => void;
  onResume: () => void;
  onRunNow: () => void;
  onDelete: () => void;
  /** Needs you or Failed in the Last run cell was pressed. */
  onOpenLastRun: (target: ScheduleLastRunTarget) => void;
}

interface ScheduleRowProps extends ScheduleRowActions {
  row: ScheduleListRow;
  when: ScheduleWhenLabel;
  layout: ScheduleRowLayout;
  /** The list spans more than one host, so each row names its host. */
  showHost: boolean;
  pending?: ScheduleRowPending;
  isFirst: boolean;
}

/** Fixed widths of the wide layout's columns; Name takes the rest. Shared with the header. */
const COLUMN_WIDTH = {
  when: 150,
  lastRun: 170,
  nextRun: 96,
  host: 104,
} as const;
const NAME_MIN_WIDTH = 280;
const ROW_PADDING_X = SPACING[4];
const ROW_GAP = SPACING[3];
const KEBAB_WIDTH = MENU_ICON_SIZE + SPACING[1] * 2;
/** The card around each group's rows draws a 1px border on both sides. */
const CARD_BORDER_WIDTH = 1;

/**
 * Columns, Host included; columns with the host under the name; or stacked rows with the host in
 * their meta line.
 */
export type ScheduleRowLayout = "columns" | "columns-no-host" | "stacked";

function columnsWidth(withHost: boolean): number {
  const fixed = [
    PROVIDER_ICON_SIZE,
    NAME_MIN_WIDTH,
    COLUMN_WIDTH.when,
    COLUMN_WIDTH.lastRun,
    COLUMN_WIDTH.nextRun,
    ...(withHost ? [COLUMN_WIDTH.host] : []),
    KEBAB_WIDTH,
  ];
  const content = fixed.reduce((sum, width) => sum + width, 0);
  return content + ROW_GAP * (fixed.length - 1) + 2 * (ROW_PADDING_X + CARD_BORDER_WIDTH);
}

/** Picks a desktop row layout from the list's width inside its side padding. */
export function resolveRowLayout(width: number, showHost: boolean): ScheduleRowLayout {
  if (width >= columnsWidth(showHost)) return "columns";
  if (showHost && width >= columnsWidth(false)) return "columns-no-host";
  return "stacked";
}

/** Small provider glyph. Reads the icon color off a StyleSheet object so the
 * dynamic component (useProviderIcon) stays compliant without useUnistyles. */
function ProviderGlyph({
  provider,
  serverId,
}: {
  provider: string | null;
  serverId: string;
}): ReactElement | null {
  const Icon = useProviderIcon(provider ?? "", serverId);
  if (!provider) {
    return null;
  }
  return <Icon size={PROVIDER_ICON_SIZE} color={styles.providerIcon.color} />;
}

/**
 * Name, then the description and, outside its project's folder, the folder. Nothing is cut. A
 * `host` joins the description line, or stands as that line without one.
 */
function ScheduleNameBlock({
  row,
  host,
}: {
  row: ScheduleListRow;
  host: string | null;
}): ReactElement {
  const subtitle = [row.description, host].filter(Boolean).join(" · ");
  return (
    <>
      <Text style={styles.title}>{row.title}</Text>
      {subtitle ? <Text style={styles.description}>{subtitle}</Text> : null}
      {row.folder ? <Text style={styles.folder}>{row.folder}</Text> : null}
    </>
  );
}

/**
 * One schedule. Columns: one line (Name, When, Last run, Next run, Host, menu) aligned to the
 * name's first line; without room for Host, the host joins the line under the name. Stacked:
 * name, description, then When · Last run · Next run · host. Tapping the row opens the editor;
 * Last run's Needs you and Failed open what they name.
 *
 * Hover lives on the outer plain View (docs/hover.md): the inner Pressable owns
 * press, the nested Last run and kebab Pressables never fight it, and the row background
 * highlights without reflow.
 */
export function ScheduleRow({
  row,
  when,
  layout,
  showHost,
  pending,
  isFirst,
  onEdit,
  onViewRuns,
  onPause,
  onResume,
  onRunNow,
  onDelete,
  onOpenLastRun,
}: ScheduleRowProps): ReactElement {
  const isCompact = useIsCompactFormFactor();
  const isStacked = layout === "stacked";
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setIsHovered(true), []);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);

  const { schedule, state } = row;
  const productName = scheduleProductName(schedule);
  const canRun = schedule.target.type === "new-agent" && (state === "active" || state === "paused");

  const rowStyle = useCallback(
    ({ pressed }: PressableStateCallbackType) => [
      isStacked ? styles.rowStacked : styles.row,
      !isFirst && settingsStyles.rowBorder,
      // Every desktop layout highlights on hover; the phone has no pointer to hover with.
      isHovered && !isCompact && styles.rowHovered,
      pressed && styles.rowPressed,
    ],
    [isFirst, isHovered, isCompact, isStacked],
  );

  const kebab = (
    <ScheduleKebabMenu
      schedule={schedule}
      canRun={canRun}
      pending={pending}
      onEdit={onEdit}
      onViewRuns={onViewRuns}
      onPause={onPause}
      onResume={onResume}
      onRunNow={onRunNow}
      onDelete={onDelete}
    />
  );
  const lastRun = (
    <ScheduleLastRunCell
      lastRun={row.lastRun}
      onOpen={onOpenLastRun}
      testID={`schedule-last-run-${schedule.id}`}
    />
  );
  const nextRun = <ScheduleNextRunCell state={state} nextRunAt={schedule.nextRunAt} />;
  const host = showHost ? schedule.serverName : null;

  return (
    <View
      style={styles.rowContainer}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <Pressable
        style={rowStyle}
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${productName.toLowerCase()} ${row.title}`}
        testID={`schedule-row-${schedule.id}`}
      >
        {isStacked ? (
          <>
            <View style={styles.stackedTop}>
              <View style={styles.nameColumn}>
                <ScheduleNameBlock row={row} host={null} />
              </View>
              {kebab}
            </View>
            <View style={styles.stackedMeta} testID={`schedule-row-meta-${schedule.id}`}>
              <ScheduleWhenText when={when} />
              <Text style={styles.separator}>·</Text>
              {lastRun}
              <Text style={styles.separator}>·</Text>
              {nextRun}
              {host ? (
                <>
                  <Text style={styles.separator}>·</Text>
                  <Text style={styles.cellText}>{host}</Text>
                </>
              ) : null}
            </View>
            <ScheduleFailedReason lastRun={row.lastRun} />
          </>
        ) : (
          <>
            <View style={styles.leading}>
              <ProviderGlyph provider={row.provider} serverId={schedule.serverId} />
            </View>
            <View style={styles.nameColumn}>
              <ScheduleNameBlock row={row} host={layout === "columns-no-host" ? host : null} />
            </View>
            <View style={styles.whenColumn}>
              <ScheduleWhenText when={when} />
            </View>
            <View style={styles.lastRunColumn}>
              {lastRun}
              <ScheduleFailedReason lastRun={row.lastRun} />
            </View>
            <View style={styles.nextRunColumn}>{nextRun}</View>
            {host && layout === "columns" ? (
              <View style={styles.hostColumn}>
                <Text style={styles.cellText}>{host}</Text>
              </View>
            ) : null}
            <View style={styles.kebabColumn}>{kebab}</View>
          </>
        )}
      </Pressable>
    </View>
  );
}

/** The column layouts' titles, on the rows' rails. Host shows only with its column. */
export function ScheduleColumnHeader({ showHost }: { showHost: boolean }): ReactElement {
  return (
    <View style={styles.columnHeader} testID="schedules-column-header">
      <View style={styles.leading} />
      <Text style={[styles.columnTitle, styles.nameColumn]}>Name</Text>
      <Text style={[styles.columnTitle, styles.whenColumn]}>When</Text>
      <Text style={[styles.columnTitle, styles.lastRunColumn]}>Last run</Text>
      <Text style={[styles.columnTitle, styles.nextRunColumn]}>Next run</Text>
      {showHost ? <Text style={[styles.columnTitle, styles.hostColumn]}>Host</Text> : null}
      <View style={styles.kebabColumn} />
    </View>
  );
}

const editLeading = <ThemedPencil size={MENU_ICON_SIZE} uniProps={mutedColorMapping} />;
const runsLeading = <ThemedHistory size={MENU_ICON_SIZE} uniProps={mutedColorMapping} />;
const pauseLeading = <ThemedPause size={MENU_ICON_SIZE} uniProps={mutedColorMapping} />;
const resumeLeading = <ThemedPlay size={MENU_ICON_SIZE} uniProps={mutedColorMapping} />;
const runLeading = <ThemedRotateCw size={MENU_ICON_SIZE} uniProps={mutedColorMapping} />;
const deleteLeading = <ThemedTrash2 size={MENU_ICON_SIZE} uniProps={destructiveColorMapping} />;

type KebabMenuProps = Omit<ScheduleRowActions, "onOpenLastRun"> & {
  schedule: ScheduleSummary;
  pending?: ScheduleRowPending;
  canRun: boolean;
};

function ScheduleExecutionMenuItems({
  schedule,
  canRun,
  pending,
  onPause,
  onResume,
  onRunNow,
}: Pick<
  KebabMenuProps,
  "schedule" | "pending" | "canRun" | "onPause" | "onResume" | "onRunNow"
>): ReactElement | null {
  if (schedule.target.type === "agent") {
    return null;
  }

  let cadenceAction: ReactElement;
  if (schedule.status === "paused") {
    cadenceAction = (
      <DropdownMenuItem
        leading={resumeLeading}
        disabled={!canRun}
        status={pending?.resume ? "pending" : "idle"}
        pendingLabel="Resuming..."
        onSelect={onResume}
        testID={`schedule-menu-resume-${schedule.id}`}
      >
        Resume schedule
      </DropdownMenuItem>
    );
  } else {
    cadenceAction = (
      <DropdownMenuItem
        leading={pauseLeading}
        disabled={schedule.status === "completed" || !canRun}
        status={pending?.pause ? "pending" : "idle"}
        pendingLabel="Pausing..."
        onSelect={onPause}
        testID={`schedule-menu-pause-${schedule.id}`}
      >
        Pause schedule
      </DropdownMenuItem>
    );
  }

  return (
    <>
      {cadenceAction}
      <DropdownMenuItem
        leading={runLeading}
        disabled={!canRun}
        status={pending?.runNow ? "pending" : "idle"}
        pendingLabel="Starting..."
        onSelect={onRunNow}
        testID={`schedule-menu-run-${schedule.id}`}
      >
        Run now
      </DropdownMenuItem>
    </>
  );
}

function renderKebabTriggerIcon({ hovered }: { hovered?: boolean }): ReactElement {
  return (
    <ThemedKebab
      size={MENU_ICON_SIZE}
      uniProps={hovered ? foregroundColorMapping : mutedColorMapping}
    />
  );
}

function ScheduleKebabMenu({
  schedule,
  canRun,
  pending,
  onEdit,
  onViewRuns,
  onPause,
  onResume,
  onRunNow,
  onDelete,
}: KebabMenuProps): ReactElement {
  const productName = scheduleProductName(schedule);
  const productNameLower = productName.toLowerCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        hitSlop={8}
        style={kebabTriggerStyle}
        accessibilityRole={isNative ? "button" : undefined}
        accessibilityLabel={`${productName} actions`}
        testID={`schedule-kebab-${schedule.id}`}
      >
        {renderKebabTriggerIcon}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" width={220}>
        <DropdownMenuItem
          leading={editLeading}
          onSelect={onEdit}
          testID={`schedule-menu-edit-${schedule.id}`}
        >
          Edit {productNameLower}
        </DropdownMenuItem>
        <DropdownMenuItem
          leading={runsLeading}
          onSelect={onViewRuns}
          testID={`schedule-menu-runs-${schedule.id}`}
        >
          View runs
        </DropdownMenuItem>
        <ScheduleExecutionMenuItems
          schedule={schedule}
          canRun={canRun}
          pending={pending}
          onPause={onPause}
          onResume={onResume}
          onRunNow={onRunNow}
        />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          leading={deleteLeading}
          destructive
          status={pending?.delete ? "pending" : "idle"}
          pendingLabel="Deleting..."
          onSelect={onDelete}
          testID={`schedule-menu-delete-${schedule.id}`}
        >
          Delete {productNameLower}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function kebabTriggerStyle({
  hovered = false,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.kebabTrigger, hovered && styles.kebabTriggerHovered];
}

const styles = StyleSheet.create((theme) => ({
  // Static color holder for the dynamic provider icon (compliant idiom).
  providerIcon: {
    color: theme.colors.foregroundMuted,
  },
  rowContainer: {
    position: "relative",
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: ROW_GAP,
    paddingVertical: theme.spacing[3],
    paddingHorizontal: ROW_PADDING_X,
  },
  rowStacked: {
    gap: theme.spacing[1],
    paddingVertical: theme.spacing[3],
    paddingHorizontal: ROW_PADDING_X,
  },
  rowHovered: {
    backgroundColor: theme.colors.surface2,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface3,
  },
  // On the rows' rails: the card's border, then the row's padding.
  columnHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: ROW_GAP,
    paddingHorizontal: ROW_PADDING_X,
    borderWidth: CARD_BORDER_WIDTH,
    borderColor: "transparent",
  },
  columnTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  leading: {
    width: PROVIDER_ICON_SIZE,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  nameColumn: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing[1],
  },
  whenColumn: {
    width: COLUMN_WIDTH.when,
    paddingTop: 2,
  },
  lastRunColumn: {
    width: COLUMN_WIDTH.lastRun,
    paddingTop: 2,
    gap: theme.spacing[1],
  },
  nextRunColumn: {
    width: COLUMN_WIDTH.nextRun,
    paddingTop: 2,
  },
  hostColumn: {
    width: COLUMN_WIDTH.host,
    paddingTop: 2,
  },
  kebabColumn: {
    width: KEBAB_WIDTH,
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  description: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  folder: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.mono,
  },
  cellText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  stackedTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[3],
  },
  stackedMeta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: theme.spacing[1.5],
    rowGap: theme.spacing[1],
    marginTop: theme.spacing[1],
  },
  separator: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  kebabTrigger: {
    padding: theme.spacing[1],
    borderRadius: theme.borderRadius.base,
  },
  kebabTriggerHovered: {
    backgroundColor: theme.colors.surface2,
  },
}));
