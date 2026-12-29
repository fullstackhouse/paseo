import { useCallback, useMemo, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import X from "lucide-react-native/icons/x";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { PressHighlight } from "@/components/ui/press-highlight";
import { ScrollView } from "@/components/ui/scroll-view";
import { useStatusHistoryHandler } from "@/plugins/workspace-summary/status-handlers";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { HistoryView } from "@/workspace-plan/history-view";
import { derivePlan } from "@/workspace-plan/plan";
import { PlanView } from "@/workspace-plan/plan-view";
import { useStatusRequest } from "@/workspace-plan/use-status-request";
import type { WorkspaceRow } from "./model";
import { noStatusText } from "./no-status-text";

const ThemedX = withUnistyles(X);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

/** One workspace from start to finish, beside the list or over it. */
export function WorkspaceDetailsView({
  row,
  showHost,
  onClose,
}: {
  row: WorkspaceRow;
  showHost: boolean;
  /** Null where the screen's header already leads back. */
  onClose: (() => void) | null;
}): ReactElement {
  const { t } = useTranslation();
  const { serverId, workspaceId, status } = row;
  const open = useCallback(
    () => navigateToWorkspace({ serverId, workspaceId }),
    [serverId, workspaceId],
  );
  const facts = [row.projectName, showHost ? row.hostLabel : null].filter(Boolean).join(" · ");
  return (
    <ScrollView testID="workspaces-details">
      <View style={styles.body}>
        <View style={styles.head}>
          <View style={styles.fill}>
            <Text style={styles.name}>{row.name}</Text>
            {facts ? <Text style={styles.muted}>{facts}</Text> : null}
          </View>
          {onClose ? (
            <PressHighlight
              accessibilityRole="button"
              accessibilityLabel={t("workspacesScreen.closeDetails")}
              onPress={onClose}
              style={styles.close}
              highlightStyle={styles.pressed}
              testID="workspaces-details-close"
            >
              <ThemedX size={ICON_SIZE.md} uniProps={mutedColorMapping} />
            </PressHighlight>
          ) : null}
        </View>
        <View style={styles.openLine}>
          <Button
            variant="default"
            disabled={row.offline}
            onPress={open}
            testID="workspaces-details-open"
          >
            {t("workspacesScreen.open")}
          </Button>
          {row.offline ? (
            <Text style={styles.muted}>
              {t("workspacesScreen.hostOffline", { host: row.hostLabel })}
            </Text>
          ) : null}
        </View>
        {row.moves.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.heading}>{t("panels.overview.yourMove")}</Text>
            {row.moves.map((move, index) => (
              // Two asks can share a title, and rows have no state.
              // oxlint-disable-next-line react/no-array-index-key
              <Text key={index} style={styles.move}>
                {move}
              </Text>
            ))}
          </View>
        ) : null}
        {status ? (
          <DetailsPlan row={row} status={status} />
        ) : (
          <Text style={styles.muted}>{noStatusText(row, t)}</Text>
        )}
      </View>
    </ScrollView>
  );
}

function DetailsPlan({
  row,
  status,
}: {
  row: WorkspaceRow;
  status: NonNullable<WorkspaceRow["status"]>;
}): ReactElement {
  const { t } = useTranslation();
  const { serverId, workspaceId, agentId } = row;
  const hasHistory = useStatusHistoryHandler(serverId) !== null;
  const request = useStatusRequest({ serverId, workspaceId, agentId });
  const plan = useMemo(() => derivePlan(status, 3), [status]);
  return (
    <>
      <Text style={styles.summary}>{status.summary}</Text>
      {/* The timeline tells milestones, not a card's own lists. */}
      <PlanView plan={plan} countOnly={hasHistory && Boolean(status.progress)} />
      {hasHistory ? (
        <View style={styles.section}>
          <Text style={styles.heading}>{t("workspacePlan.fromStart")}</Text>
          <HistoryView
            // Another workspace starts at its timeline, not where this one was left.
            key={row.key}
            serverId={serverId}
            workspaceId={workspaceId}
            agentId={null}
            updatedAt={status.updatedAt}
            progress={status.progress ?? null}
            askForMilestones={
              request && !request.pending && !row.offline ? request.askForMilestones : null
            }
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: { gap: theme.spacing[4], padding: theme.spacing[4] },
  head: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2] },
  fill: { flex: 1, minWidth: 0 },
  name: {
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  muted: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  close: { padding: theme.spacing[1], borderRadius: theme.borderRadius.md },
  pressed: { backgroundColor: theme.colors.surface2 },
  openLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  section: { gap: theme.spacing[2] },
  heading: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  move: { fontSize: theme.fontSize.sm, color: theme.colors.statusWarning },
  summary: { fontSize: theme.fontSize.sm, color: theme.colors.foreground },
}));
