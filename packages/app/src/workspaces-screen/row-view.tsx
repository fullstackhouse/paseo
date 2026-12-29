import { memo, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useTimeAgo } from "@/hooks/use-time-ago";
import { derivePlan } from "@/workspace-plan/plan";
import { DueText, PlanLine, PlanView } from "@/workspace-plan/plan-view";
import { useStatusRequest } from "@/workspace-plan/use-status-request";
import type { WorkspaceRow } from "./model";
import { noStatusText } from "./no-status-text";

export interface WorkspaceRowViewProps {
  row: WorkspaceRow;
  /** The plan goes under the name instead of beside it. */
  stacked: boolean;
  /** How many finished and remaining milestones to name. */
  visibleSteps: number;
  /** Name the row's status in place of its project, which the section already names. */
  showGroup: boolean;
  showHost: boolean;
  selected: boolean;
  onOpen: (key: string) => void;
}

/** One workspace: what it is, its plan in time order, then whose move it is. Always in that order. */
export const WorkspaceRowView = memo(function WorkspaceRowView({
  row,
  stacked,
  visibleSteps,
  showGroup,
  showHost,
  selected,
  onOpen,
}: WorkspaceRowViewProps): ReactElement {
  const { t } = useTranslation();
  const open = useCallback(() => onOpen(row.key), [onOpen, row.key]);
  const accessibilityState = useMemo(() => ({ selected }), [selected]);
  const goal = row.status?.goal;
  // A label replaces what the row holds, so it has to say the parts you decide by.
  const [move] = row.moves;
  const [waitsFor] = row.waitsFor;
  const label = [
    row.name,
    t(`workspacesScreen.group.${row.group}`),
    goal,
    move ? `${t("workspacesScreen.you")}: ${move}` : null,
    !move && waitsFor ? `${t("workspacesScreen.waitsFor")}: ${waitsFor}` : null,
    row.outdated ? t("workspacesScreen.outdated") : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <View style={[styles.row, selected ? styles.selected : null]}>
      <PressHighlight
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={accessibilityState}
        onPress={open}
        style={[styles.face, stacked ? null : styles.beside, row.offline ? styles.dimmed : null]}
        highlightStyle={styles.pressed}
        testID={`workspaces-row-${row.key}`}
      >
        <View style={stacked ? null : styles.identity}>
          <Text style={styles.name} numberOfLines={2}>
            {row.name}
          </Text>
          {goal ? (
            <Text style={styles.goal} numberOfLines={2}>
              {goal}
            </Text>
          ) : null}
          <RowFacts row={row} showGroup={showGroup} showHost={showHost} />
        </View>
        <View style={stacked ? null : styles.plan}>
          <RowPlan row={row} visibleSteps={visibleSteps} />
        </View>
      </PressHighlight>
      {row.status === null && row.hasAgent && !row.offline ? (
        // Beside the row's face, not in it: a button can't hold another button.
        <View style={[styles.ask, stacked ? null : styles.askBeside]}>
          <AskForStatus row={row} />
        </View>
      ) : null}
    </View>
  );
});

function RowFacts({
  row,
  showGroup,
  showHost,
}: {
  row: WorkspaceRow;
  showGroup: boolean;
  showHost: boolean;
}): ReactElement {
  const { t } = useTranslation();
  const facts = [
    showGroup ? t(`workspacesScreen.group.${row.group}`) : row.projectName,
    showHost ? row.hostLabel : null,
  ].filter(Boolean);
  return (
    <Text style={styles.facts} numberOfLines={2}>
      {facts.join(" · ")}
      {row.status ? (
        <>
          {facts.length > 0 ? " · " : ""}
          <StatusAge updatedAt={row.status.updatedAt} />
        </>
      ) : null}
      {row.outdated ? (
        <>
          {" · "}
          <Text style={styles.warning}>{t("workspacesScreen.outdated")}</Text>
        </>
      ) : null}
    </Text>
  );
}

function StatusAge({ updatedAt }: { updatedAt: number }): ReactElement {
  const date = useMemo(() => new Date(updatedAt), [updatedAt]);
  return <Text>{useTimeAgo(date)}</Text>;
}

function RowPlan({ row, visibleSteps }: { row: WorkspaceRow; visibleSteps: number }): ReactElement {
  const { t } = useTranslation();
  const hasMove = row.moves.length > 0 || row.waitsFor.length > 0;
  const plan = useMemo(() => {
    if (!row.status) return null;
    const derived = derivePlan(row.status, visibleSteps);
    // The date belongs to whoever has to move, so it shows once, on the last line.
    if (hasMove && derived.now?.kind === "text") derived.now = { ...derived.now, due: null };
    return derived;
  }, [hasMove, row.status, visibleSteps]);
  return (
    <View style={styles.planLines}>
      {plan ? <PlanView plan={plan} /> : <Text style={styles.facts}>{noStatusText(row, t)}</Text>}
      <MoveLine row={row} />
    </View>
  );
}

/** Whose move it is: yours, or what the work waits for. */
function MoveLine({ row }: { row: WorkspaceRow }): ReactElement | null {
  const { t } = useTranslation();
  const yours = row.moves.length > 0;
  const [first, ...rest] = yours ? row.moves : row.waitsFor;
  if (!first) return null;
  return (
    <PlanLine
      label={t(yours ? "workspacesScreen.you" : "workspacesScreen.waitsFor")}
      tone={yours ? "warning" : "muted"}
    >
      {first}
      {row.due ? <DueText due={row.due} /> : null}
      <More count={rest.length} />
    </PlanLine>
  );
}

function More({ count }: { count: number }): ReactNode {
  const { t } = useTranslation();
  return count > 0 ? (
    <Text style={styles.facts}>{`  ${t("workspacePlan.more", { count })}`}</Text>
  ) : null;
}

function AskForStatus({ row }: { row: WorkspaceRow }): ReactElement | null {
  const { t } = useTranslation();
  const request = useStatusRequest({
    serverId: row.serverId,
    workspaceId: row.workspaceId,
    agentId: null,
  });
  if (!request) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={request.pending}
      onPress={request.send}
      testID={`workspaces-ask-status-${row.key}`}
    >
      {t("panels.overview.askForStatus")}
    </Button>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: { borderRadius: theme.borderRadius.md },
  selected: { backgroundColor: theme.colors.surface2 },
  pressed: { backgroundColor: theme.colors.surface2 },
  dimmed: { opacity: 0.55 },
  face: {
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[3],
    borderRadius: theme.borderRadius.md,
  },
  beside: { flexDirection: "row", gap: theme.spacing[6] },
  identity: { flex: 2, minWidth: 0 },
  plan: { flex: 3, minWidth: 0 },
  planLines: { gap: theme.spacing[1] },
  name: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  goal: { fontSize: theme.fontSize.sm, color: theme.colors.foreground },
  facts: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  warning: { color: theme.colors.statusWarning },
  ask: {
    alignItems: "flex-start",
    paddingHorizontal: theme.spacing[4],
    paddingBottom: theme.spacing[3],
  },
  // Under the plan column: the identity column is 2 of 5 parts.
  askBeside: { marginLeft: "40%" },
}));
