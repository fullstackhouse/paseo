import { useMemo, type ReactElement, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { describeDue, type PlanSegment, type WorkspacePlan } from "./plan";

/** The plan in time order. `countOnly` leaves the rest to the timeline under it. */
export function PlanView({
  plan,
  countOnly = false,
  testID = "workspace-plan",
}: {
  plan: WorkspacePlan;
  countOnly?: boolean;
  testID?: string;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <View style={styles.plan} testID={testID}>
      {plan.count ? (
        <PlanCount count={plan.count} segments={plan.segments} />
      ) : (
        <Text style={styles.text}>{t("workspacePlan.none")}</Text>
      )}
      {countOnly ? null : <PlanSteps plan={plan} />}
    </View>
  );
}

/** What was done, happens now and is left. `brief`: a line each, cut where it ends. */
export function PlanSteps({
  plan,
  brief = false,
  quietNow = false,
}: {
  plan: WorkspacePlan;
  brief?: boolean;
  /** Another line is the one to read first. */
  quietNow?: boolean;
}): ReactElement {
  const { t } = useTranslation();
  const { done, now, left } = plan;
  return (
    <>
      {done.titles.length > 0 ? (
        <PlanLine
          label={t("workspacePlan.done")}
          rest={done.earlier > 0 ? t("workspacePlan.earlier", { count: done.earlier }) : null}
          brief={brief}
        >
          {done.titles.join(" · ")}
        </PlanLine>
      ) : null}
      {now ? (
        <PlanLine
          label={t("workspacePlan.now")}
          tone={quietNow ? "muted" : "strong"}
          due={now.kind === "text" ? now.due : null}
          brief={brief}
        >
          {now.kind === "finished" ? t("workspacePlan.finished") : now.text}
        </PlanLine>
      ) : null}
      {left.titles.length > 0 ? (
        <PlanLine
          label={t("workspacePlan.left")}
          rest={left.more > 0 ? t("workspacePlan.more", { count: left.more }) : null}
          brief={brief}
        >
          {left.titles.join(" · ")}
        </PlanLine>
      ) : null}
    </>
  );
}

/** How far it is, as a number and a bar. */
export function PlanCount({
  count,
  segments,
}: {
  count: NonNullable<WorkspacePlan["count"]>;
  segments: readonly PlanSegment[];
}): ReactElement {
  const { t } = useTranslation();
  const { done, total, was } = count;
  let note: string | null = null;
  if (total === null) note = t("workspacePlan.ongoing");
  else if (was !== null) note = t("workspacePlan.was", { count: was });
  return (
    <View style={styles.countLine}>
      <Text style={styles.count}>
        {total === null
          ? t("workspacePlan.doneCount", { count: done })
          : t("workspacePlan.doneOf", { done, total })}
      </Text>
      <SegmentBar segments={segments} />
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

function SegmentBar({ segments }: { segments: readonly PlanSegment[] }): ReactElement {
  return (
    <View style={styles.bar} accessible={false}>
      {segments.map((segment, index) => (
        // Segments have no identity of their own: the nth is always the nth.
        // oxlint-disable-next-line react/no-array-index-key
        <Segment key={index} segment={segment} />
      ))}
    </View>
  );
}

function Segment({ segment }: { segment: PlanSegment }): ReactElement {
  const style = useMemo(
    () => [segmentStyle(segment.state), { flexGrow: segment.weight }],
    [segment],
  );
  return <View style={style} />;
}

function segmentStyle(state: PlanSegment["state"]) {
  if (state === "done") return styles.segmentDone;
  return state === "current" ? styles.segmentCurrent : styles.segmentLeft;
}

/** One labelled line. `strong`: the one to read first; `yours`: that, and the human has to act. */
export function PlanLine({
  label,
  tone = "muted",
  due = null,
  rest = null,
  brief = false,
  children,
}: {
  label: string;
  tone?: "muted" | "strong" | "yours";
  due?: string | null;
  /** What the line leaves out, like "+2 more". */
  rest?: string | null;
  /** Cut the text at one line. The date and `rest` stay whole beside it. */
  brief?: boolean;
  children: ReactNode;
}): ReactElement {
  const after = (
    <>
      {due ? <DueText due={due} /> : null}
      {rest ? <Text style={styles.rest}>{`  ${rest}`}</Text> : null}
    </>
  );
  return (
    <View style={styles.line}>
      <Text style={[styles.label, tone === "yours" ? styles.yours : null]}>{label}</Text>
      <Text
        style={[brief ? styles.briefText : styles.text, tone === "muted" ? null : styles.strong]}
        numberOfLines={brief ? 1 : undefined}
      >
        {children}
        {brief ? null : after}
      </Text>
      {brief && (due || rest) ? <Text style={styles.after}>{after}</Text> : null}
    </View>
  );
}

/** A date, in red once it has passed. Inline, so it wraps with the words before it. */
export function DueText({ due }: { due: string }): ReactElement | null {
  const { t } = useTranslation();
  const described = describeDue(due);
  if (!described) return null;
  const { label, overdue } = described;
  return (
    <Text style={overdue ? styles.overdue : styles.rest}>
      {`  ${overdue ? t("workspacePlan.overdue", { date: label }) : label}`}
    </Text>
  );
}

const LABEL_WIDTH = 64;

const styles = StyleSheet.create((theme) => {
  const segment = { height: 6, borderRadius: 2, flexBasis: 0, flexShrink: 1 } as const;
  const small = { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted } as const;
  return {
    plan: { gap: theme.spacing[1] },
    countLine: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
    count: {
      minWidth: LABEL_WIDTH,
      fontSize: theme.fontSize.sm,
      fontWeight: theme.fontWeight.medium,
      color: theme.colors.foreground,
    },
    bar: { flexDirection: "row", gap: 2, width: 150, flexShrink: 1 },
    segmentDone: { ...segment, backgroundColor: theme.colors.statusSuccess },
    segmentCurrent: {
      ...segment,
      backgroundColor: theme.colors.statusSuccessTint,
      borderWidth: 1,
      borderColor: theme.colors.statusSuccess,
    },
    segmentLeft: { ...segment, backgroundColor: theme.colors.surface3 },
    note: small,
    line: { flexDirection: "row", gap: theme.spacing[2] },
    label: { ...small, width: LABEL_WIDTH, flexShrink: 0 },
    text: {
      flex: 1,
      minWidth: 0,
      fontSize: theme.fontSize.sm,
      color: theme.colors.foregroundMuted,
    },
    // As wide as its words, so what follows stays next to them.
    briefText: { ...small, flexShrink: 1, minWidth: 0 },
    after: { ...small, flexShrink: 0, marginLeft: -theme.spacing[2] },
    yours: { fontWeight: theme.fontWeight.medium, color: theme.colors.statusWarning },
    strong: { fontWeight: theme.fontWeight.medium, color: theme.colors.foreground },
    rest: {
      fontSize: theme.fontSize.sm,
      fontWeight: theme.fontWeight.normal,
      color: theme.colors.foregroundMuted,
    },
    overdue: {
      fontSize: theme.fontSize.sm,
      fontWeight: theme.fontWeight.normal,
      color: theme.colors.statusDanger,
    },
  };
});
