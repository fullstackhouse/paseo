import { useTranslation } from "react-i18next";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";
import { ScrollView, Text, View } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import Plus from "lucide-react-native/icons/plus";
import Search from "lucide-react-native/icons/search";
import { StyleSheet } from "react-native-unistyles";
import { MenuHeader } from "@/components/headers/menu-header";
import { ExternalLink } from "@/components/ui/external-link";
import { HostFilter } from "@/components/hosts/host-filter";
import { ALL_HOSTS_OPTION_ID } from "@/components/hosts/host-picker";
import { ScheduleFormSheet } from "@/components/schedules/schedule-form-sheet";
import {
  ScheduleRunsSheet,
  type ScheduleRunsTarget,
} from "@/components/schedules/schedule-runs-sheet";
import { SchedulesTable } from "@/components/schedules/schedules-table";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAggregatedAgents } from "@/hooks/use-aggregated-agents";
import { useProjects } from "@/hooks/use-projects";
import {
  useSchedules,
  type AggregateLoadState,
  type AggregatedSchedule,
  type ScheduleHostWarning,
} from "@/hooks/use-schedules";
import { getHostRuntimeStore, useHosts } from "@/runtime/host-runtime";
import {
  resolveSchedule,
  type ScheduleBucket,
  type ScheduleTargetAgent,
} from "@/schedules/schedule-derivation";
import {
  groupScheduleRows,
  toScheduleListRow,
  type ScheduleListGroup,
} from "@/schedules/schedule-list-model";
import { resolveSchedulesScreenBodyState } from "./schedules-screen-state";
import { resolveScheduleTitle } from "@/utils/schedule-format";
import {
  buildProjectNameByCwd,
  buildScheduleProjectTargets,
} from "@/schedules/schedule-project-targets";
import type { ScheduleSummary } from "@getpaseo/protocol/schedule/types";

type FormState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; serverId: string; schedule: ScheduleSummary };

const EMPTY_SCHEDULES: AggregatedSchedule[] = [];

export function SchedulesScreen(): ReactElement {
  const isFocused = useIsFocused();

  if (!isFocused) {
    return <View style={styles.container} />;
  }

  return <SchedulesScreenContent />;
}

