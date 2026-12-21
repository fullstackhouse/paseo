import { showActionToast } from "@/components/action-toast";
import type { ToastApi } from "@/components/toast-host";
import { getForgePresentation } from "@/git/forge";
import { i18n } from "@/i18n/i18next";
import { partitionSummaryItems } from "@/panels/overview/model";
import { workspaceSummaryStore } from "@/plugins/workspace-summary/store";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { selectWorkspace } from "@/stores/session-store-hooks/selectors";
import { createRecentSends } from "@/utils/recent-sends";
import {
  buildCloseAndArchiveMessage,
  changeRequestContext,
  latestDoneCardAgentId,
  pickCloseAgentId,
  readArchiveOpenPullRequests,
  type ArchiveCloseBlock,
  type ArchiveOpenPullRequest,
} from "@/workspace/archive-open-pr";
import { isAgentTurnActive } from "@/workspace/archive-impact";
import { isWorkspaceListed, type WorkspaceArchiveTarget } from "@/workspace/workspace-archive";

// SPEC-015 A4: what the archive confirmation needs from the app's state, and the message that has
// a workspace's agent close its ticked PRs and archive. Single and bulk archive share it.

/** The workspace's key in an archive confirmation: `serverId:workspaceId`. */
export function archiveGroupKey(target: WorkspaceArchiveTarget): string {
  return `${target.serverId}:${target.workspaceId}`;
}

/**
 * Every open PR Overview lists for the workspace, read when Archive is pressed so every Archive
 * button sees the same. A plugin's list (paseo-prs) wins, as in Overview; the host's branch PR
 * counts only without one.
 */
export function readWorkspaceOpenPullRequests(
  target: WorkspaceArchiveTarget,
): ArchiveOpenPullRequest[] {
  const workspace = selectWorkspace(
    useSessionStore.getState(),
    target.serverId,
    target.workspaceId,
  );
  const items = workspaceSummaryStore.forWorkspace(target.serverId, target.workspaceId);
  const { pullRequests } = partitionSummaryItems(items);
  return readArchiveOpenPullRequests({
    status: workspace?.githubRuntime?.pullRequest,
    forge: workspace?.forge,
    plugin: pullRequests?.pullRequests ?? null,
    t: (key, options) => i18n.t(key, options),
  });
}

/** The agent to close the workspace's PRs, or null when it has none (`pickCloseAgentId`). */
export function findCloseAgentId(target: WorkspaceArchiveTarget): string | null {
  const session = useSessionStore.getState().sessions[target.serverId];
  if (!session) return null;
  return pickCloseAgentId({
    agents: session.agents.values(),
    workspaceId: target.workspaceId,
    doneAgentId: latestDoneCardAgentId(workspaceSummaryStore.getSnapshot(), target),
  });
}

/** Why the workspace's PRs can't be ticked, or null when its agent can close them. */
export function readCloseBlock(target: WorkspaceArchiveTarget): ArchiveCloseBlock | null {
  if (findCloseAgentId(target) === null) return "noAgent";
  // COMPAT(nonAgentMessageQueue): added in v0.18.2, remove after 2027-06-01 once daemon floor >=
  // v0.18.2. The close waits behind a running turn, which older hosts can't queue: update first.
  const features = useSessionStore.getState().sessions[target.serverId]?.serverInfo?.features;
  if (features?.nonAgentMessageQueue !== true) return "updateHost";
  return null;
}

/**
 * The close request is still in hand while the agent's turn runs (it may be the one that took the
 * message, or the one it waits behind) and the workspace is still listed: pressing Archive again
 * then would send it twice.
 */
function isCloseInHand(workspace: WorkspaceArchiveTarget, agentId: string): boolean {
  if (!isWorkspaceListed(workspace)) return false;
  const agent = useSessionStore.getState().sessions[workspace.serverId]?.agents.get(agentId);
  return agent !== undefined && !agent.archivedAt && isAgentTurnActive(agent);
}

