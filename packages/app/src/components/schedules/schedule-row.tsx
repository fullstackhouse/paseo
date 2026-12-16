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
  /** One line of columns; otherwise stacked. See `hasRoomForColumns`. */
  wide: boolean;
  /** The Host column, shown when the list spans more than one host. */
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

const ROW_GAP = SPACING[3];
const ROW_PADDING = SPACING[4];
const KEBAB_WIDTH = MENU_ICON_SIZE + SPACING[1] * 2;
/** The card's border, on each side of the row. */
const CARD_BORDER = 1;
/** The narrowest Name column that keeps names readable; narrower, the rows stack. */
const MIN_NAME_WIDTH = 280;

/**
 * Whether the wide row fits a list `contentWidth` wide with Name at least `MIN_NAME_WIDTH`.
 * Decided by the list's measured width, not the window's: a pinned sidebar takes 320px of it.
 */
export function hasRoomForColumns(contentWidth: number, showHost: boolean): boolean {
  const fixed = [
    PROVIDER_ICON_SIZE,
    COLUMN_WIDTH.when,
    COLUMN_WIDTH.lastRun,
    COLUMN_WIDTH.nextRun,
    KEBAB_WIDTH,
    ...(showHost ? [COLUMN_WIDTH.host] : []),
  ];
  // A gap between each pair of neighbours: Name and the fixed columns, less one.
  const rowChrome = fixed.length * ROW_GAP + 2 * ROW_PADDING + 2 * CARD_BORDER;
  const fixedWidth = fixed.reduce((total, width) => total + width, 0) + rowChrome;
  return contentWidth >= fixedWidth + MIN_NAME_WIDTH;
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

/** Name, then the description and, outside its project's folder, the folder. Nothing is cut. */
function ScheduleNameBlock({ row }: { row: ScheduleListRow }): ReactElement {
  return (
    <>
      <Text style={styles.title}>{row.title}</Text>
      {row.description ? <Text style={styles.description}>{row.description}</Text> : null}
      {row.folder ? <Text style={styles.folder}>{row.folder}</Text> : null}
    </>
  );
}

/**
 * One schedule. Wide: one line of columns (Name, When, Last run, Next run, Host, menu) aligned
 * to the name's first line. Stacked: name, description, then When · Last run · Next run. Tapping
 * the row opens the editor; Last run's Needs you and Failed open what they name.
 *
 * Hover lives on the outer plain View (docs/hover.md): the inner Pressable owns
 * press, the nested Last run and kebab Pressables never fight it, and the row background
 * highlights without reflow.
 */
export function ScheduleRow({
  row,
  when,
  wide,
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
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setIsHovered(true), []);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);

  const { schedule, state } = row;
  const productName = scheduleProductName(schedule);
  const canRun = schedule.target.type === "new-agent" && (state === "active" || state === "paused");

  const rowStyle = useCallback(
    ({ pressed }: PressableStateCallbackType) => [
      wide ? styles.row : styles.rowCompact,
      !isFirst && settingsStyles.rowBorder,
      isHovered && wide && styles.rowHovered,
      pressed && styles.rowPressed,
    ],
    [isFirst, isHovered, wide],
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
        {!wide ? (
          <>
            <View style={styles.compactTop}>
              <View style={styles.nameColumn}>
                <ScheduleNameBlock row={row} />
              </View>
              {kebab}
            </View>
            <View style={styles.compactMeta}>
              <ScheduleWhenText when={when} />
              <Text style={styles.separator}>·</Text>
              {lastRun}
              <Text style={styles.separator}>·</Text>
              {nextRun}
            </View>
            <ScheduleFailedReason lastRun={row.lastRun} />
          </>
        ) : (
          <>
            <View style={styles.leading}>
              <ProviderGlyph provider={row.provider} serverId={schedule.serverId} />
            </View>
            <View style={styles.nameColumn}>
              <ScheduleNameBlock row={row} />
            </View>
            <View style={styles.whenColumn}>
              <ScheduleWhenText when={when} />
            </View>
            <View style={styles.lastRunColumn}>
              {lastRun}
              <ScheduleFailedReason lastRun={row.lastRun} />
            </View>
            <View style={styles.nextRunColumn}>{nextRun}</View>
            {showHost ? (
              <View style={styles.hostColumn}>
                <Text style={styles.cellText}>{schedule.serverName}</Text>
              </View>
            ) : null}
            <View style={styles.kebabColumn}>{kebab}</View>
          </>
        )}
      </Pressable>
    </View>
  );
}

/** The wide layout's column titles, on the rows' rails. */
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
    paddingHorizontal: ROW_PADDING,
  },
  rowCompact: {
    gap: theme.spacing[1],
    paddingVertical: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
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
    paddingHorizontal: ROW_PADDING,
    borderWidth: CARD_BORDER,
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
  compactTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[3],
  },
  compactMeta: {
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
