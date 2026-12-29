import { useCallback, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Plus from "lucide-react-native/icons/plus";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { PluginStatusUpdate, PluginWorkspaceProgress } from "@getpaseo/plugin/client";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useTimeAgo } from "@/hooks/use-time-ago";
import type { Theme } from "@/styles/theme";
import { formatDay } from "./plan";
import { DueText } from "./plan-view";
import { timelineRows, type TimelineRow } from "./timeline";
import { useStatusHistory, type StatusHistoryState } from "./use-status-history";

const ThemedSpinner = withUnistyles(LoadingSpinner);
const ThemedCheck = withUnistyles(Check);
const ThemedPlus = withUnistyles(Plus);
const ThemedArrowLeft = withUnistyles(ArrowLeft);
const ThemedChevronRight = withUnistyles(ChevronRight);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const onMarkColorMapping = (theme: Theme) => ({ color: theme.colors.surface0 });
const MARK_ICON_SIZE = 10;
const SMALL_ICON_SIZE = 14;

export interface HistoryViewProps {
  serverId: string;
  workspaceId: string;
  /** Whose history; null for the agent the workspace's milestones come from. */
  agentId: string | null;
  /** When the card was last written, in epoch ms. */
  updatedAt: number;
  progress: PluginWorkspaceProgress | null;
  /** Asks the agent for its milestones; null when nothing can. */
  askForMilestones: (() => void) | null;
}

/** How a job got where it is and what is left, or every update behind it. */
export function HistoryView(props: HistoryViewProps): ReactElement {
  const { t } = useTranslation();
  const [showUpdates, setShowUpdates] = useState(false);
  const openUpdates = useCallback(() => setShowUpdates(true), []);
  const closeUpdates = useCallback(() => setShowUpdates(false), []);
  const state = useStatusHistory(props);
  if (state.failed) {
    return (
      <View style={styles.notice} testID="status-history-error">
        <Text style={styles.muted}>{t("workspacePlan.loadFailed")}</Text>
        <Button variant="secondary" size="sm" onPress={state.retry}>
          {t("workspacePlan.tryAgain")}
        </Button>
      </View>
    );
  }
  if (!state.history) {
    return (
      <View style={styles.notice} testID="status-history-loading">
        <ThemedSpinner size="small" uniProps={mutedColorMapping} />
      </View>
    );
  }
  if (showUpdates) return <UpdateLog state={state} onClose={closeUpdates} />;
  return (
    <View style={styles.history} testID="status-history">
      <Timeline state={state} progress={props.progress} />
      {props.progress ? null : (
        <View style={styles.notice}>
          <Text style={styles.muted}>{t("workspacePlan.noMilestones")}</Text>
          {props.askForMilestones ? (
            <Button
              variant="secondary"
              size="sm"
              onPress={props.askForMilestones}
              testID="ask-for-milestones"
            >
              {t("workspacePlan.askForMilestones")}
            </Button>
          ) : null}
        </View>
      )}
      {state.updateCount > 0 ? (
        <PressHighlight
          accessibilityRole="button"
          onPress={openUpdates}
          style={styles.allUpdates}
          highlightStyle={styles.pressed}
          testID="status-history-all"
        >
          <Text style={styles.allUpdatesLabel}>
            {t("workspacePlan.allUpdates", { count: state.updateCount })}
          </Text>
          <ThemedChevronRight size={SMALL_ICON_SIZE} uniProps={mutedColorMapping} />
        </PressHighlight>
      ) : null}
    </View>
  );
}

function Timeline({
  state,
  progress,
}: {
  state: StatusHistoryState;
  progress: PluginWorkspaceProgress | null;
}): ReactElement {
  const [showAll, setShowAll] = useState(false);
  const unfold = useCallback(() => setShowAll(true), []);
  const { history } = state;
  const rows = useMemo(
    () => (history ? timelineRows(history, progress, showAll) : []),
    [history, progress, showAll],
  );
  return (
    <View>
      {rows.map((row, index) => (
        <Row key={row.key} row={row} last={index === rows.length - 1} onUnfold={unfold} />
      ))}
    </View>
  );
}

