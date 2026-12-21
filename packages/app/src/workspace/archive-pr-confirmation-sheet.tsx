import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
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
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set());

  const requestId = request?.id ?? null;
  useEffect(() => {
    setTicked(new Set());
  }, [requestId]);

  const toggle = useCallback((number: number) => {
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
  }, []);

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
    <AdaptiveModalSheet header={header} visible onClose={cancel} testID="archive-pr-confirmation">
      {request.reasons.map((reason) => (
        <Text key={reason} style={styles.reason}>
          {reason}
        </Text>
      ))}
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
        <Button
          variant="secondary"
          style={FLEX_1_STYLE}
          onPress={cancel}
          testID="archive-pr-confirmation-cancel"
        >
          {t("workspace.git.actions.archiveWarning.cancel")}
        </Button>
        <Button
          variant="destructive"
          style={FLEX_1_STYLE}
          onPress={confirm}
          testID="archive-pr-confirmation-confirm"
        >
          {archiveConfirmLabel(tickedCount, forge, t)}
        </Button>
      </View>
    </AdaptiveModalSheet>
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
        style={styles.checkRow}
        testID={`archive-pr-confirmation-pr-${pr.number}`}
      >
        <View style={styles.rowText}>
          <Text style={disabled ? styles.rowTitleDisabled : styles.rowTitle} numberOfLines={1}>
            {pr.title ? `${ref} ${pr.title}` : ref}
          </Text>
          {facts ? (
            <Text style={styles.rowFacts} numberOfLines={1}>
              {facts}
            </Text>
          ) : null}
        </View>
      </CheckboxRow>
      <Button
        variant="outline"
        size="sm"
        onPress={handleOpen}
        testID={`archive-pr-confirmation-open-${pr.number}`}
      >
        {t("workspace.git.actions.archiveWarning.openPr")}
      </Button>
    </View>
  );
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
  checkRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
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
  rowTitleDisabled: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  rowFacts: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    marginTop: theme.spacing[4],
  },
}));

const FLEX_1_STYLE = { flex: 1 };
