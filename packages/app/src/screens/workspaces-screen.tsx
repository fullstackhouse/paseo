import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { router } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import Plus from "lucide-react-native/icons/plus";
import { useTranslation } from "react-i18next";
import { Text, View, type LayoutChangeEvent } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { CompactHeader } from "@/components/headers/compact-header";
import { MenuHeader } from "@/components/headers/menu-header";
import { HostFilter } from "@/components/hosts/host-filter";
import { ALL_HOSTS_OPTION_ID } from "@/components/hosts/host-picker";
import { Button } from "@/components/ui/button";
import { systemBackPress } from "@/components/ui/isolated-bottom-sheet-modal/back-press";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { ScrollView } from "@/components/ui/scroll-view";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useIsCompactFormFactor } from "@/constants/layout";
import { ALL_PROJECT_CATEGORIES } from "@/projects/categories/model";
import { useHosts } from "@/runtime/host-runtime";
import { useWorkspacesViewStore } from "@/stores/workspaces-view-store";
import type { Theme } from "@/styles/theme";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { CategoryFilter, useScreenCategory } from "@/workspaces-screen/category-filter";
import { BOARD_MIN_WIDTH, WorkspacesBoard } from "@/workspaces-screen/board-view";
import { WorkspaceDetailsView } from "@/workspaces-screen/details-view";
import { WorkspacesList } from "@/workspaces-screen/list-view";
import {
  filterWorkspaceRows,
  type GroupBy,
  type WorkspaceHostNotice,
  type WorkspaceRow,
  type WorkspacesLayout,
} from "@/workspaces-screen/model";
import { useWorkspaceRows } from "@/workspaces-screen/use-workspace-rows";

/** Below this the details cover the list, and a row's plan goes under its name. */
const SIDE_BY_SIDE_WIDTH = 860;

const FILL = { flexGrow: 1 };

const ThemedSpinner = withUnistyles(LoadingSpinner);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

export function WorkspacesScreen(): ReactElement {
  const isFocused = useIsFocused();
  const [openKey, setOpenKey] = useState<string | null>(null);
  // The route stays mounted behind others; unfocused it must not follow every workspace.
  if (!isFocused) return <View style={styles.container} />;
  return <WorkspacesScreenContent openKey={openKey} onOpenKeyChange={setOpenKey} />;
}