function Row({
  row,
  last,
  onUnfold,
}: {
  row: TimelineRow;
  last: boolean;
  onUnfold: () => void;
}): ReactElement {
  const { t } = useTranslation();
  const at = "at" in row ? row.at : null;
  let when = at === null ? "" : formatDay(new Date(at));
  if (row.kind === "current") when = t("workspacePlan.nowDate");
  return (
    <View style={styles.row} testID={`status-history-${row.kind}`}>
      <View style={styles.rail}>
        <Mark kind={row.kind} />
        {last ? null : <View style={styles.thread} />}
      </View>
      <Text style={styles.when} numberOfLines={1}>
        {when}
      </Text>
      <View style={styles.what}>
        <RowText row={row} onUnfold={onUnfold} />
      </View>
    </View>
  );
}

function RowText({ row, onUnfold }: { row: TimelineRow; onUnfold: () => void }): ReactElement {
  const { t } = useTranslation();
  switch (row.kind) {
    case "missing":
      return <Text style={styles.muted}>{t("workspacePlan.earlierMissing")}</Text>;
    case "start":
      return (
        <Labelled
          label={t(row.first ? "workspacePlan.startedAs" : "workspacePlan.firstRecorded")}
          text={row.goal}
        />
      );
    case "goal":
      return (
        <Labelled
          label={t(row.latest ? "workspacePlan.goalNow" : "workspacePlan.goalChanged")}
          text={row.goal}
        />
      );
    case "added":
      return (
        <Text style={styles.muted}>
          {t(`workspacePlan.added.${row.count === 1 ? "one" : "other"}`, { count: row.count })}
        </Text>
      );
    case "fold":
      return (
        <PressHighlight
          accessibilityRole="button"
          onPress={onUnfold}
          style={styles.fold}
          highlightStyle={styles.pressed}
          testID="status-history-unfold"
        >
          <Text style={styles.muted}>{t("workspacePlan.showEarlier", { count: row.count })}</Text>
        </PressHighlight>
      );
    case "reopened":
      return (
        <Labelled label={t("workspacePlan.reopened")} text={row.title}>
          <Ref value={row.ref} />
        </Labelled>
      );
    case "dropped":
      return (
        <Text
          style={styles.dropped}
          accessibilityLabel={`${t("workspacePlan.dropped")}: ${row.title}`}
        >
          {row.title}
          <Ref value={row.ref} />
        </Text>
      );
    default:
      return (
        <Text style={titleStyle(row.kind)}>
          {row.title}
          <Ref value={row.ref} />
          {"due" in row && row.due ? <DueText due={row.due} /> : null}
        </Text>
      );
  }
}

function titleStyle(kind: "done" | "current" | "left") {
  if (kind === "done") return styles.title;
  return kind === "current" ? styles.current : styles.muted;
}

function Labelled({
  label,
  text,
  children,
}: {
  label: string;
  text: string | null;
  children?: ReactNode;
}): ReactElement {
  return (
    <>
      <Text style={styles.small}>{label}</Text>
      {text ? (
        <Text style={styles.title}>
          {text}
          {children}
        </Text>
      ) : null}
    </>
  );
}

function Ref({ value }: { value: string | undefined }): ReactElement | null {
  return value ? <Text style={styles.small}>{`  ${value}`}</Text> : null;
}

function Mark({ kind }: { kind: TimelineRow["kind"] }): ReactElement {
  if (kind === "done") {
    return (
      <View style={styles.markDone}>
        <ThemedCheck size={MARK_ICON_SIZE} strokeWidth={3} uniProps={onMarkColorMapping} />
      </View>
    );
  }
  if (kind === "added" || kind === "fold") {
    return (
      <View style={styles.markPlain}>
        <ThemedPlus size={MARK_ICON_SIZE} uniProps={mutedColorMapping} />
      </View>
    );
  }
  if (kind === "current") return <View style={styles.markCurrent} />;
  if (kind === "left" || kind === "dropped" || kind === "reopened") {
    return <View style={styles.markLeft} />;
  }
  return (
    <View style={styles.markPlain}>
      <View style={styles.dot} />
    </View>
  );
}