// The agent takes a while to close and archive, and Archive stays pressable meanwhile: a second
// press within this window, or while the agent's turn still runs, would send the request twice.
const REPEAT_CLOSE_WINDOW_MS = 60_000;
const recentCloses = createRecentSends(REPEAT_CLOSE_WINDOW_MS);

/** Forgets the close requests sent, so a test starts from none. */
export function resetArchiveCloseRequests(): void {
  recentCloses.clear();
}

/** How a close request went, for the caller to report. */
export type CloseRequestOutcome =
  | { kind: "sent"; agentId: string }
  | { kind: "alreadySent" }
  | { kind: "failed"; message: string };

/**
 * Sends the workspace's agent the message to close `pullRequests`, then archive the workspace
 * itself, `force` only when the owner saw warnings. The app archives nothing. Shows nothing: the
 * caller reports the outcome (`askAgentToCloseAndArchive` for one workspace, bulk archive once for
 * the whole selection).
 */
export async function sendCloseRequest(input: {
  workspace: WorkspaceArchiveTarget;
  pullRequests: readonly ArchiveOpenPullRequest[];
  force: boolean;
}): Promise<CloseRequestOutcome> {
  const { workspace, pullRequests, force } = input;
  const forge = pullRequests[0]?.forge ?? "github";
  const sendKey = archiveGroupKey(workspace);
  if (recentCloses.isRecent(sendKey)) return { kind: "alreadySent" };
  const client = getHostRuntimeStore().getClient(workspace.serverId);
  if (!client) {
    return { kind: "failed", message: i18n.t("sidebar.workspace.toasts.hostDisconnected") };
  }
  // Picked again now: the agent may have been archived while the sheet was open.
  const agentId = findCloseAgentId(workspace);
  if (!agentId) {
    return {
      kind: "failed",
      message: i18n.t("workspace.git.actions.archiveWarning.noAgentToClose", {
        count: pullRequests.length,
        forge: getForgePresentation(forge).brandLabel,
      }),
    };
  }
  const message = buildCloseAndArchiveMessage({
    pullRequests,
    workspaceId: workspace.workspaceId,
    force,
  });
  recentCloses.mark(sendKey, () => isCloseInHand(workspace, agentId));
  try {
    // Queued: a running turn finishes first instead of being interrupted.
    await client.sendAgentMessage(agentId, message, { activeTurnBehavior: "queue" });
  } catch (error) {
    recentCloses.forget(sendKey);
    return {
      kind: "failed",
      message:
        error instanceof Error ? error.message : i18n.t("sidebar.workspace.toasts.archiveFailed"),
    };
  }
  return { kind: "sent", agentId };
}

/** `sendCloseRequest` for one workspace, with its outcome on `toast`. */
export async function askAgentToCloseAndArchive(input: {
  workspace: WorkspaceArchiveTarget;
  pullRequests: readonly ArchiveOpenPullRequest[];
  force: boolean;
  toast: ToastApi;
}): Promise<void> {
  const { workspace, pullRequests, toast } = input;
  const context = changeRequestContext(pullRequests[0]?.forge ?? "github");
  const outcome = await sendCloseRequest(input);
  if (outcome.kind === "alreadySent") {
    toast.show(i18n.t("workspace.git.actions.archiveWarning.closeAlreadySent", { context }));
    return;
  }
  if (outcome.kind === "failed") {
    toast.error(outcome.message);
    return;
  }
  const { agentId } = outcome;
  // "Your agent is closing the PR, then archiving this workspace", with a button to that agent.
  showActionToast(
    toast,
    {
      message: i18n.t("workspace.git.actions.archiveWarning.closeSent", {
        count: pullRequests.length,
        context,
      }),
      actionLabel: i18n.t("panels.overview.openAgent"),
      onAction: () =>
        navigateToWorkspace({
          serverId: workspace.serverId,
          workspaceId: workspace.workspaceId,
          target: { kind: "agent", agentId },
        }),
      actionTestID: "archive-pr-close-sent-open-agent",
    },
    { variant: "success", testID: "archive-pr-close-sent" },
  );
}
