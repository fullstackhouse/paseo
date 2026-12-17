import { useCallback, useMemo, useState, type ReactElement } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  resolveRowLayout,
  ScheduleColumnHeader,
  ScheduleRow,
  type ScheduleRowLayout,
  type ScheduleRowPending,
} from "@/components/schedules/schedule-row";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useScheduleMutations } from "@/hooks/use-schedule-mutations";
import type { AggregatedSchedule } from "@/hooks/use-schedules";
import {
  NO_PROJECT_LABEL,
  type ScheduleLastRunTarget,
  type ScheduleListGroup,
  type ScheduleListRow,
} from "@/schedules/schedule-list-model";
import { useCenterRegionLayout } from "@/shell-layout/provider";
import { settingsStyles } from "@/styles/settings";
import { SPACING } from "@/styles/theme";
import { confirmDialog } from "@/utils/confirm-dialog";
import { getDeviceTimeZone } from "@/utils/device-timezone";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { describeScheduleWhen, scheduleProductName } from "@/utils/schedule-format";

const LIST_PADDING_X_WIDE = SPACING[6];

interface SchedulesTableProps {
  groups: ScheduleListGroup[];
  /** Each row names its host, when the list spans more than one host. */
  showHost: boolean;
  /**
   * The form sheet is owned by the screen (it serves both create and edit and
   * shares the screen's "New schedule" button), so the table delegates edit
   * upward rather than mounting a second sheet here.
   */
  onEditSchedule: (schedule: AggregatedSchedule) => void;
  /** The runs sheet is owned by the screen too, so one sheet serves every row. */
  onViewRuns: (schedule: AggregatedSchedule, runId?: string) => void;
}

/**
 * The schedules list: a card of rows per project, under the project's name and count, across
 * every connected host. On desktop the list's width picks the row layout (`resolveRowLayout`);
 * column layouts put titles above the first group. The phone always stacks. Rows own their
 * host-scoped mutations (pause/resume/run/delete via the mutations hook + a destructive confirm)
 * and delegate editing upward.
 */
