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
  const { done, now, left } = plan;
  return (
    <View style={styles.plan} testID={testID}>
      <PlanCount plan={plan} />
      {countOnly ? null : (
        <>
          {done.titles.length > 0 ? (
            <PlanLine label={t("workspacePlan.done")}>
              {done.titles.join(" · ")}
              <PlanRest
                text={t("workspacePlan.earlier", { count: done.earlier })}
                n={done.earlier}
              />
            </PlanLine>
          ) : null}
          {now ? (
            <PlanLine label={t("workspacePlan.now")}>
              <Text style={styles.now}>
                {now.kind === "finished" ? t("workspacePlan.finished") : now.text}
              </Text>
              {now.kind === "text" && now.due ? <DueText due={now.due} /> : null}
            </PlanLine>
          ) : null}
          {left.titles.length > 0 ? (
            <PlanLine label={t("workspacePlan.left")}>
              {left.titles.join(" · ")}
              <PlanRest text={t("workspacePlan.more", { count: left.more })} n={left.more} />
            </PlanLine>
          ) : null}
        </>
      )}
    </View>
  );
}

function PlanCount({ plan }: { plan: WorkspacePlan }): ReactElement {
  const { t } = useTranslation();
  const { count, segments } = plan;
  if (!count) return <Text style={styles.text}>{t("workspacePlan.none")}</Text>;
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

/** One labelled line under the count. `warning`: the human has to act on it. */
export function PlanLine({
  label,
  tone = "muted",
  children,
}: {
  label: string;
  tone?: "muted" | "warning";
  children: ReactNode;
}): ReactElement {
  const warning = tone === "warning" ? styles.warning : null;
  return (
    <View style={styles.line}>
      <Text style={[styles.label, warning]}>{label}</Text>
      <Text style={[styles.text, warning]}>{children}</Text>
    </View>
  );
}

function PlanRest({ text, n }: { text: string; n: number }): ReactElement | null {
  return n > 0 ? <Text style={styles.rest}>{`  ${text}`}</Text> : null;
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
    label: { ...small, width: LABEL_WIDTH },
    text: {
      flex: 1,
      minWidth: 0,
      fontSize: theme.fontSize.sm,
      color: theme.colors.foregroundMuted,
    },
    warning: { color: theme.colors.statusWarning },
    now: { fontWeight: theme.fontWeight.medium, color: theme.colors.foreground },
    rest: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
    overdue: { fontSize: theme.fontSize.sm, color: theme.colors.statusDanger },
  };
});
