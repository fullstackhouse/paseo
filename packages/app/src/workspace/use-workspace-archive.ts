import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { WorkspaceArchiveWarning } from "@getpaseo/protocol/messages";
import type { ToastApi } from "@/components/toast-host";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useToast } from "@/contexts/toast-context";
import {
  buildWorktreeArchiveRiskReasons,
  confirmRiskyWorktreeArchive,
  createWorktreeArchiveWarningLabels,
  readWorktreeArchiveRisk,
  type WorktreeArchiveRisk,
  type WorktreeArchiveWarningLabels,
} from "@/git/worktree-archive-warning";
import { getForgePresentation } from "@/git/forge";
import { i18n } from "@/i18n/i18next";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { workspaceSummaryStore } from "@/plugins/workspace-summary/store";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { selectWorkspace } from "@/stores/session-store-hooks/selectors";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { getCurrentWorkspaceArchiveImpact } from "@/workspace/archive-impact";
import {
  buildCloseAndArchiveMessage,
  changeRequestContext,
  latestDoneCardAgentId,
  pickCloseAgentId,
  readArchiveOpenPullRequest,
  type ArchiveOpenPullRequest,
} from "@/workspace/archive-open-pr";
import { requestArchivePrConfirmation } from "@/workspace/archive-pr-confirmation";
import { presentArchiveCloseSent } from "@/workspace/archive-pr-confirmation-sheet";
import {
  archiveWorkspaceWithUndo,
  presentWorkspaceDirectoryLeftBehindNotice,
  supportsWorkspaceArchiveUndo,
  type UndoableWorkspaceArchiveClient,
} from "@/workspace/archive-undo";
import { parseWorkspaceRef } from "@/workspace/ref";
import {
  confirmWorkspaceArchiveWarnings,
  describeWorkspaceArchiveWarning,
  inspectWorkspaceArchiveWarnings,
  supportsWorkspaceArchiveWarnings,
} from "@/workspace/archive-warnings";
import {
  archiveWorkspaceOptimistically,
  isWorkspaceArchiveAttemptPending,
  isWorkspaceArchiveIndicatorVisible,
  runWorkspaceArchiveAttempt,
  subscribeWorkspaceArchiveAttempts,
  WorkspaceArchiveBlockedError,
  type WorkspaceArchiveConfirmContext,
  type WorkspaceArchiveTarget,
  onDirectoryLeftBehindLater,
} from "@/workspace/workspace-archive";

function purgeArchivedWorkspaceState(input: { serverId: string; workspaceId: string }): void {
  const workspaceKey = buildWorkspaceTabPersistenceKey(input);
  if (workspaceKey) {
    useWorkspaceLayoutStore.getState().purgeWorkspace(workspaceKey);
  }
}

export interface ArchiveWorkspaceInput {
  serverId: string;
  workspaceId: string;
  workspaceKind: WorkspaceDescriptor["workspaceKind"];
  workspaceDirectory: string;
  name: string;
  /** Labels the warning's line counts. Whether to warn comes from the host's git state. */
  diffStat?: { additions: number; deletions: number } | null;
  pullRequest?: WorktreeArchiveRisk["pullRequest"];
  warningLabels?: WorktreeArchiveWarningLabels;
  /** Runs once the archive starts, with the workspace being archived. */
  onArchiveStarted: (workspace: WorkspaceArchiveTarget) => void;
  onSetHiding?: (hiding: boolean) => void;
}

export interface WorkspaceArchiveController {
  archive: () => void;
  /** True from the press until the archive starts or you cancel it, wherever it was pressed. */
  isConfirming: boolean;
  /** True only after a brief delay while waiting on the host's pre-archive check. */
  isShowingArchiveIndicator: boolean;
}

/** One press of Archive, with everything the archive needs from the screen that pressed it. */
interface WorkspaceArchiveRequest extends Omit<ArchiveWorkspaceInput, "warningLabels"> {
  warningLabels: WorktreeArchiveWarningLabels;
  toast: ToastApi;
}

type ConfirmArchive = (
  context: WorkspaceArchiveConfirmContext,
) => Promise<{ force: boolean } | null>;

function reportArchiveError(request: WorkspaceArchiveRequest, error: unknown): void {
  request.toast.error(
    error instanceof Error ? error.message : i18n.t("sidebar.workspace.toasts.archiveFailed"),
  );
}

/** The workspace's open branch PR, read when the archive asks, so every Archive button sees it. */
function readOpenPullRequest(request: WorkspaceArchiveRequest): ArchiveOpenPullRequest | null {
  const workspace = selectWorkspace(
    useSessionStore.getState(),
    request.serverId,
    request.workspaceId,
  );
  return readArchiveOpenPullRequest(workspace?.githubRuntime?.pullRequest, workspace?.forge);
}