export function SchedulesTable({
  groups,
  showHost,
  onEditSchedule,
  onViewRuns,
}: SchedulesTableProps): ReactElement {
  const isCompact = useIsCompactFormFactor();
  const listWidth = useListWidth();
  const layout: ScheduleRowLayout = isCompact
    ? "stacked"
    : resolveRowLayout(listWidth.width, showHost);
  const deviceTimeZone = useMemo(getDeviceTimeZone, []);
  return (
    <View
      style={isCompact ? styles.listContentCompact : styles.listContentWide}
      onLayout={listWidth.onLayout}
      testID="schedules-table"
    >
      {layout === "stacked" ? null : (
        <ScheduleColumnHeader showHost={showHost && layout === "columns"} />
      )}
      {groups.map((group) => (
        <View key={group.key} style={styles.group} testID="schedules-group">
          <View style={styles.groupHeader}>
            <Text style={styles.groupName}>{group.name ?? NO_PROJECT_LABEL}</Text>
            <Text style={styles.groupCount}>{`· ${group.rows.length}`}</Text>
          </View>
          <View style={settingsStyles.card}>
            {group.rows.map((row, index) => (
              <SchedulesTableRow
                key={row.key}
                row={row}
                isFirst={index === 0}
                layout={layout}
                showHost={showHost}
                deviceTimeZone={deviceTimeZone}
                onEditSchedule={onEditSchedule}
                onViewRuns={onViewRuns}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * The desktop list's width inside its side padding. The center region's allocated width seeds it,
 * so the first frame already has the right layout; the list's own layout then corrects it.
 */
function useListWidth(): { width: number; onLayout: (event: LayoutChangeEvent) => void } {
  const center = useCenterRegionLayout();
  const [measured, setMeasured] = useState<number | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setMeasured(event.nativeEvent.layout.width - 2 * LIST_PADDING_X_WIDE);
  }, []);
  const seeded = center.width - center.insets.left - center.insets.right - 2 * LIST_PADDING_X_WIDE;
  return { width: measured ?? seeded, onLayout };
}

// ---------------------------------------------------------------------------
// Per-row wrapper owns local in-flight state and binds mutations to this
// schedule's host. Local state keeps pending precise to the acting row even
// when several rows are acted on at once (the mutations hook exposes only a
// single global pending flag per action).
// ---------------------------------------------------------------------------

const NO_PENDING: ScheduleRowPending = {};

function SchedulesTableRow({
  row,
  isFirst,
  layout,
  showHost,
  deviceTimeZone,
  onEditSchedule,
  onViewRuns,
}: {
  row: ScheduleListRow;
  isFirst: boolean;
  layout: ScheduleRowLayout;
  showHost: boolean;
  deviceTimeZone: string;
  onEditSchedule: (schedule: AggregatedSchedule) => void;
  onViewRuns: (schedule: AggregatedSchedule, runId?: string) => void;
}): ReactElement {
  const { schedule } = row;
  const { id, serverId } = schedule;
  const mutations = useScheduleMutations({ serverId });
  const [pending, setPending] = useState<ScheduleRowPending>(NO_PENDING);

  const runAction = useCallback(
    async (key: keyof ScheduleRowPending, action: () => Promise<void>): Promise<void> => {
      setPending((current) => ({ ...current, [key]: true }));
      try {
        await action();
      } catch {
        // Mutations roll back their own optimistic cache writes on error and
        // re-fetch on settle; surfacing per-row toasts here is out of scope.
      } finally {
        setPending((current) => {
          const next = { ...current };
          delete next[key];
          return next;
        });
      }
    },
    [],
  );

  const handleEdit = useCallback(() => {
    onEditSchedule(schedule);
  }, [onEditSchedule, schedule]);

  const handleViewRuns = useCallback(() => {
    onViewRuns(schedule);
  }, [onViewRuns, schedule]);

  // Needs you goes to the waiting run's agent, kept for you; Failed, or a run without an agent,
  // opens in Runs.
  const handleOpenLastRun = useCallback(
    (target: ScheduleLastRunTarget) => {
      if (target.kind === "run") {
        onViewRuns(schedule, target.runId);
        return;
      }
      navigateToAgent({
        serverId,
        agentId: target.agentId,
        workspaceId: target.workspaceId,
        pin: true,
      });
    },
    [onViewRuns, schedule, serverId],
  );

  const when = useMemo(
    () => describeScheduleWhen(schedule, deviceTimeZone),
    [schedule, deviceTimeZone],
  );

  const handlePause = useCallback(() => {
    void runAction("pause", () => mutations.pauseSchedule(id));
  }, [runAction, mutations, id]);

  const handleResume = useCallback(() => {
    void runAction("resume", () => mutations.resumeSchedule(id));
  }, [runAction, mutations, id]);

  const handleRunNow = useCallback(() => {
    void runAction("runNow", () => mutations.runScheduleNow(id));
  }, [runAction, mutations, id]);

  const handleDelete = useCallback(() => {
    void (async () => {
      const productName = scheduleProductName(schedule);
      const confirmed = await confirmDialog({
        title: `Delete ${productName.toLowerCase()}`,
        message: `Delete "${row.title}"? This cannot be undone.`,
        confirmLabel: "Delete",
        destructive: true,
      });
      if (!confirmed) {
        return;
      }
      await runAction("delete", () => mutations.deleteSchedule(id));
    })();
  }, [runAction, mutations, id, schedule, row.title]);

  return (
    <ScheduleRow
      row={row}
      when={when}
      layout={layout}
      showHost={showHost}
      isFirst={isFirst}
      pending={pending}
      onEdit={handleEdit}
      onViewRuns={handleViewRuns}
      onPause={handlePause}
      onResume={handleResume}
      onRunNow={handleRunNow}
      onDelete={handleDelete}
      onOpenLastRun={handleOpenLastRun}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  // Full-width list padding matching the History screen.
  listContentCompact: {
    paddingHorizontal: theme.spacing[3],
    gap: theme.spacing[4],
  },
  listContentWide: {
    paddingHorizontal: LIST_PADDING_X_WIDE,
    gap: theme.spacing[4],
  },
  group: {
    gap: theme.spacing[2],
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: theme.spacing[1],
    marginLeft: theme.spacing[1],
  },
  groupName: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  groupCount: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