function SchedulesScreenContent(): ReactElement {
  const { t } = useTranslation();
  const { loadState, hostWarnings, isError, refetch } = useSchedules();
  const schedules = loadState.status === "loaded" ? loadState.data : EMPTY_SCHEDULES;
  const { agents } = useAggregatedAgents({ includeArchived: true });
  const { projects } = useProjects();
  const hosts = useHosts();
  const runtime = getHostRuntimeStore();
  const runtimeVersion = useSyncExternalStore(
    (onStoreChange) => runtime.subscribeAll(onStoreChange),
    () => runtime.getVersion(),
    () => runtime.getVersion(),
  );

  // Per-host agent-directory readiness from the runtime, not the aggregate agent
  // flag: the aggregate `isInitialLoad` flips false as soon as *any* host has
  // agents, so a still-loading host would falsely mark its agent-target
  // schedules "gone". `hasEverLoadedAgentDirectory` is true only once that
  // host's directory has loaded at least once.
  const agentDirReadyHosts = useMemo(() => {
    void runtimeVersion;
    const ready = new Set<string>();
    for (const host of hosts) {
      if (runtime.getSnapshot(host.serverId)?.hasEverLoadedAgentDirectory) {
        ready.add(host.serverId);
      }
    }
    return ready;
  }, [hosts, runtime, runtimeVersion]);

  const [form, setForm] = useState<FormState>({ mode: "closed" });
  const [selectedHost, setSelectedHost] = useState(ALL_HOSTS_OPTION_ID);
  const [statusFilter, setStatusFilter] = useState<ScheduleBucket>("runnable");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (
      selectedHost !== ALL_HOSTS_OPTION_ID &&
      !hosts.some((host) => host.serverId === selectedHost)
    ) {
      setSelectedHost(ALL_HOSTS_OPTION_ID);
    }
  }, [hosts, selectedHost]);

  const openCreate = useCallback(() => setForm({ mode: "create" }), []);
  const openEdit = useCallback((schedule: AggregatedSchedule) => {
    setForm({ mode: "edit", serverId: schedule.serverId, schedule });
  }, []);
  const closeForm = useCallback(() => setForm({ mode: "closed" }), []);
  const [runsTarget, setRunsTarget] = useState<ScheduleRunsTarget | null>(null);
  const openRuns = useCallback((schedule: AggregatedSchedule, runId?: string) => {
    setRunsTarget({
      serverId: schedule.serverId,
      scheduleId: schedule.id,
      title: resolveScheduleTitle(schedule),
      runId,
    });
  }, []);
  const closeRuns = useCallback(() => setRunsTarget(null), []);

  const agentsByKey = useMemo(() => {
    const map = new Map<string, ScheduleTargetAgent>();
    for (const agent of agents) {
      map.set(`${agent.serverId}:${agent.id}`, {
        provider: agent.provider,
        cwd: agent.cwd ?? null,
        projectName: agent.projectPlacement?.projectName ?? null,
      });
    }
    return map;
  }, [agents]);

  const projectNameByCwd = useMemo(
    () => buildProjectNameByCwd(buildScheduleProjectTargets(projects)),
    [projects],
  );

  // Resolve every schedule's derived state, project and last run once, then
  // narrow by the host and status filters and group what the search matches.
  const listRows = useMemo(() => {
    const now = Date.now();
    return schedules.map((schedule) => {
      const resolved = resolveSchedule({
        schedule,
        serverId: schedule.serverId,
        now,
        agentsByKey,
        projectNameByCwd,
        agentDataLoaded: agentDirReadyHosts.has(schedule.serverId),
        t,
      });
      return { bucket: resolved.bucket, row: toScheduleListRow(schedule, resolved) };
    });
  }, [schedules, agentsByKey, projectNameByCwd, agentDirReadyHosts, t]);

  const groups = useMemo<ScheduleListGroup[]>(() => {
    const rows = listRows
      .filter(
        ({ row, bucket }) =>
          (selectedHost === ALL_HOSTS_OPTION_ID || row.schedule.serverId === selectedHost) &&
          bucket === statusFilter,
      )
      .map(({ row }) => row);
    return groupScheduleRows(rows, query);
  }, [listRows, selectedHost, statusFilter, query]);

  const showLoadError = isError && loadState.status !== "loaded";
  const showHostFilter = hosts.length > 1;

  return (
    <View style={styles.container}>
      <MenuHeader title={t("schedules.title")} />
      <SchedulesScreenBody
        groups={groups}
        query={query}
        onQueryChange={setQuery}
        showHostColumn={showHostFilter && selectedHost === ALL_HOSTS_OPTION_ID}
        loadState={loadState}
        hostWarnings={hostWarnings}
        showLoadError={showLoadError}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        showHostFilter={showHostFilter}
        hosts={hosts}
        selectedHost={selectedHost}
        onSelectHost={setSelectedHost}
        onRetry={refetch}
        onCreate={openCreate}
        onEdit={openEdit}
        onViewRuns={openRuns}
      />
      <ScheduleFormSheet
        serverId={form.mode === "edit" ? form.serverId : undefined}
        visible={form.mode === "create" || form.mode === "edit"}
        onClose={closeForm}
        mode={form.mode === "edit" ? "edit" : "create"}
        schedule={form.mode === "edit" ? form.schedule : undefined}
      />
      <ScheduleRunsSheet target={runsTarget} onClose={closeRuns} />
    </View>
  );
}