/** The agent to close the workspace's PRs, or null when it has none (`pickCloseAgentId`). */
function findCloseAgentId(request: WorkspaceArchiveRequest): string | null {
  const session = useSessionStore.getState().sessions[request.serverId];
  if (!session) return null;
  return pickCloseAgentId({
    agents: session.agents.values(),
    workspaceId: request.workspaceId,
    doneAgentId: latestDoneCardAgentId(workspaceSummaryStore.getSnapshot(), request),
  });
}

/**
 * SPEC-015 A4: the other warnings, then the open PR with a checkbox. Nothing ticked archives with
 * `force`, as the plain confirmation does. Ticked PRs go to the workspace's agent, which closes
 * them and archives itself, so this resolves null and archives nothing.
 */
async function confirmWithOpenPullRequest(
  request: WorkspaceArchiveRequest,
  input: { reasons: readonly string[]; pullRequest: ArchiveOpenPullRequest; force: boolean },
  context: WorkspaceArchiveConfirmContext,
): Promise<{ force: boolean } | null> {
  context.onAwaitingConfirmation();
  const decision = await requestArchivePrConfirmation({
    workspaceName: request.name,
    reasons: input.reasons,
    pullRequests: [input.pullRequest],
    canClose: findCloseAgentId(request) !== null,
  });
  if (decision.kind === "cancel") return null;
  if (decision.kind === "archive") return { force: input.force };
  await askAgentToCloseAndArchive(request, decision.pullRequests, input.force);
  return null;
}

// The agent takes a while to close and archive, and Archive stays pressable meanwhile: a second
// press within this window would send the same request twice.
const REPEAT_CLOSE_WINDOW_MS = 60_000;
const lastCloseSentAt = new Map<string, number>();

/** Forgets the close requests sent, so a test starts from none. */
export function resetArchiveCloseRequests(): void {
  lastCloseSentAt.clear();
}

async function askAgentToCloseAndArchive(
  request: WorkspaceArchiveRequest,
  pullRequests: readonly ArchiveOpenPullRequest[],
  force: boolean,
): Promise<void> {
  const context = changeRequestContext(pullRequests[0]?.forge ?? "github");
  const sendKey = `${request.serverId}:${request.workspaceId}`;
  const lastSentAt = lastCloseSentAt.get(sendKey);
  if (lastSentAt !== undefined && Date.now() - lastSentAt < REPEAT_CLOSE_WINDOW_MS) {
    request.toast.show(
      i18n.t("workspace.git.actions.archiveWarning.closeAlreadySent", { context }),
    );
    return;
  }
  const client = getHostRuntimeStore().getClient(request.serverId);
  if (!client) {
    request.toast.error(i18n.t("sidebar.workspace.toasts.hostDisconnected"));
    return;
  }
  // Picked again now: the agent may have been archived while the sheet was open.
  const agentId = findCloseAgentId(request);
  if (!agentId) {
    request.toast.error(
      i18n.t("workspace.git.actions.archiveWarning.noAgentToClose", {
        count: pullRequests.length,
        forge: getForgePresentation(pullRequests[0]?.forge ?? "github").brandLabel,
      }),
    );
    return;
  }
  const message = buildCloseAndArchiveMessage({
    pullRequests,
    workspaceId: request.workspaceId,
    force,
  });
  lastCloseSentAt.set(sendKey, Date.now());
  try {
    // Queued: a running turn finishes first instead of being interrupted.
    await client.sendAgentMessage(agentId, message, { activeTurnBehavior: "queue" });
  } catch (error) {
    lastCloseSentAt.delete(sendKey);
    reportArchiveError(request, error);
    return;
  }
  presentArchiveCloseSent(request.toast, {
    message: i18n.t("workspace.git.actions.archiveWarning.closeSent", {
      count: pullRequests.length,
      context,
    }),
    actionLabel: i18n.t("panels.overview.openAgent"),
    onAction: () =>
      navigateToWorkspace({
        serverId: request.serverId,
        workspaceId: request.workspaceId,
        target: { kind: "agent", agentId },
      }),
  });
}

/** Lists the host's warnings, plus an open PR. Confirming archives anyway, with `force`. */
async function confirmHostWarnings(
  request: WorkspaceArchiveRequest,
  warnings: readonly WorkspaceArchiveWarning[],
  context: WorkspaceArchiveConfirmContext,
): Promise<{ force: boolean } | null> {
  const reasons = warnings.map(describeWorkspaceArchiveWarning);
  const openPullRequest = readOpenPullRequest(request);
  if (openPullRequest) {
    return confirmWithOpenPullRequest(
      request,
      { reasons, pullRequest: openPullRequest, force: warnings.length > 0 },
      context,
    );
  }
  // FSH: the host does not know about the PR, so the app adds it to the list.
  if (request.pullRequest?.state === "open") {
    reasons.push(request.warningLabels.openPullRequest(request.pullRequest));
  }
  if (reasons.length === 0) {
    return { force: false };
  }
  const confirmed = await confirmWorkspaceArchiveWarnings(
    {
      totalCount: 1,
      workspaces: [{ workspaceName: request.name, reasons }],
    },
    { onPromptOpen: context.onAwaitingConfirmation },
  );
  if (!confirmed) {
    return null;
  }
  return { force: warnings.length > 0 };
}

