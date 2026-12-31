import { memo, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Calendar from "lucide-react-native/icons/calendar";
import Clock from "lucide-react-native/icons/clock";
import Folder from "lucide-react-native/icons/folder";
import Hand from "lucide-react-native/icons/hand";
import ListChecks from "lucide-react-native/icons/list-checks";
import Server from "lucide-react-native/icons/server";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { derivePlan, describeDue } from "@/workspace-plan/plan";
import { boardColumns, type WorkspaceRow } from "./model";
import { noStatusText } from "./no-status-text";
import { AskForStatus, lacksStatus, rowLabel, SectionHeading, StatusAge } from "./parts";

/** Four columns narrower than this cut every sentence short. */
export const BOARD_MIN_WIDTH = 860;

const ThemedCalendar = withUnistyles(Calendar);
const ThemedClock = withUnistyles(Clock);
const ThemedFolder = withUnistyles(Folder);
const ThemedHand = withUnistyles(Hand);
const ThemedListChecks = withUnistyles(ListChecks);
const ThemedServer = withUnistyles(Server);
const warningColorMapping = (theme: Theme) => ({ color: theme.colors.statusWarning });
const FACT_ICON_COLORS = {
  muted: (theme: Theme) => ({ color: theme.colors.foregroundMuted }),
  warning: warningColorMapping,
  danger: (theme: Theme) => ({ color: theme.colors.statusDanger }),
};

/** A column per status, a card per workspace. */
export function WorkspacesBoard({
  rows,
  showHost,
  selectedKey,
  onOpen,
}: {
  rows: readonly WorkspaceRow[];
  showHost: boolean;
  selectedKey: string | null;
  onOpen: (key: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const columns = useMemo(() => boardColumns(rows), [rows]);
  return (
    <View style={styles.board} testID="workspaces-board">
      {columns.map((column) => (
        <View
          key={column.group}
          style={styles.column}
          testID={`workspaces-section-${column.group}`}
        >
          <View style={styles.heading}>
            <SectionHeading
              title={t(`workspacesScreen.group.${column.group}`)}
              count={column.rows.length}
              needsYou={column.group === "needs_you" && column.rows.length > 0}
            />
          </View>
          {column.rows.length === 0 ? (
            <Text style={[styles.facts, styles.heading]}>{t("workspacesScreen.emptyColumn")}</Text>
          ) : null}
          {column.rows.map((row) => (
            <WorkspaceCard
              key={row.key}
              row={row}
              showHost={showHost}
              selected={row.key === selectedKey}
              onOpen={onOpen}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/** Where one workspace stands, in its agent's own sentence, and what it needs from you. */
const WorkspaceCard = memo(function WorkspaceCard({
  row,
  showHost,
  selected,
  onOpen,
}: {
  row: WorkspaceRow;
  showHost: boolean;
  selected: boolean;
  onOpen: (key: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const open = useCallback(() => onOpen(row.key), [onOpen, row.key]);
  const accessibilityState = useMemo(() => ({ selected }), [selected]);
  const summary = row.status?.summary;
  return (
    <View style={[styles.card, selected ? styles.selected : null]}>
      <PressHighlight
        accessibilityRole="button"
        accessibilityLabel={rowLabel(row, summary, t)}
        accessibilityState={accessibilityState}
        onPress={open}
        style={[styles.face, row.offline ? styles.dimmed : null]}
        highlightStyle={styles.selected}
        testID={`workspaces-row-${row.key}`}
      >
        <Text style={styles.name} numberOfLines={2}>
          {row.name}
        </Text>
        {summary ? (
          <Text style={styles.summary} numberOfLines={6}>
            {summary}
          </Text>
        ) : (
          <Text style={styles.facts}>{noStatusText(row, t)}</Text>
        )}
        <CardMove row={row} />
        <CardFacts row={row} showHost={showHost} />
      </PressHighlight>
      {lacksStatus(row) ? (
        // Beside the card's face, not in it: a button can't hold another button.
        <View style={styles.ask}>
          <AskForStatus row={row} />
        </View>
      ) : null}
    </View>
  );
});

function CardMove({ row }: { row: WorkspaceRow }): ReactElement | null {
  const { t } = useTranslation();
  // Without an open ask, a move repeats the sentence above it.
  const moves = row.moves.filter((move) => move.title !== row.status?.summary);
  if (moves.length === 0) return null;
  const more = moves.length - 1;
  return (
    <View style={styles.move}>
      <View style={styles.moveIcon}>
        <ThemedHand size={ICON_SIZE.sm} uniProps={warningColorMapping} />
      </View>
      <Text style={styles.moveText} numberOfLines={4}>
        {moves[0].title}
        {more > 0 ? (
          <Text style={styles.facts}>{`  ${t("workspacePlan.more", { count: more })}`}</Text>
        ) : null}
      </Text>
    </View>
  );
}

/** How it goes in time, then where it lives. */
function CardFacts({ row, showHost }: { row: WorkspaceRow; showHost: boolean }): ReactElement {
  const { t } = useTranslation();
  const { status } = row;
  const due = row.due ? describeDue(row.due) : null;
  const count = status ? derivePlan(status, 1).count : null;
  return (
    <View style={styles.footer}>
      {status ? (
        <View style={styles.factLine}>
          {due ? (
            <Fact Icon={ThemedCalendar} tone={due.overdue ? "danger" : "muted"}>
              {due.overdue ? t("workspacePlan.overdue", { date: due.label }) : due.label}
            </Fact>
          ) : null}
          {count ? (
            <Fact Icon={ThemedListChecks}>
              {count.total === null
                ? t("workspacePlan.doneCount", { count: count.done })
                : t("workspacePlan.doneOf", { done: count.done, total: count.total })}
            </Fact>
          ) : null}
          <Fact Icon={ThemedClock} tone={row.outdated ? "warning" : "muted"}>
            <StatusAge updatedAt={status.updatedAt} />
            {row.outdated ? ` · ${t("workspacesScreen.outdated")}` : null}
          </Fact>
        </View>
      ) : null}
      {row.projectName || showHost ? (
        <View style={styles.factLine}>
          {row.projectName ? <Fact Icon={ThemedFolder}>{row.projectName}</Fact> : null}
          {showHost ? <Fact Icon={ThemedServer}>{row.hostLabel}</Fact> : null}
        </View>
      ) : null}
    </View>
  );
}

type FactTone = keyof typeof FACT_ICON_COLORS;

function Fact({
  Icon,
  tone = "muted",
  children,
}: {
  Icon: typeof ThemedClock;
  tone?: FactTone;
  children: ReactNode;
}): ReactElement {
  return (
    <View style={styles.fact}>
      <View style={styles.factIcon}>
        <Icon size={ICON_SIZE.sm} uniProps={FACT_ICON_COLORS[tone]} />
      </View>
      <Text style={[styles.factText, factTone(tone)]} numberOfLines={1}>
        {children}
      </Text>
    </View>
  );
}

/** Read on each render: a style read once at module scope keeps its first theme. */
function factTone(tone: FactTone) {
  if (tone === "danger") return styles.factDanger;
  return tone === "warning" ? styles.factWarning : styles.factMuted;
}

const styles = StyleSheet.create((theme) => ({
  board: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[3] },
  column: { flex: 1, minWidth: 0, gap: theme.spacing[2] },
  // On the cards' text rail.
  heading: { paddingHorizontal: theme.spacing[3] },
  card: { borderRadius: theme.borderRadius.lg, backgroundColor: theme.colors.surface1 },
  selected: { backgroundColor: theme.colors.surface2 },
  dimmed: { opacity: 0.55 },
  face: {
    gap: theme.spacing[1],
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.lg,
  },
  name: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  summary: { fontSize: theme.fontSize.sm, color: theme.colors.foreground },
  move: { flexDirection: "row", gap: theme.spacing[2] },
  moveIcon: { paddingTop: theme.spacing[0.5] },
  moveText: {
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.sm,
    color: theme.colors.statusWarning,
  },
  facts: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  footer: { gap: theme.spacing[1], paddingTop: theme.spacing[2] },
  factLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: theme.spacing[3],
    rowGap: theme.spacing[1],
  },
  fact: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "100%",
    gap: theme.spacing[1],
  },
  // A long name gives way, not the icon.
  factIcon: { flexShrink: 0 },
  factText: { flexShrink: 1, minWidth: 0, fontSize: theme.fontSize.sm },
  factMuted: { color: theme.colors.foregroundMuted },
  factWarning: { color: theme.colors.statusWarning },
  factDanger: { color: theme.colors.statusDanger },
  ask: {
    alignItems: "flex-start",
    paddingHorizontal: theme.spacing[3],
    paddingBottom: theme.spacing[3],
  },
}));