function WorkspacesScreenContent({
  openKey,
  onOpenKeyChange,
}: {
  openKey: string | null;
  onOpenKeyChange: (key: string | null) => void;
}): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const { rows, notices, loading } = useWorkspaceRows();
  const [width, setWidth] = useState(0);
  const measure = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );
  const showHost = useHosts().length > 1;
  // A workspace archived while its details are open closes them.
  const openRow = rows.find((row) => row.key === openKey) ?? null;
  const close = useCallback(() => onOpenKeyChange(null), [onOpenKeyChange]);
  const roomy = !isCompact && width >= SIDE_BY_SIDE_WIDTH;
  const covering = openRow !== null && !roomy;
  useHardwareBack(covering ? close : null);
  const hasBoard = !isCompact && width >= BOARD_MIN_WIDTH;
  const showsBoard = useWorkspacesViewStore((state) => state.layout) === "board" && hasBoard;

  const details = openRow ? (
    <WorkspaceDetailsView
      // Another row starts at its top.
      key={openRow.key}
      row={openRow}
      showHost={showHost}
      onClose={covering && isCompact ? null : close}
    />
  ) : null;
  return (
    <View style={styles.container} testID="workspaces-screen">
      {covering && isCompact ? (
        <CompactHeader navigation="back" onBack={close} title={t("workspacesScreen.title")} />
      ) : (
        <MenuHeader title={t("workspacesScreen.title")} />
      )}
      <View style={styles.body} onLayout={measure}>
        {/* Kept mounted under the details, so closing them returns to the same place in the list. */}
        <View style={covering ? styles.hidden : styles.list}>
          <WorkspacesBody
            rows={rows}
            notices={notices}
            loading={loading}
            hasBoard={hasBoard}
            showsBoard={showsBoard}
            stacked={!roomy || openRow !== null}
            showHost={showHost}
            openKey={openRow?.key ?? null}
            onOpen={onOpenKeyChange}
          />
        </View>
        {details ? (
          <View
            style={
              covering ? styles.list : [styles.panel, showsBoard ? styles.panelOverBoard : null]
            }
          >
            {details}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function useHardwareBack(onBack: (() => void) | null): void {
  useEffect(() => {
    if (!onBack) return;
    return systemBackPress.subscribe(() => {
      onBack();
      return true;
    });
  }, [onBack]);
}

function WorkspacesBody({
  rows,
  notices,
  loading,
  hasBoard,
  showsBoard,
  stacked,
  showHost,
  openKey,
  onOpen,
}: {
  rows: readonly WorkspaceRow[];
  notices: readonly WorkspaceHostNotice[];
  loading: boolean;
  /** There is room for the board, so it can be picked. */
  hasBoard: boolean;
  showsBoard: boolean;
  stacked: boolean;
  showHost: boolean;
  openKey: string | null;
  onOpen: (key: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const hosts = useHosts();
  const selectedHost = useWorkspacesViewStore((state) => state.host);
  const setSelectedHost = useWorkspacesViewStore((state) => state.setHost);
  const query = useWorkspacesViewStore((state) => state.query);
  const setQuery = useWorkspacesViewStore((state) => state.setQuery);
  const clearQuery = useCallback(() => setQuery(""), [setQuery]);
  const groupBy = useWorkspacesViewStore((state) => state.groupBy);
  // A removed host's filter shows every host again.
  const host = hosts.some(({ serverId }) => serverId === selectedHost)
    ? selectedHost
    : ALL_HOSTS_OPTION_ID;
  const serverId = host === ALL_HOSTS_OPTION_ID ? null : host;
  const category = useScreenCategory();
  const { matches: matchesCategory, select: selectCategory } = category;
  const showAllProjects = useCallback(
    () => selectCategory(ALL_PROJECT_CATEGORIES),
    [selectCategory],
  );
  const shown = useMemo(
    () => filterWorkspaceRows(rows, { serverId, query, matchesCategory }),
    [matchesCategory, query, rows, serverId],
  );
  const hiddenByCategory = useMemo(
    () =>
      shown.length === 0 &&
      matchesCategory !== null &&
      filterWorkspaceRows(rows, { serverId, query, matchesCategory: null }).length > 0,
    [matchesCategory, query, rows, serverId, shown],
  );

  const shownNotices = notices.filter(
    (notice) => serverId === null || notice.serverId === serverId,
  );

  let content: ReactNode;
  if (loading) {
    content = (
      <View style={styles.centered} testID="workspaces-loading">
        <ThemedSpinner size="large" uniProps={mutedColorMapping} />
      </View>
    );
  } else if (shown.length > 0) {
    const namesHost = showHost && serverId === null;
    content = showsBoard ? (
      <WorkspacesBoard rows={shown} showHost={namesHost} selectedKey={openKey} onOpen={onOpen} />
    ) : (
      <WorkspacesList
        rows={shown}
        groupBy={groupBy}
        stacked={stacked}
        showHost={namesHost}
        selectedKey={openKey}
        nothingNeedsYou={!rows.some((row) => row.group === "needs_you")}
        onOpen={onOpen}
      />
    );
  } else if (query.trim() || hiddenByCategory) {
    content = (
      <View style={styles.centered} testID="workspaces-no-match">
        <Text style={styles.message}>
          {query.trim()
            ? t("workspacesScreen.noMatch", { query: query.trim() })
            : t("sidebar.filterEmpty.title")}
        </Text>
        {hiddenByCategory ? (
          <Button variant="outline" onPress={showAllProjects} testID="workspaces-show-all-projects">
            {t("sidebar.categories.all")}
          </Button>
        ) : null}
        {query.trim() ? (
          <Button variant="outline" onPress={clearQuery}>
            {t("workspacesScreen.clearSearch")}
          </Button>
        ) : null}
      </View>
    );
  } else if (shownNotices.length > 0) {
    // The notice says why nothing is here.
    content = null;
  } else {
    content = <EmptyState />;
  }

  return (
    <>
      {rows.length > 0 ? (
        <View style={[styles.filters, isCompact ? styles.gutterCompact : styles.gutterWide]}>
          {hosts.length > 1 ? (
            <HostFilter
              hosts={hosts}
              selectedHost={host}
              onSelectHost={setSelectedHost}
              triggerTestID="workspaces-host-filter"
            />
          ) : null}
          <CategoryFilter selection={category.selection} onSelect={selectCategory} />
          {hasBoard ? <LayoutControl /> : null}
          {/* The board is by status already. */}
          {showsBoard ? null : <GroupByControl />}
          <View style={isCompact ? styles.searchCompact : null}>
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder={t("workspacesScreen.search")}
              clearAccessibilityLabel={t("workspacesScreen.clearSearch")}
              clearOnEscape
              fullWidth={isCompact}
              testID="workspaces-search"
            />
          </View>
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={FILL}
        keyboardShouldPersistTaps="handled"
        testID="workspaces-list"
      >
        <View style={[styles.scrollBody, isCompact ? styles.gutterCompact : styles.gutterWide]}>
          <HostNotices notices={shownNotices} />
          {content}
        </View>
      </ScrollView>
    </>
  );
}

function LayoutControl(): ReactElement {
  const { t } = useTranslation();
  const layout = useWorkspacesViewStore((state) => state.layout);
  const setLayout = useWorkspacesViewStore((state) => state.setLayout);
  const options = useMemo(
    (): { value: WorkspacesLayout; label: string; testID: string }[] => [
      {
        value: "list",
        label: t("workspacesScreen.layout.list"),
        testID: "workspaces-layout-list",
      },
      {
        value: "board",
        label: t("workspacesScreen.layout.board"),
        testID: "workspaces-layout-board",
      },
    ],
    [t],
  );
  return (
    <View style={styles.groupBy}>
      <Text style={styles.message}>{t("workspacesScreen.view")}</Text>
      <SegmentedControl
        value={layout}
        onValueChange={setLayout}
        options={options}
        testID="workspaces-layout"
      />
    </View>
  );
}

function GroupByControl(): ReactElement {
  const { t } = useTranslation();
  const groupBy = useWorkspacesViewStore((state) => state.groupBy);
  const setGroupBy = useWorkspacesViewStore((state) => state.setGroupBy);
  const options = useMemo(
    (): { value: GroupBy; label: string; testID: string }[] => [
      {
        value: "status",
        label: t("sidebar.display.grouping.status"),
        testID: "workspaces-group-status",
      },
      {
        value: "project",
        label: t("sidebar.display.grouping.project"),
        testID: "workspaces-group-project",
      },
    ],
    [t],
  );
  return (
    <View style={styles.groupBy}>
      <Text style={styles.message}>{t("workspacesScreen.groupBy")}</Text>
      <SegmentedControl
        value={groupBy}
        onValueChange={setGroupBy}
        options={options}
        testID="workspaces-group-by"
      />
    </View>
  );
}

function HostNotices({
  notices,
}: {
  notices: readonly WorkspaceHostNotice[];
}): ReactElement | null {
  const { t } = useTranslation();
  if (notices.length === 0) return null;
  return (
    <View style={styles.notices} testID="workspaces-host-notices">
      {notices.map(({ serverId, label, kind }) => (
        <Text key={serverId} style={styles.message}>
          {kind === "failed"
            ? t("workspacesScreen.hostFailed", { host: label })
            : t("workspacesScreen.hostOffline", { host: label })}
        </Text>
      ))}
    </View>
  );
}

function EmptyState(): ReactElement {
  const { t } = useTranslation();
  const create = useCallback(() => router.navigate(buildNewWorkspaceRoute()), []);
  return (
    <View style={styles.centered} testID="workspaces-empty">
      <Text style={styles.message}>{t("workspacesScreen.empty")}</Text>
      <Button variant="outline" leftIcon={Plus} onPress={create} testID="workspaces-empty-new">
        {t("sidebar.actions.newWorkspace")}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, backgroundColor: theme.colors.surface0 },
  body: { flex: 1, minHeight: 0, flexDirection: "row" },
  list: { flex: 1, minWidth: 0 },
  hidden: { display: "none" },
  panel: {
    width: 400,
    borderLeftWidth: 1,
    borderLeftColor: theme.colors.border,
  },
  // The columns stay where they are.
  panelOverBoard: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.surface0,
    ...theme.shadow.lg,
  },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingTop: theme.spacing[4],
  },
  gutterCompact: { paddingHorizontal: theme.spacing[3] },
  gutterWide: { paddingHorizontal: theme.spacing[6] },
  searchCompact: { width: "100%" },
  groupBy: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  scrollBody: {
    flexGrow: 1,
    gap: theme.spacing[4],
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[6],
  },
  notices: { gap: theme.spacing[1] },
  centered: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[4],
    padding: theme.spacing[6],
  },
  message: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
}));
