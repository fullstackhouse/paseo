import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { PullRequestTone } from "@/panels/overview/model";
import { useTranslation } from "react-i18next";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox";
import { openExternalUrl } from "@/utils/open-external-url";
import {
  archiveCloseBlockLine,
  archiveConfirmLabel,
  archivePullRequestsHint,
  changeRequestContext,
  type ArchiveOpenPullRequest,
} from "@/workspace/archive-open-pr";
import {
  answerArchivePrConfirmation,
  archivePrTickKey,
  countTicked,
  getArchivePrConfirmation,
  subscribeArchivePrConfirmation,
  tickedPullRequests,
  type ArchivePrGroup,
} from "@/workspace/archive-pr-confirmation";

/**
 * Archive's confirmation when a workspace has open PRs (SPEC-015 A4): the other warnings, then the
 * open PRs as a checklist, under each workspace's name when several are archived. `confirmDialog`
 * can't hold checkboxes. Mount once at the app root.
 */
export function ArchivePrConfirmationSheet() {
  const { t } = useTranslation();
  const request = useSyncExternalStore(
    subscribeArchivePrConfirmation,
    getArchivePrConfirmation,
    getArchivePrConfirmation,
  );
  // Ticks belong to one request: a new one starts with none, with no stale frame in between.
  const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
  const requestId = request?.id ?? null;
  const ticked = ticks.requestId === requestId ? ticks.keys : NO_TICKS.keys;

  const toggle = useCallback(
    (key: string) => {
      setTicks((current) => {
        const next = new Set(current.requestId === requestId ? current.keys : []);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return { requestId, keys: next };
      });
    },
    [requestId],
  );

  const cancel = useCallback(() => {
    if (requestId !== null) answerArchivePrConfirmation(requestId, { kind: "cancel" });
  }, [requestId]);

  const confirm = useCallback(() => {
    if (!request) return;
    answerArchivePrConfirmation(request.id, {
      kind: "confirm",
      ticked: tickedPullRequests(request, ticked),
    });
  }, [request, ticked]);

  const title = request?.title ?? "";
  const header = useMemo<SheetHeader>(() => ({ title }), [title]);

  if (!request) return null;

  const forge = request.groups[0]?.pullRequests[0]?.forge ?? "github";
  const context = changeRequestContext(forge);
  const tickedCount = countTicked(tickedPullRequests(request, ticked));
  const canTickAny = request.groups.some((group) => group.closeBlock === null);

  return (
    <AdaptiveModalSheet
      header={header}
      visible
      onClose={cancel}
      snapPoints={SNAP_POINTS}
      testID="archive-pr-confirmation"
    >
      {request.reasons.length > 0 ? (
        // One text, a line per warning: two warnings can read the same, so they can't be keys.
        <Text style={styles.reason}>{request.reasons.join("\n")}</Text>
      ) : null}
      <View style={styles.list}>
        <Text style={styles.listTitle}>
          {t("workspace.git.actions.archiveWarning.openPullRequests", { context })}
        </Text>
        {request.groups.map((group) => (
          <PullRequestGroup key={group.key} group={group} ticked={ticked} onToggle={toggle} />
        ))}
        {canTickAny ? (
          <Text style={styles.hint} testID="archive-pr-confirmation-hint">
            {archivePullRequestsHint({ tickedCount, forge }, t)}
          </Text>
        ) : null}
      </View>
      <View style={styles.actions}>
        <Button variant="secondary" onPress={cancel} testID="archive-pr-confirmation-cancel">
          {t("workspace.git.actions.archiveWarning.cancel")}
        </Button>
        <Button variant="destructive" onPress={confirm} testID="archive-pr-confirmation-confirm">
          {archiveConfirmLabel(tickedCount, forge, t)}
        </Button>
      </View>
    </AdaptiveModalSheet>
  );
}

