import { pickDeliveryAgentId, type DeliveryAgentCandidate } from "@/git/delivery-agent";
import { getForgePresentation, type Forge } from "@/git/forge";
import { selectPrHintFromStatus, type PrHint } from "@/git/pr-hint";
import { isPullRequestOpen, pullRequestFacts } from "@/panels/overview/model";
import type { WorkspaceSummaryItem } from "@/plugins/workspace-summary/store";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { normalizeWorkspaceOpaqueId } from "@/utils/workspace-identity";

// SPEC-015 A4: archive's confirmation lists the workspace's open PR, and the workspace's agent
// closes the ticked ones, then archives.

type Translate = (key: string, options?: Record<string, unknown>) => string;

type PullRequestStatus = NonNullable<WorkspaceDescriptor["githubRuntime"]>["pullRequest"];

/** An open PR the archive confirmation lists. */
export interface ArchiveOpenPullRequest extends Pick<
  PrHint,
  "number" | "url" | "forge" | "checksStatus" | "reviewDecision"
> {
  title: string | null;
  isDraft: boolean;
}

/** The workspace's branch PR when it is open, else null. */
export function readArchiveOpenPullRequest(
  status: PullRequestStatus | null | undefined,
  forge: string | null | undefined,
): ArchiveOpenPullRequest | null {
  // The open check is Overview's, so the sheet and the Archive row's line agree on "OPEN".
  if (!status || !isPullRequestOpen(status)) return null;
  const hint = selectPrHintFromStatus(status, forge);
  if (!hint) return null;
  return {
    number: hint.number,
    url: hint.url,
    forge: hint.forge,
    checksStatus: hint.checksStatus,
    reviewDecision: hint.reviewDecision,
    title: status.title.trim() || null,
    isDraft: status.isDraft === true,
  };
}

/** The row's facts: "Draft · Checks failing", the words Overview's Pull requests uses. */
export function archivePullRequestFacts(pr: ArchiveOpenPullRequest, t: Translate): string {
  const draft = pr.isDraft ? t("panels.overview.prState.draft") : "";
  return [draft, pullRequestFacts({ ...pr, isMerged: false }, t)].filter(Boolean).join(" · ");
}

/** The forge's change-request vocabulary: `#318` and "PR", or `!7` and "MR" on GitLab. */
export function changeRequestContext(forge: Forge): "mr" | undefined {
  return getForgePresentation(forge).changeRequestContext;
}

/** `#318` on GitHub, `!7` on GitLab. */
export function archivePullRequestRef(
  pr: Pick<ArchiveOpenPullRequest, "number" | "forge">,
): string {
  return `${getForgePresentation(pr.forge).numberPrefix}${pr.number}`;
}

/** "Archive" with nothing ticked; "Close 2 PRs, then archive" with PRs ticked. */
export function archiveConfirmLabel(tickedCount: number, forge: Forge, t: Translate): string {
  if (tickedCount === 0) return t("workspace.git.actions.archiveWarning.confirm");
  return t("workspace.git.actions.archiveWarning.closeThenArchive", {
    count: tickedCount,
    context: changeRequestContext(forge),
  });
}

/** The line under the PR list: what the confirm button does, or why nothing can be ticked. */
export function archivePullRequestsHint(
  input: { canClose: boolean; tickedCount: number; prCount: number; forge: Forge },
  t: Translate,
): string {
  if (!input.canClose) {
    return t("workspace.git.actions.archiveWarning.noAgentToClose", {
      count: input.prCount,
      forge: getForgePresentation(input.forge).brandLabel,
    });
  }
  if (input.tickedCount === 0) {
    return t("workspace.git.actions.archiveWarning.tickToClose", {
      context: changeRequestContext(input.forge),
    });
  }
  return t("workspace.git.actions.archiveWarning.agentCloses", { count: input.tickedCount });
}

/**
 * The message the workspace's agent gets for "Close N PRs, then archive". English, like the app's
 * other agent prompts: it is read by the agent. `force` only when the owner saw warnings; without
 * them the host's own check still blocks an archive that would lose something new. gh closes by
 * URL: by number it resolves against gh's default repo, the upstream in a fork clone.
 */
export function buildCloseAndArchiveMessage(input: {
  pullRequests: readonly Pick<ArchiveOpenPullRequest, "number" | "url" | "forge">[];
  workspaceId: string;
  force: boolean;
}): string {
  const closes = input.pullRequests.map((pr) => {
    const name = `${getForgePresentation(pr.forge).changeRequestAbbrev} ${archivePullRequestRef(pr)}`;
    return pr.forge === "github"
      ? `Close ${name} (${pr.url}) with \`gh pr close ${pr.url}\`.`
      : `Close ${name} (${pr.url}).`;
  });
  const archive = input.force
    ? `Then archive this workspace with the \`archive_workspace\` tool, workspaceId \`${input.workspaceId}\`, force: true — the owner confirmed the archive and its warnings.`
    : `Then archive this workspace with the \`archive_workspace\` tool, workspaceId \`${input.workspaceId}\`, without force. If the archive is blocked, report its warnings in your status and don't retry with force.`;
  return [
    ...closes,
    "Keep the branch and add no comment.",
    archive,
    "If you can't close a PR, say so in your status and don't archive.",
  ].join(" ");
}

/** The agent whose status card in this workspace said Done most recently, if any. */
export function latestDoneCardAgentId(
  items: readonly WorkspaceSummaryItem[],
  target: { serverId: string; workspaceId: string },
): string | null {
  const workspaceId = normalizeWorkspaceOpaqueId(target.workspaceId);
  let latest: { agentId: string; updatedAt: number } | null = null;
  for (const item of items) {
    if (item.serverId !== target.serverId) continue;
    if (normalizeWorkspaceOpaqueId(item.workspaceId) !== workspaceId) continue;
    for (const card of item.cards ?? []) {
      if (card.state !== "done") continue;
      if (!latest || card.updatedAt > latest.updatedAt) latest = card;
    }
  }
  return latest?.agentId ?? null;
}

/**
 * The agent that closes the PRs: the one whose status card said Done, else the workspace's most
 * recently active root agent. Null when the workspace has no agent.
 */
export function pickCloseAgentId(input: {
  agents: Iterable<DeliveryAgentCandidate>;
  workspaceId: string;
  doneAgentId: string | null;
}): string | null {
  return pickDeliveryAgentId({
    agents: input.agents,
    workspaceId: input.workspaceId,
    focusedAgentId: input.doneAgentId,
  });
}
