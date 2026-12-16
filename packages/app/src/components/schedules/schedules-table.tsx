import { useCallback, useMemo, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  ScheduleColumnHeader,
  ScheduleRow,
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
import { settingsStyles } from "@/styles/settings";
import { confirmDialog } from "@/utils/confirm-dialog";
import { getDeviceTimeZone } from "@/utils/device-timezone";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { describeScheduleWhen, scheduleProductName } from "@/utils/schedule-format";

interface SchedulesTableProps {
  groups: ScheduleListGroup[];
  /** The Host column, when the list spans more than one host. */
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
 * every connected host. The wide layout puts column titles above the first group. Rows own their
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
  const deviceTimeZone = useMemo(getDeviceTimeZone, []);
  return (
    <View
      style={isCompact ? styles.listContentCompact : styles.listContentWide}
      testID="schedules-table"
    >
      {isCompact ? null : <ScheduleColumnHeader showHost={showHost} />}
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
  showHost,
  deviceTimeZone,
  onEditSchedule,
  onViewRuns,
}: {
  row: ScheduleListRow;
  isFirst: boolean;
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
    paddingHorizontal: theme.spacing[6],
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