function SchedulesScreenBody({
  groups,
  query,
  onQueryChange,
  showHostColumn,
  loadState,
  hostWarnings,
  showLoadError,
  statusFilter,
  onStatusFilterChange,
  showHostFilter,
  hosts,
  selectedHost,
  onSelectHost,
  onRetry,
  onCreate,
  onEdit,
  onViewRuns,
}: {
  groups: ScheduleListGroup[];
  query: string;
  onQueryChange: (value: string) => void;
  showHostColumn: boolean;
  loadState: AggregateLoadState<AggregatedSchedule>;
  hostWarnings: ScheduleHostWarning[];
  showLoadError: boolean;
  statusFilter: ScheduleBucket;
  onStatusFilterChange: (value: ScheduleBucket) => void;
  showHostFilter: boolean;
  hosts: ReturnType<typeof useHosts>;
  selectedHost: string;
  onSelectHost: (serverId: string) => void;
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (schedule: AggregatedSchedule) => void;
  onViewRuns: (schedule: AggregatedSchedule, runId?: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const statusOptions = useMemo<{ value: ScheduleBucket; label: string; testID: string }[]>(
    () => [
      { value: "runnable", label: t("schedules.active"), testID: "schedules-filter-active" },
      { value: "ended", label: t("schedules.ended"), testID: "schedules-filter-ended" },
    ],
    [t],
  );
  const bodyState = resolveSchedulesScreenBodyState({ loadState, showLoadError });

  if (bodyState.kind === "loading") {
    return (
      <View style={styles.centered}>
        <LoadingSpinner size="large" color={styles.spinner.color} />
      </View>
    );
  }

  if (bodyState.kind === "load-error") {
    return (
      <View style={styles.centered}>
        <Text style={styles.message}>{t("schedules.loadFailed")}</Text>
        <Button variant="ghost" onPress={onRetry} testID="schedules-retry">
          {t("schedules.retry")}
        </Button>
      </View>
    );
  }

  if (bodyState.kind === "empty") {
    return (
      <View style={styles.centered}>
        {hostWarnings.length > 0 ? <ScheduleHostWarningsBanner warnings={hostWarnings} /> : null}
        <SchedulesEmptyState onCreate={onCreate} testID="schedules-empty" />
      </View>
    );
  }

  let schedulesContent: ReactElement;
  if (groups.length > 0) {
    schedulesContent = (
      <SchedulesTable
        groups={groups}
        showHost={showHostColumn}
        onEditSchedule={onEdit}
        onViewRuns={onViewRuns}
      />
    );
  } else if (query.trim()) {
    schedulesContent = <SchedulesNoMatchState query={query.trim()} onQueryChange={onQueryChange} />;
  } else if (statusFilter === "ended") {
    schedulesContent = <SchedulesEndedEmptyState />;
  } else {
    schedulesContent = (
      <View
        style={[
          styles.filterEmpty,
          isCompact ? styles.horizontalGutterCompact : styles.horizontalGutterWide,
        ]}
      >
        <SchedulesEmptyState onCreate={onCreate} testID="schedules-empty" />
      </View>
    );
  }

  const hostFilter = showHostFilter ? (
    <HostFilter
      hosts={hosts}
      selectedHost={selectedHost}
      onSelectHost={onSelectHost}
      triggerTestID="schedules-host-filter-trigger"
    />
  ) : null;
  const search = (
    <SearchField
      value={query}
      onChangeText={onQueryChange}
      placeholder="Search schedules"
      clearAccessibilityLabel="Clear search"
      clearOnEscape
      fullWidth={isCompact}
      testID="schedules-search"
      clearTestID="schedules-search-clear"
    />
  );
  const statusControl = (
    <SegmentedControl
      value={statusFilter}
      onValueChange={onStatusFilterChange}
      options={statusOptions}
      testID="schedules-status-filter"
    />
  );
  const newButton = (
    <Button variant="outline" leftIcon={Plus} onPress={onCreate} testID="schedules-new">
      {t("schedules.new")}
    </Button>
  );

  return (
    <View style={styles.body}>
      {isCompact ? (
        <View style={[styles.filterStack, styles.horizontalGutterCompact]}>
          <View style={styles.filterRowControls}>
            {hostFilter}
            {statusControl}
          </View>
          <View style={styles.filterRow}>
            <View style={styles.searchCompact}>{search}</View>
            {newButton}
          </View>
        </View>
      ) : (
        <View style={[styles.filterRow, styles.filterRowWide, styles.horizontalGutterWide]}>
          <View style={styles.filterRowControls}>
            {hostFilter}
            {search}
            {statusControl}
          </View>
          {newButton}
        </View>
      )}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        testID="schedules-list"
      >
        {hostWarnings.length > 0 ? <ScheduleHostWarningsBanner warnings={hostWarnings} /> : null}
        {schedulesContent}
      </ScrollView>
    </View>
  );
}

function SchedulesNoMatchState({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
}): ReactElement {
  const isCompact = useIsCompactFormFactor();
  const clear = useCallback(() => onQueryChange(""), [onQueryChange]);
  return (
    <View
      style={[
        styles.filterEmpty,
        isCompact ? styles.horizontalGutterCompact : styles.horizontalGutterWide,
      ]}
      testID="schedules-no-match"
    >
      <View style={styles.endedEmptyState}>
        <Search size={styles.emptyIcon.width} color={styles.emptyIcon.color} />
        <Text style={styles.emptyTitle}>{`No schedules match “${query}”.`}</Text>
        <Button variant="outline" onPress={clear} testID="schedules-clear-search">
          Clear search
        </Button>
      </View>
    </View>
  );
}

function SchedulesEmptyState({
  onCreate,
  testID,
}: {
  onCreate: () => void;
  testID?: string;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <View style={styles.emptyState} testID={testID}>
      <CalendarClock size={styles.emptyIcon.width} color={styles.emptyIcon.color} />
      <View style={styles.emptyTextStack}>
        <Text style={styles.emptyTitle}>{t("schedules.empty")}</Text>
        <Text style={styles.emptyDescription}>{t("schedules.emptyHint")}</Text>
        <ExternalLink href="https://paseo.sh/docs/schedules" label={t("schedules.docs")} />
      </View>
      <Button variant="outline" leftIcon={Plus} onPress={onCreate} testID="schedules-empty-new">
        {t("schedules.new")}
      </Button>
    </View>
  );
}

function SchedulesEndedEmptyState(): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  return (
    <View
      style={[
        styles.filterEmpty,
        isCompact ? styles.horizontalGutterCompact : styles.horizontalGutterWide,
      ]}
    >
      <View style={styles.endedEmptyState}>
        <CalendarClock size={styles.emptyIcon.width} color={styles.emptyIcon.color} />
        <Text style={styles.emptyTitle}>{t("schedules.noEnded")}</Text>
      </View>
    </View>
  );
}

function ScheduleHostWarningsBanner({
  warnings,
}: {
  warnings: ScheduleHostWarning[];
}): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  return (
    <View style={isCompact ? styles.horizontalGutterCompact : styles.horizontalGutterWide}>
      <View style={styles.errorsBanner} testID="schedules-host-errors">
        {warnings.map((warning) => (
          <Text key={warning.serverId} style={styles.errorsBannerText}>
            {`${warning.serverName}: ${warning.reason === "connecting" ? t("schedules.connecting") : t("schedules.hostLoadFailed")}`}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface0,
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: theme.spacing[6],
    padding: theme.spacing[6],
  },
  horizontalGutterCompact: {
    paddingHorizontal: theme.spacing[3],
  },
  horizontalGutterWide: {
    paddingHorizontal: theme.spacing[6],
  },
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing[3],
  },
  filterRowWide: {
    paddingTop: theme.spacing[4],
  },
  filterStack: {
    gap: theme.spacing[3],
    paddingTop: theme.spacing[4],
  },
  searchCompact: {
    flex: 1,
    minWidth: 0,
  },
  filterRowControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    flexShrink: 1,
    flexWrap: "wrap",
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    flexGrow: 1,
    gap: theme.spacing[3],
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[6],
  },
  errorsBanner: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[3],
    gap: theme.spacing[1],
  },
  errorsBannerText: {
    color: theme.colors.palette.red[300],
    fontSize: theme.fontSize.sm,
  },
  filterEmpty: {
    flexGrow: 1,
    paddingVertical: theme.spacing[6],
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: {
    alignItems: "center",
    gap: theme.spacing[4],
    maxWidth: 420,
    width: "100%",
  },
  endedEmptyState: {
    alignItems: "center",
    gap: theme.spacing[3],
  },
  emptyTextStack: {
    alignItems: "center",
    gap: theme.spacing[2],
  },
  emptyTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
    textAlign: "center",
  },
  emptyDescription: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
  message: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
  // Static color holder read by the spinner; keeps the muted token without
  // useUnistyles (banned in new code).
  spinner: {
    color: theme.colors.foregroundMuted,
  },
  emptyIcon: {
    color: theme.colors.foregroundMuted,
    width: theme.iconSize.lg,
  },
}));
