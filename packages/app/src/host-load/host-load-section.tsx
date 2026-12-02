import { useCallback, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Alert } from "@/components/ui/alert";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useIsCompactFormFactor } from "@/constants/layout";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { settingsStyles } from "@/styles/settings";
import { HISTORY_WINDOW_MS, historySeries } from "./history-model";
import { HistoryAxis, ResourceRow, type HistoryWindow } from "./resource-row";
import {
  diskUsedPercent,
  formatBytes,
  formatCoreShare,
  formatLoadAverage,
  memoryUsedPercent,
  type HostResourceGroup,
} from "./model";
import { useHostLoad, useHostLoadHistory } from "./queries";

/** A host's live CPU, memory, disks and the workspaces using them, for its settings page. */
export function HostLoadSection({ serverId }: { serverId: string }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const { isConnected, supported, usage, error } = useHostLoad(serverId);
  const history = useHostLoadHistory(serverId);
  const lastAt = history?.points.at(-1)?.at;
  const intervalMs = history?.intervalMs ?? 0;
  // Charts once there is a line to draw; until then, and on hosts without history, bars.
  const window: HistoryWindow | null = useMemo(
    () =>
      lastAt === undefined || (history?.points.length ?? 0) < 2
        ? null
        : { start: lastAt - HISTORY_WINDOW_MS, end: lastAt, gapMs: intervalMs * 3 },
    [history?.points.length, intervalMs, lastAt],
  );
  const series = useMemo(
    () =>
      history && window
        ? {
            cpu: historySeries(history, { kind: "cpu" }),
            memory: historySeries(history, { kind: "memory" }),
            disk: (path: string) => historySeries(history, { kind: "disk", path }),
          }
        : null,
    [history, window],
  );

  if (!supported) return <LoadMessage text={t("hostLoad.updateHost")} />;
  if (!isConnected) return <LoadMessage text={t("hostLoad.offline")} />;
  if (!usage) {
    if (error) {
      return (
        <Alert
          size="sm"
          variant="error"
          title={t("hostLoad.errorTitle")}
          description={error.message}
        />
      );
    }
    return <LoadMessage text={t("hostLoad.loading")} />;
  }

  const loadAverage = formatLoadAverage(usage.cpu.loadAverage);
  const cpuHint = [
    t("hostLoad.cores", { cores: usage.cpu.cores }),
    loadAverage ? t("hostLoad.loadAverage", { value: loadAverage }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const memoryTotal = formatBytes(usage.memory.totalBytes, locale);
  const memoryUsed = formatBytes(usage.memory.usedBytes, locale);

  return (
    <View testID="host-load-page">
      <SettingsSection title={t("hostLoad.resources")}>
        <View style={settingsStyles.card}>
          <ResourceRow
            label={t("hostLoad.cpu")}
            percent={usage.cpu.usagePercent}
            hint={cpuHint}
            history={series?.cpu ?? null}
            window={window}
            showBorder={false}
            testID="host-load-cpu"
          />
          <ResourceRow
            label={t("hostLoad.memory")}
            percent={memoryUsedPercent(usage)}
            hint={t("hostLoad.memoryDetail", { used: memoryUsed, total: memoryTotal })}
            history={series?.memory ?? null}
            window={window}
            showBorder
            testID="host-load-memory"
          />
          {usage.disks.map((disk) => (
            <ResourceRow
              key={disk.path}
              label={
                usage.disks.length > 1
                  ? t("hostLoad.disk", { path: disk.path })
                  : t("hostLoad.diskShort")
              }
              percent={diskUsedPercent(disk)}
              hint={t("hostLoad.diskDetail", {
                used: formatBytes(disk.totalBytes - disk.freeBytes, locale),
                total: formatBytes(disk.totalBytes, locale),
                free: formatBytes(disk.freeBytes, locale),
              })}
              history={series?.disk(disk.path) ?? null}
              window={window}
              showBorder
              testID="host-load-disk"
            />
          ))}
          {window ? <HistoryAxis /> : null}
        </View>
      </SettingsSection>
      {usage.groups ? <GroupsSection serverId={serverId} groups={usage.groups} /> : null}
    </View>
  );
}

function LoadMessage({ text }: { text: string }) {
  return (
    <View style={[settingsStyles.card, styles.messageCard]}>
      <Text style={styles.messageText}>{text}</Text>
    </View>
  );
}

function GroupsSection({
  serverId,
  groups,
}: {
  serverId: string;
  groups: readonly HostResourceGroup[];
}) {
  const { t } = useTranslation();
  const compact = useIsCompactFormFactor();
  return (
    <SettingsSection title={t("hostLoad.workspaces")} info={t("hostLoad.workspacesInfo")}>
      <View style={settingsStyles.card} testID="host-load-groups">
        <View style={[styles.tableRow, styles.headerRow]}>
          <Text style={[styles.nameCell, styles.headerText]}>{t("hostLoad.columns.name")}</Text>
          <Cell compact={compact} kind="cpu" header>
            {t("hostLoad.columns.cpu")}
          </Cell>
          <Cell compact={compact} kind="memory" header>
            {t("hostLoad.columns.memory")}
          </Cell>
          {compact ? null : (
            <Cell compact={compact} kind="count" header>
              {t("hostLoad.columns.processes")}
            </Cell>
          )}
          <Cell compact={compact} kind="count" header>
            {t("hostLoad.columns.agents")}
          </Cell>
        </View>
        {groups.length === 0 ? (
          <Text style={[styles.messageText, styles.emptyGroups]}>{t("hostLoad.noGroups")}</Text>
        ) : (
          groups.map((group, index) => (
            <GroupRow
              key={`${group.kind}:${group.workspaceId ?? group.name}`}
              serverId={serverId}
              group={group}
              compact={compact}
              testID={`host-load-group-${index}`}
            />
          ))
        )}
      </View>
    </SettingsSection>
  );
}

function pressableStyle({ hovered }: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.tableRow, styles.bodyRow, Boolean(hovered) && styles.rowHovered];
}

function GroupRow({
  serverId,
  group,
  compact,
  testID,
}: {
  serverId: string;
  group: HostResourceGroup;
  compact: boolean;
  testID: string;
}) {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const workspaceId = group.kind === "workspace" ? group.workspaceId : undefined;
  const open = useCallback(() => {
    if (workspaceId) navigateToWorkspace({ serverId, workspaceId });
  }, [serverId, workspaceId]);

  const cells = (
    <>
      <Text style={[styles.nameCell, styles.bodyText]} numberOfLines={1}>
        {group.name}
      </Text>
      <Cell compact={compact} kind="cpu">
        {formatCoreShare(group.cpuPercent, locale)}
      </Cell>
      <Cell compact={compact} kind="memory">
        {formatBytes(group.rssBytes, locale)}
      </Cell>
      {compact ? null : (
        <Cell compact={compact} kind="count">
          {String(group.processCount)}
        </Cell>
      )}
      <Cell compact={compact} kind="count">
        {String(group.runningAgents)}
      </Cell>
    </>
  );

  if (!workspaceId) {
    return (
      <View style={[styles.tableRow, styles.bodyRow]} testID={testID}>
        {cells}
      </View>
    );
  }
  return (
    <PressHighlight
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={group.name}
      style={pressableStyle}
      highlightStyle={styles.rowPressed}
      testID={testID}
    >
      {cells}
    </PressHighlight>
  );
}

function cellWidthStyle(kind: "cpu" | "memory" | "count") {
  if (kind === "cpu") return styles.cpuCell;
  if (kind === "memory") return styles.memoryCell;
  return styles.countCell;
}

function Cell({
  kind,
  compact,
  header = false,
  children,
}: {
  kind: "cpu" | "memory" | "count";
  compact: boolean;
  header?: boolean;
  children: ReactNode;
}) {
  const width = cellWidthStyle(kind);
  return (
    <Text
      style={[
        styles.valueCell,
        width,
        kind === "count" && compact ? styles.countCellCompact : null,
        header ? styles.headerText : styles.bodyText,
      ]}
      numberOfLines={1}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create((theme) => ({
  messageCard: {
    padding: theme.spacing[4],
    alignItems: "center",
  },
  messageText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  emptyGroups: {
    padding: theme.spacing[4],
    textAlign: "center",
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[4],
  },
  headerRow: {
    paddingVertical: theme.spacing[2],
  },
  bodyRow: {
    minHeight: 40,
    paddingVertical: theme.spacing[2],
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  rowHovered: {
    backgroundColor: theme.colors.surface2,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface3,
  },
  nameCell: {
    flex: 1,
    minWidth: 0,
  },
  valueCell: {
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  cpuCell: {
    width: 56,
  },
  memoryCell: {
    width: 68,
  },
  countCell: {
    width: 56,
  },
  countCellCompact: {
    width: 48,
  },
  headerText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  bodyText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
}));