/** Asks the host what archiving would lose, then lists it. */
async function inspectAndConfirm(
  request: WorkspaceArchiveRequest,
  context: WorkspaceArchiveConfirmContext,
): Promise<{ force: boolean } | null> {
  const client = getHostRuntimeStore().getClient(request.serverId);
  if (!client) {
    request.toast.error(i18n.t("sidebar.workspace.toasts.hostDisconnected"));
    return null;
  }
  let warnings: WorkspaceArchiveWarning[];
  try {
    const warningsByWorkspaceId = await inspectWorkspaceArchiveWarnings(client, [
      request.workspaceId,
    ]);
    warnings = warningsByWorkspaceId.get(request.workspaceId) ?? [];
  } catch (error) {
    reportArchiveError(request, error);
    return null;
  }
  return confirmHostWarnings(request, warnings, context);
}

/**
 * COMPAT(workspaceArchiveWarnings): hosts before v0.22.0 do not check archives. The app reads the
 * worktree's git status and the running agents itself, and forces only a dirty worktree.
 * Remove after 2027-06-15.
 */
async function confirmWithClientChecks(
  request: WorkspaceArchiveRequest,
  context: WorkspaceArchiveConfirmContext,
): Promise<{ force: boolean } | null> {
  const { runningAgentCount } = getCurrentWorkspaceArchiveImpact(request);
  const openPullRequest = readOpenPullRequest(request);
  if (request.workspaceKind !== "worktree") {
    if (openPullRequest) {
      const reasons = buildWorktreeArchiveRiskReasons({ runningAgentCount }, request.warningLabels);
      return confirmWithOpenPullRequest(
        request,
        { reasons, pullRequest: openPullRequest, force: false },
        context,
      );
    }
    if (runningAgentCount === 0 && request.pullRequest?.state !== "open") {
      return { force: false };
    }
    const confirmed = await confirmRiskyWorktreeArchive(
      { workspaceName: request.name, runningAgentCount, pullRequest: request.pullRequest },
      request.warningLabels,
      { onPromptOpen: context.onAwaitingConfirmation },
    );
    return confirmed ? { force: false } : null;
  }
  const client = getHostRuntimeStore().getClient(request.serverId);
  if (!client) {
    request.toast.error(i18n.t("sidebar.workspace.toasts.hostDisconnected"));
    return null;
  }
  const risk = await readWorktreeArchiveRisk(client, request.workspaceDirectory).catch(
    (error: unknown) => {
      reportArchiveError(request, error);
      return null;
    },
  );
  if (!risk) {
    return null;
  }
  if (openPullRequest) {
    const reasons = buildWorktreeArchiveRiskReasons(
      {
        diffStat: request.diffStat,
        ...risk,
        ...(runningAgentCount > 0 ? { runningAgentCount } : {}),
      },
      request.warningLabels,
    );
    return confirmWithOpenPullRequest(
      request,
      { reasons, pullRequest: openPullRequest, force: risk.isDirty === true },
      context,
    );
  }
  const confirmed = await confirmRiskyWorktreeArchive(
    {
      workspaceName: request.name,
      diffStat: request.diffStat,
      pullRequest: request.pullRequest,
      ...risk,
      ...(runningAgentCount > 0 ? { runningAgentCount } : {}),
    },
    request.warningLabels,
    { onPromptOpen: context.onAwaitingConfirmation },
  );
  return confirmed ? { force: risk.isDirty === true } : null;
}

function startWorkspaceArchive(request: WorkspaceArchiveRequest, confirm: ConfirmArchive): void {
  void runWorkspaceArchiveAttempt({
    workspace: { serverId: request.serverId, workspaceId: request.workspaceId },
    confirm,
    archive: (options) => archiveWorkspaceRecord(request, options),
  });
}

/**
 * Archives the workspace on its host, with an Undo toast where the host supports it. No confirm:
 * callers that need the host's warnings ask first. A host that finds a new risk rejects with
 * `WorkspaceArchiveBlockedError`.
 */