function PullRequestGroup({
  group,
  ticked,
  onToggle,
}: {
  group: ArchivePrGroup;
  ticked: ReadonlySet<string>;
  onToggle: (key: string) => void;
}) {
  const { t } = useTranslation();
  const disabled = group.closeBlock !== null;
  return (
    <View style={styles.group} testID={`archive-pr-confirmation-group-${group.key}`}>
      {group.heading ? <Text style={styles.groupHeading}>{group.heading}</Text> : null}
      {group.pullRequests.map((pr) => {
        const tickKey = archivePrTickKey(group.key, pr.key);
        return (
          <PullRequestRow
            key={pr.key}
            pr={pr}
            tickKey={tickKey}
            checked={!disabled && ticked.has(tickKey)}
            disabled={disabled}
            onToggle={onToggle}
          />
        );
      })}
      {group.closeBlock ? (
        <Text style={styles.hint} testID="archive-pr-confirmation-blocked">
          {archiveCloseBlockLine(
            {
              block: group.closeBlock,
              prCount: group.pullRequests.length,
              forge: group.pullRequests[0]?.forge ?? "github",
            },
            t,
          )}
        </Text>
      ) : null}
    </View>
  );
}

function PullRequestRow({
  pr,
  tickKey,
  checked,
  disabled,
  onToggle,
}: {
  pr: ArchiveOpenPullRequest;
  tickKey: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (key: string) => void;
}) {
  const { t } = useTranslation();
  const handleToggle = useCallback(() => onToggle(tickKey), [onToggle, tickKey]);
  // Open keeps the dialog: the owner looks at the PR, then decides.
  const handleOpen = useCallback(() => {
    void openExternalUrl(pr.url);
  }, [pr.url]);
  const { facts, tone, ref } = pr;
  const context = changeRequestContext(pr.forge);
  return (
    <View style={styles.row}>
      <CheckboxRow
        checked={checked && !disabled}
        onToggle={handleToggle}
        disabled={disabled}
        accessibilityLabel={t("workspace.git.actions.archiveWarning.closePullRequest", {
          number: pr.number,
          context,
        })}
        style={disabled ? [styles.checkRow, styles.checkRowDisabled] : styles.checkRow}
        testID={`archive-pr-confirmation-pr-${pr.number}`}
      >
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {pr.title ? `${ref} ${pr.title}` : ref}
          </Text>
          {facts ? (
            <Text style={factsStyle(tone)} numberOfLines={1}>
              {facts}
            </Text>
          ) : null}
        </View>
      </CheckboxRow>
      <Button
        variant="outline"
        size="sm"
        onPress={handleOpen}
        accessibilityLabel={t("workspace.git.actions.archiveWarning.openPrLabel", {
          number: pr.number,
          context,
        })}
        testID={`archive-pr-confirmation-open-${pr.number}`}
      >
        {t("workspace.git.actions.archiveWarning.openPr")}
      </Button>
    </View>
  );
}

interface Ticks {
  requestId: number | null;
  /** `archivePrTickKey` per ticked PR. */
  keys: ReadonlySet<string>;
}

const NO_TICKS: Ticks = { requestId: null, keys: new Set() };

// The content is a few lines and a row or a few; the second point holds long lists.
const SNAP_POINTS = ["50%", "90%"];

/** The facts in the tone Overview's Pull requests row gives them. */
function factsStyle(tone: PullRequestTone) {
  switch (tone) {
    case "danger":
      return styles.factsDanger;
    case "warn":
      return styles.factsWarn;
    case "run":
      return styles.factsRun;
    case "ok":
      return styles.factsOk;
    default:
      return styles.facts;
  }
}

const styles = StyleSheet.create((theme) => ({
  reason: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  list: {
    gap: theme.spacing[1],
    marginTop: theme.spacing[3],
  },
  listTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  group: {
    gap: theme.spacing[1],
  },
  // A workspace's name over its PRs, in a bulk archive: context, quieter than the list's title.
  groupHeading: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    marginTop: theme.spacing[2],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  // Disabled is dimmer, not another colour (docs/design.md); the checkbox row, not Open, which still works.
  checkRowDisabled: {
    opacity: theme.opacity[50],
  },
  checkRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    // No inset: the checkbox sits on the heading's and the hint's rail.
    paddingVertical: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  facts: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  factsDanger: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
  },
  factsWarn: {
    color: theme.colors.statusWarning,
    fontSize: theme.fontSize.sm,
  },
  factsRun: {
    color: theme.colors.statusRunning,
    fontSize: theme.fontSize.sm,
  },
  factsOk: {
    color: theme.colors.statusSuccess,
    fontSize: theme.fontSize.sm,
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  // Buttons keep their own width, so the confirm's label stays on one line on a phone.
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: theme.spacing[2],
    marginTop: theme.spacing[4],
  },
}));
