import type { ArchiveOpenPullRequest } from "@/workspace/archive-open-pr";

/** What the archive confirmation with an open PR shows (SPEC-015 A4). */
export interface ArchivePrConfirmationRequest {
  id: number;
  workspaceName: string;
  /** The other warnings, one line each, above the PR list. */
  reasons: readonly string[];
  pullRequests: readonly ArchiveOpenPullRequest[];
  /** False when the workspace has no agent to close PRs: the checkboxes are off. */
  canClose: boolean;
}

export type ArchivePrDecision =
  | { kind: "cancel" }
  | { kind: "archive" }
  | { kind: "close"; pullRequests: readonly ArchiveOpenPullRequest[] };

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