export async function archiveWorkspaceOnHost(input: {
  client: UndoableWorkspaceArchiveClient;
  workspace: WorkspaceArchiveTarget;
  toast: ToastApi;
  force?: boolean;
}): Promise<void> {
  const { client, workspace, toast, force } = input;
  if (supportsWorkspaceArchiveUndo(workspace.serverId)) {
    await archiveWorkspaceWithUndo({
      client,
      workspace,
      force,
      toast,
      onArchiveCommitted: () => purgeArchivedWorkspaceState(workspace),
    });
    return;
  }
  // COMPAT(workspaceArchiveUndo): hosts before v0.15.3 cannot undo; remove after 2027-05-06.
  const outcome = await archiveWorkspaceOptimistically({ client, workspace, force });
  if (outcome.status === "archived" && outcome.directoryLeftBehind) {
    presentWorkspaceDirectoryLeftBehindNotice(toast, outcome.directoryLeftBehind);
  }
  onDirectoryLeftBehindLater(outcome, (directory) =>
    presentWorkspaceDirectoryLeftBehindNotice(toast, directory),
  );
  purgeArchivedWorkspaceState(workspace);
}

async function archiveWorkspaceRecord(
  request: WorkspaceArchiveRequest,
  options?: { force: boolean },
): Promise<void> {
  const { serverId, workspaceId, toast } = request;
  const client = getHostRuntimeStore().getClient(serverId);
  if (!client) {
    toast.error(i18n.t("sidebar.workspace.toasts.hostDisconnected"));
    return;
  }
  const workspace = { serverId, workspaceId };
  request.onSetHiding?.(true);
  try {
    request.onArchiveStarted(workspace);
    await archiveWorkspaceOnHost({ client, workspace, toast, force: options?.force });
  } catch (error) {
    if (error instanceof WorkspaceArchiveBlockedError) {
      // Something changed on the host after the inspect. The row is back; ask again with the
      // host's new warnings.
      startWorkspaceArchive(request, (context) =>
        confirmHostWarnings(request, error.warnings, context),
      );
      return;
    }
    reportArchiveError(request, error);
  } finally {
    request.onSetHiding?.(false);
  }
}

export function useWorkspaceArchive(
  input: ArchiveWorkspaceInput | null,
): WorkspaceArchiveController {
  const targetRef = input ? parseWorkspaceRef(input) : null;
  const target = input && targetRef ? input : null;
  const serverId = target?.serverId ?? null;
  const workspaceId = target?.workspaceId ?? null;
  const workspaceKind = target?.workspaceKind ?? null;
  const workspaceDirectory = target?.workspaceDirectory ?? null;
  const name = target?.name ?? null;
  const diffStat = target?.diffStat;
  const pullRequest = target?.pullRequest;
  const customWarningLabels = target?.warningLabels;
  const onArchiveStarted = target?.onArchiveStarted ?? null;
  const onSetHiding = target?.onSetHiding;
  const { t } = useTranslation();
  const toast = useToast();
  const warningLabels = useMemo(
    () => customWarningLabels ?? createWorktreeArchiveWarningLabels(t),
    [customWarningLabels, t],
  );
  // The archive starts after the host answers and you confirm. By then you may have opened another
  // workspace, so the redirect reads the selection from the latest render.
  const onArchiveStartedRef = useRef(onArchiveStarted);
  onArchiveStartedRef.current = onArchiveStarted;

  const readIsConfirming = useCallback(
    () => (targetRef ? isWorkspaceArchiveAttemptPending(targetRef) : false),
    [targetRef],
  );
  const isConfirming = useSyncExternalStore(
    subscribeWorkspaceArchiveAttempts,
    readIsConfirming,
    readIsConfirming,
  );
  const readIsShowingArchiveIndicator = useCallback(
    () => (targetRef ? isWorkspaceArchiveIndicatorVisible(targetRef) : false),
    [targetRef],
  );
  const isShowingArchiveIndicator = useSyncExternalStore(
    subscribeWorkspaceArchiveAttempts,
    readIsShowingArchiveIndicator,
    readIsShowingArchiveIndicator,
  );

  const archive = useCallback(() => {
    if (
      serverId === null ||
      workspaceId === null ||
      workspaceKind === null ||
      workspaceDirectory === null ||
      name === null
    ) {
      return;
    }
    const request: WorkspaceArchiveRequest = {
      serverId,
      workspaceId,
      workspaceKind,
      workspaceDirectory,
      name,
      diffStat,
      pullRequest,
      warningLabels,
      toast,
      onArchiveStarted: (workspace) => onArchiveStartedRef.current?.(workspace),
      onSetHiding,
    };
    const confirm: ConfirmArchive = supportsWorkspaceArchiveWarnings(serverId)
      ? (context) => inspectAndConfirm(request, context)
      : (context) => confirmWithClientChecks(request, context);
    startWorkspaceArchive(request, confirm);
  }, [
    diffStat,
    name,
    onSetHiding,
    pullRequest,
    serverId,
    toast,
    warningLabels,
    workspaceDirectory,
    workspaceId,
    workspaceKind,
  ]);

  return {
    archive,
    isConfirming,
    isShowingArchiveIndicator,
  };
}
