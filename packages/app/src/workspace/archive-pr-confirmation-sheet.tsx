import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { pullRequestTone, type PullRequestTone } from "@/panels/overview/model";
import { useTranslation } from "react-i18next";
import { ActionToast } from "@/components/action-toast";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import type { ToastApi } from "@/components/toast-host";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox";
import { openExternalUrl } from "@/utils/open-external-url";
import {
  archiveConfirmLabel,
  archivePullRequestFacts,
  archivePullRequestRef,
  changeRequestContext,
  archivePullRequestsHint,
  type ArchiveOpenPullRequest,
} from "@/workspace/archive-open-pr";
import {
  answerArchivePrConfirmation,
  getArchivePrConfirmation,
  subscribeArchivePrConfirmation,
} from "@/workspace/archive-pr-confirmation";

/**
 * Archive's confirmation when the workspace has an open PR (SPEC-015 A4): the other warnings, then
 * the open PRs as a checklist. `confirmDialog` can't hold checkboxes. Mount once at the app root.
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
  const ticked = ticks.requestId === requestId ? ticks.numbers : NO_TICKS.numbers;

  const toggle = useCallback(
    (number: number) => {
      setTicks((current) => {
        const next = new Set(current.requestId === requestId ? current.numbers : []);
        if (next.has(number)) next.delete(number);
        else next.add(number);
        return { requestId, numbers: next };
      });
    },
    [requestId],
  );

  const cancel = useCallback(() => {
    if (requestId !== null) answerArchivePrConfirmation(requestId, { kind: "cancel" });
  }, [requestId]);

  const confirm = useCallback(() => {
    if (!request) return;
    const toClose = request.canClose
      ? request.pullRequests.filter((pr) => ticked.has(pr.number))
      : [];
    answerArchivePrConfirmation(
      request.id,
      toClose.length > 0 ? { kind: "close", pullRequests: toClose } : { kind: "archive" },
    );
  }, [request, ticked]);

  const workspaceName = request?.workspaceName ?? "";
  const header = useMemo<SheetHeader>(
    () => ({ title: t("workspace.git.actions.archiveWarning.title", { workspaceName }) }),
    [t, workspaceName],
  );

  if (!request) return null;

  const forge = request.pullRequests[0]?.forge ?? "github";
  const context = changeRequestContext(forge);
  const tickedCount = request.canClose
    ? request.pullRequests.filter((pr) => ticked.has(pr.number)).length
    : 0;
  const hint = archivePullRequestsHint(
    {
      canClose: request.canClose,
      tickedCount,
      prCount: request.pullRequests.length,
      forge,
    },
    t,
  );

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
        {request.pullRequests.map((pr) => (
          <PullRequestRow
            key={pr.number}
            pr={pr}
            checked={ticked.has(pr.number)}
            disabled={!request.canClose}
            onToggle={toggle}
          />
        ))}
        <Text style={styles.hint} testID="archive-pr-confirmation-hint">
          {hint}
        </Text>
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

const CLOSE_SENT_TOAST_MS = 6000;

/** "Your agent is closing the PR, then archiving this workspace", with a button to that agent. */
export function presentArchiveCloseSent(
  toast: ToastApi,
  input: { message: string; actionLabel: string; onAction: () => void },
): void {
  const handle = dismissHandle();
  handle.dismiss = toast.show(<CloseSentToast {...input} handle={handle} />, {
    variant: "success",
    layout: "action",
    // Long enough to reach Open agent, like the other action toasts (Undo).
    durationMs: CLOSE_SENT_TOAST_MS,
    testID: "archive-pr-close-sent",
  });
}

/** Filled in once the toast is up, so its button can close it. */
interface DismissHandle {
  dismiss: () => void;
}

function dismissHandle(): DismissHandle {
  return { dismiss: () => {} };
}

function CloseSentToast({
  message,
  actionLabel,
  onAction,
  handle,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
  handle: DismissHandle;
}) {
  const press = useCallback(() => {
    handle.dismiss();
    onAction();
  }, [handle, onAction]);
  return (
    <ActionToast
      message={message}
      actionLabel={actionLabel}
      onAction={press}
      actionTestID="archive-pr-close-sent-open-agent"
    />
  );
}

function PullRequestRow({
  pr,
  checked,
  disabled,
  onToggle,
}: {
  pr: ArchiveOpenPullRequest;
  checked: boolean;
  disabled: boolean;
  onToggle: (number: number) => void;
}) {
  const { t } = useTranslation();
  const handleToggle = useCallback(() => onToggle(pr.number), [onToggle, pr.number]);
  // Open keeps the dialog: the owner looks at the PR, then decides.
  const handleOpen = useCallback(() => {
    void openExternalUrl(pr.url);
  }, [pr.url]);
  const facts = archivePullRequestFacts(pr, t);
  const tone = pullRequestTone({ ...pr, isMerged: false });
  const ref = archivePullRequestRef(pr);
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
  numbers: ReadonlySet<number>;
}

const NO_TICKS: Ticks = { requestId: null, numbers: new Set() };

// The content is a few lines and one row; the second point holds a long list of warnings.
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