function UpdateLog({
  state,
  onClose,
}: {
  state: StatusHistoryState;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <View style={styles.log} testID="status-history-updates">
      <PressHighlight
        accessibilityRole="button"
        accessibilityLabel={t("workspacePlan.backToTimeline")}
        onPress={onClose}
        style={styles.back}
        highlightStyle={styles.pressed}
        testID="status-history-back"
      >
        <ThemedArrowLeft size={SMALL_ICON_SIZE} uniProps={mutedColorMapping} />
        <Text style={styles.title}>
          {t("workspacePlan.allUpdates", { count: state.updateCount })}
        </Text>
      </PressHighlight>
      {state.updates.map((update) => (
        <UpdateRow key={update.at} update={update} />
      ))}
      {state.olderFailed ? (
        <Text style={styles.muted} testID="status-history-older-failed">
          {t("workspacePlan.loadFailed")}
        </Text>
      ) : null}
      {state.loadOlder ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={state.loadingOlder}
          onPress={state.loadOlder}
          testID="status-history-older"
        >
          {t("workspacePlan.showOlder")}
        </Button>
      ) : null}
    </View>
  );
}

function UpdateRow({ update }: { update: PluginStatusUpdate }): ReactElement {
  const { t } = useTranslation();
  const date = useMemo(() => new Date(update.at), [update.at]);
  const time = useTimeAgo(date);
  return (
    <View style={styles.update}>
      <Text style={styles.small}>{`${time} · ${t(`panels.overview.state.${update.state}`)}`}</Text>
      <Text style={styles.title}>{update.summary}</Text>
    </View>
  );
}

const MARK_SIZE = 16;

const styles = StyleSheet.create((theme) => {
  const mark = {
    width: MARK_SIZE,
    height: MARK_SIZE,
    borderRadius: theme.borderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  } as const;
  const title = { fontSize: theme.fontSize.sm, color: theme.colors.foreground } as const;
  const muted = { ...title, color: theme.colors.foregroundMuted } as const;
  return {
    history: { gap: theme.spacing[2] },
    notice: { gap: theme.spacing[2], alignItems: "flex-start" },
    row: { flexDirection: "row", gap: theme.spacing[2] },
    rail: { width: MARK_SIZE, alignItems: "center" },
    thread: {
      flex: 1,
      width: 1,
      minHeight: theme.spacing[2],
      backgroundColor: theme.colors.surface3,
    },
    when: {
      width: 48,
      fontSize: theme.fontSize.sm,
      lineHeight: MARK_SIZE,
      color: theme.colors.foregroundMuted,
    },
    what: { flex: 1, minWidth: 0, paddingBottom: theme.spacing[3] },
    title,
    muted,
    current: { ...title, fontWeight: theme.fontWeight.medium },
    dropped: { ...muted, textDecorationLine: "line-through" },
    small: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
    markDone: { ...mark, backgroundColor: theme.colors.statusSuccess },
    markCurrent: {
      ...mark,
      borderWidth: 1.5,
      borderColor: theme.colors.statusSuccess,
      backgroundColor: theme.colors.statusSuccessTint,
    },
    markLeft: { ...mark, borderWidth: 1.5, borderColor: theme.colors.foregroundExtraMuted },
    markPlain: mark,
    dot: {
      width: 8,
      height: 8,
      borderRadius: theme.borderRadius.full,
      backgroundColor: theme.colors.foregroundMuted,
    },
    fold: { alignSelf: "flex-start", borderRadius: theme.borderRadius.md },
    allUpdates: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[2],
      paddingVertical: theme.spacing[1],
      borderRadius: theme.borderRadius.md,
    },
    allUpdatesLabel: { ...muted, flex: 1 },
    pressed: { backgroundColor: theme.colors.surface2 },
    log: { gap: theme.spacing[3], alignItems: "stretch" },
    back: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[2],
      paddingVertical: theme.spacing[1],
      borderRadius: theme.borderRadius.md,
    },
    update: { gap: theme.spacing[0.5] },
  };
});
