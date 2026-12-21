import type { PluginWorkspacePullRequest } from "@getpaseo/plugin/client";
import { pickDeliveryAgentId, type DeliveryAgentCandidate } from "@/git/delivery-agent";
import { getForgePresentation, normalizeForge, type Forge } from "@/git/forge";
import { selectPrHintFromStatus } from "@/git/pr-hint";
import {
  isPullRequestOpen,
  pluginPullRequestTone,
  pullRequestFacts,
  pullRequestTone,
  type PullRequestTone,
} from "@/panels/overview/model";
import type { WorkspaceSummaryItem } from "@/plugins/workspace-summary/store";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { normalizeWorkspaceOpaqueId } from "@/utils/workspace-identity";

// SPEC-015 A4: archive's confirmation lists the workspace's open PRs, and the workspace's agent
// closes the ticked ones, then archives.

type Translate = (key: string, options?: Record<string, unknown>) => string;

type PullRequestStatus = NonNullable<WorkspaceDescriptor["githubRuntime"]>["pullRequest"];

/** An open PR the archive confirmation lists, with its row as Overview's Pull requests shows it. */
export interface ArchiveOpenPullRequest {
  /** The PR's URL: unique across repositories, where numbers aren't. */
  key: string;
  number: number;
  url: string;
  forge: Forge;
  /** `#319`, `!7` on GitLab, or `paseo-prs#58` for a PR in another repository. */
  ref: string;
  title: string | null;
  facts: string;
  tone: PullRequestTone;
}

/**
 * Every open PR Overview lists for the workspace (SPEC-015 A4-s3). As in `derivePullRequests`, a
 * plugin's list (paseo-prs: the branch's PRs, their stack, linked PRs) wins over the host's one
 * branch PR: its open and draft rows in its order, and an empty list says there are none. The
 * branch PR the host reports counts only when no plugin lists PRs.
 */
export function readArchiveOpenPullRequests(input: {
  status: PullRequestStatus | null | undefined;
  forge: string | null | undefined;
  plugin: readonly PluginWorkspacePullRequest[] | null;
  t: Translate;
}): ArchiveOpenPullRequest[] {
  const forge = normalizeForge(input.forge);
  if (input.plugin === null) {
    const host = readHostPullRequest(input.status, forge, input.t);
    return host ? [host] : [];
  }
  const prefix = getForgePresentation(forge).numberPrefix;
  const rows: ArchiveOpenPullRequest[] = [];
  for (const pr of input.plugin) {
    if (pr.state !== "open" && pr.state !== "draft") continue;
    rows.push({
      key: pr.url,
      number: pr.number,
      url: pr.url,
      forge,
      ref: `${pr.repo ?? ""}${prefix}${pr.number}`,
      title: pr.title.trim() || null,
      facts: pr.facts ?? input.t(`panels.overview.prState.${pr.state}`),
      tone: pluginPullRequestTone(pr.tone),
    });
  }
  return rows;
}

/** The workspace's branch PR when it is open, else null. */
function readHostPullRequest(
  status: PullRequestStatus | null | undefined,
  forge: Forge,
  t: Translate,
): ArchiveOpenPullRequest | null {
  // The open check is Overview's, so the sheet and the Archive row's line agree on "OPEN".
  if (!status || !isPullRequestOpen(status)) return null;
  const hint = selectPrHintFromStatus(status, forge);
  if (!hint) return null;
  const facts = { ...hint, isMerged: false };
  const draft = status.isDraft === true ? t("panels.overview.prState.draft") : "";
  return {
    key: hint.url,
    number: hint.number,
    url: hint.url,
    forge: hint.forge,
    ref: archivePullRequestRef(hint),
    title: status.title.trim() || null,
    facts: [draft, pullRequestFacts(facts, t)].filter(Boolean).join(" · "),
    tone: pullRequestTone(facts),
  };
}

/** The forge's change-request vocabulary: `#318` and "PR", or `!7` and "MR" on GitLab. */
export function changeRequestContext(forge: Forge): "mr" | undefined {
  return getForgePresentation(forge).changeRequestContext;
}

/** `#318` on GitHub, `!7` on GitLab. */
export function archivePullRequestRef(pr: { number: number; forge: Forge }): string {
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

/** Why a workspace's PRs can't be ticked: no agent to close them, or a host too old to queue. */
export type ArchiveCloseBlock = "noAgent" | "updateHost";

/** The line under a workspace's PRs that can't be ticked, saying why and what to do instead. */
export function archiveCloseBlockLine(
  input: { block: ArchiveCloseBlock; prCount: number; forge: Forge },
  t: Translate,
): string {
  if (input.block === "updateHost") {
    return t("workspace.git.actions.archiveWarning.updateHostToClose", {
      context: changeRequestContext(input.forge),
    });
  }
  return t("workspace.git.actions.archiveWarning.noAgentToClose", {
    count: input.prCount,
    forge: getForgePresentation(input.forge).brandLabel,
  });
}

/** The line under the PR list: what ticking does, then what confirming does. */
export function archivePullRequestsHint(
  input: { tickedCount: number; forge: Forge },
  t: Translate,
): string {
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
  pullRequests: readonly Pick<ArchiveOpenPullRequest, "ref" | "url" | "forge">[];
  workspaceId: string;
  force: boolean;
}): string {
  const closes = input.pullRequests.map((pr) => {
    const name = `${getForgePresentation(pr.forge).changeRequestAbbrev} ${pr.ref}`;
    return pr.forge === "github"
      ? `Close ${name} (${pr.url}) with \`gh pr close ${pr.url}\`.`
      : `Close ${name} (${pr.url}).`;
  });
  const archive = input.force
    ? `Once all of them are closed, archive this workspace with the \`archive_workspace\` tool, workspaceId \`${input.workspaceId}\`, force: true — the owner confirmed the archive and its warnings.`
    : `Once all of them are closed, archive this workspace with the \`archive_workspace\` tool, workspaceId \`${input.workspaceId}\`, without force. If the archive is blocked, report its warnings in your status and don't retry with force.`;
  return [
    ...closes,
    "Keep the branches and add no comments. A PR that is already merged or closed counts as closed.",
    archive,
    "If you can't close every one of them, say which in your status and don't archive.",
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
