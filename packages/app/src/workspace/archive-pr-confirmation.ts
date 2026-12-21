import type { ArchiveCloseBlock, ArchiveOpenPullRequest } from "@/workspace/archive-open-pr";

/** One workspace's open PRs in the archive confirmation. */
export interface ArchivePrGroup {
  /** The workspace, unique in the request: `serverId:workspaceId`. */
  key: string;
  /** The workspace's name above its PRs when several workspaces are archived; else null. */
  heading: string | null;
  pullRequests: readonly ArchiveOpenPullRequest[];
  /** Why its PRs can't be ticked, or null when its agent can close them. */
  closeBlock: ArchiveCloseBlock | null;
}

/** What the archive confirmation with open PRs shows (SPEC-015 A4). */
export interface ArchivePrConfirmationRequest {
  id: number;
  title: string;
  /** The other warnings, one line each, above the PR list. */
  reasons: readonly string[];
  groups: readonly ArchivePrGroup[];
}

/**
 * Cancel, or confirm with the PRs ticked per group key. A group with ticked PRs goes to its agent;
 * every other workspace archives.
 */
export type ArchivePrDecision =
  | { kind: "cancel" }
  | { kind: "confirm"; ticked: ReadonlyMap<string, readonly ArchiveOpenPullRequest[]> };

interface Pending {
  request: ArchivePrConfirmationRequest;
  resolve: (decision: ArchivePrDecision) => void;
}

let pending: Pending | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Opens the confirmation in `ArchivePrConfirmationSheet`, mounted once at the app root, and
 * resolves with the owner's choice. A newer request cancels the one still open.
 */
export function requestArchivePrConfirmation(
  input: Omit<ArchivePrConfirmationRequest, "id">,
): Promise<ArchivePrDecision> {
  pending?.resolve({ kind: "cancel" });
  return new Promise((resolve) => {
    pending = { request: { ...input, id: nextId++ }, resolve };
    notify();
  });
}

export function answerArchivePrConfirmation(id: number, decision: ArchivePrDecision): void {
  if (!pending || pending.request.id !== id) return;
  const { resolve } = pending;
  pending = null;
  notify();
  resolve(decision);
}

export function subscribeArchivePrConfirmation(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getArchivePrConfirmation(): ArchivePrConfirmationRequest | null {
  return pending?.request ?? null;
}

/** One tick: a PR in one group. */
export function archivePrTickKey(groupKey: string, prKey: string): string {
  return `${groupKey}\n${prKey}`;
}

/** The ticked PRs per group key. A group that can't close has none, whatever was ticked. */
export function tickedPullRequests(
  request: Pick<ArchivePrConfirmationRequest, "groups">,
  ticked: ReadonlySet<string>,
): Map<string, readonly ArchiveOpenPullRequest[]> {
  const byGroup = new Map<string, readonly ArchiveOpenPullRequest[]>();
  for (const group of request.groups) {
    if (group.closeBlock) continue;
    const prs = group.pullRequests.filter((pr) => ticked.has(archivePrTickKey(group.key, pr.key)));
    if (prs.length > 0) byGroup.set(group.key, prs);
  }
  return byGroup;
}

/** How many PRs are ticked across the groups. */
export function countTicked(
  ticked: ReadonlyMap<string, readonly ArchiveOpenPullRequest[]>,
): number {
  let count = 0;
  for (const prs of ticked.values()) count += prs.length;
  return count;
}
