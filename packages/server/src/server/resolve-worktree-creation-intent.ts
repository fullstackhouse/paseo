import { parseGitRemoteLocation } from "@getpaseo/protocol/git-remote";
import type { ForgeService, PullRequestCheckoutTarget } from "../services/forge-service.js";
import type { WorktreeCheckoutRef, WorktreeSource } from "../utils/worktree.js";
import type { RemoteBranch } from "../utils/worktree-base-ref.js";
import type { UntrustedWorkspaceSource } from "./workspace-automation-gate.js";

export type WorktreeCreationIntent = Exclude<
  WorktreeSource,
  { kind: "restore" | "restore-from-base" | "restore-commit" }
> & { untrustedSource?: UntrustedWorkspaceSource };

export function worktreeUntrustedSource(
  intent: WorktreeCreationIntent,
): UntrustedWorkspaceSource | undefined {
  if (intent.kind === "checkout-change-request" && intent.headRepository) {
    return {
      kind: "change_request",
      forge: intent.forge,
      number: intent.changeRequestNumber,
      headRepository: intent.headRepository,
    };
  }
  return intent.untrustedSource;
}

export interface ResolveWorktreeCreationIntentInput {
  worktreeSlug?: string;
  branchName?: string;
  refName?: string;
  action?: "branch-off" | "checkout";
  checkoutSource?: {
    kind: "change_request";
    forge?: string;
    number: number;
    projectPath?: string;
  };
  /**
   * COMPAT(githubPrNumber): legacy GitHub checkout input retained when
   * checkoutSource shipped in v0.2.0-beta.1. Remove after 2027-01-17 once the
   * supported client floor is >= v0.2.0.
   */
  githubPrNumber?: number;
}

export interface ResolveWorktreeCreationIntentDeps {
  forge: string;
  forgeService: ForgeService;
  /** The ref a new branch starts from when the request names none. */
  resolveDefaultBaseRef: (repoRoot: string) => Promise<string | null>;
  /** The name of the branch that ref stands for, for a change request that reports no base. */
  resolveDefaultBranch: (repoRoot: string) => Promise<string | null>;
  /** Fetches the first ref a remote serves into a local ref, and returns that remote's name. */
  fetchRef: (input: FetchRefInput) => Promise<string>;
  resolveRemoteBranchBaseRef: (repoRoot: string, branch: RemoteBranch) => Promise<string | null>;
}

export interface FetchRefInput {
  repoRoot: string;
  sources: WorktreeCheckoutRef[];
  destination: string;
}

export class MissingCheckoutTargetError extends Error {
  readonly code = "missing_checkout_target";
  readonly action = "checkout";

  constructor() {
    super('action "checkout" requires refName or checkoutSource');
    this.name = "MissingCheckoutTargetError";
  }
}

export class UnsupportedForgeCheckoutTargetError extends Error {
  readonly forge: string;

  constructor(forge: string) {
    super(`Checkout from change request is not supported for ${forge} yet`);
    this.name = "UnsupportedForgeCheckoutTargetError";
    this.forge = forge;
  }
}

export class CheckoutSourceForgeMismatchError extends Error {
  readonly checkoutSourceForge: string;
  readonly workspaceForge: string;

  constructor(params: { checkoutSourceForge: string; workspaceForge: string }) {
    super(
      `Checkout source is for ${params.checkoutSourceForge}, but this workspace resolved to ${params.workspaceForge}`,
    );
    this.name = "CheckoutSourceForgeMismatchError";
    this.checkoutSourceForge = params.checkoutSourceForge;
    this.workspaceForge = params.workspaceForge;
  }
}

export async function resolveWorktreeCreationIntent(
  input: ResolveWorktreeCreationIntentInput,
  repoRoot: string,
  deps: ResolveWorktreeCreationIntentDeps,
): Promise<WorktreeCreationIntent> {
  if (input.action === "branch-off") {
    const branchName = input.branchName ?? input.worktreeSlug ?? "worktree";
    const changeRequest = resolveInputChangeRequest(input);
    if (changeRequest) {
      return {
        kind: "branch-off",
        ...(await fetchChangeRequestHead({ input, changeRequest, repoRoot, deps })),
        branchName,
      };
    }
    return {
      kind: "branch-off",
      // A supplied base, even a blank one, is validated by the caller; only an omitted one defaults.
      baseBranch: input.refName ?? (await resolveDefaultBaseRef(repoRoot, deps)),
      branchName,
    };
  }

  if (input.action === "checkout") {
    const changeRequest = resolveInputChangeRequest(input);
    if (changeRequest) {
      assertCheckoutSourceMatchesResolvedForge(changeRequest, deps);
      return resolvePrCheckoutIntent({
        refName: input.refName,
        changeRequestNumber: changeRequest.number,
        projectPath: changeRequest.projectPath,
        repoRoot,
        deps,
      });
    }

    const branchName = input.refName?.trim();
    if (branchName) {
      return {
        kind: "checkout-branch",
        branchName,
      };
    }

    throw new MissingCheckoutTargetError();
  }

  const changeRequest = resolveInputChangeRequest(input);
  if (changeRequest) {
    assertCheckoutSourceMatchesResolvedForge(changeRequest, deps);
    return resolvePrCheckoutIntent({
      refName: input.refName,
      changeRequestNumber: changeRequest.number,
      projectPath: changeRequest.projectPath,
      repoRoot,
      deps,
    });
  }

  if (input.refName !== undefined) {
    return {
      kind: "branch-off",
      baseBranch: input.refName,
      branchName: input.branchName ?? input.worktreeSlug ?? "worktree",
    };
  }

  return {
    kind: "branch-off",
    baseBranch: await resolveDefaultBaseRef(repoRoot, deps),
    branchName: input.branchName ?? input.worktreeSlug ?? "worktree",
  };
}

/**
 * Fetches a change request's head, so a new branch can start from it without checking the change
 * request out. The head lands outside `refs/remotes`, which base branch pickers list. The remote
 * that serves the change request is the repository it merges into, which is `upstream` in a fork
 * clone. The base comes from that remote: a same-repository change request's own branch, so its
 * pull request stacks on the change request, or a fork's target branch, since the fork's branch is
 * not in this repository.
 */
async function fetchChangeRequestHead(params: {
  input: ResolveWorktreeCreationIntentInput;
  changeRequest: { number: number; forge?: string };
  repoRoot: string;
  deps: ResolveWorktreeCreationIntentDeps;
}): Promise<{
  baseBranch: string;
  startPoint: string;
  untrustedSource?: UntrustedWorkspaceSource;
}> {
  const { input, changeRequest, repoRoot, deps } = params;
  assertCheckoutSourceMatchesResolvedForge(changeRequest, deps);
  const checkout = await resolvePrCheckoutIntent({
    refName: input.refName,
    changeRequestNumber: changeRequest.number,
    repoRoot,
    deps,
  });
  const untrustedSource = worktreeUntrustedSource(checkout);
  const startPoint = `refs/paseo/change-requests/${changeRequest.number}`;
  const remote = await deps.fetchRef({
    repoRoot,
    sources: checkout.checkoutRefs,
    destination: startPoint,
  });
  const baseName = checkout.trackRemote ? checkout.headRef : checkout.baseRefName;
  // Served from a URL, not a remote of the clone: there is no remote-tracking copy to compare with.
  if (parseGitRemoteLocation(remote)) {
    return { baseBranch: baseName, startPoint, untrustedSource };
  }
  // Compared as the remote has it, not as a local branch last pulled. Without a tracking ref of
  // its own on that remote, the base resolves as any base branch name does.
  const baseBranch =
    (await deps.resolveRemoteBranchBaseRef(repoRoot, { remote, branch: baseName })) ?? baseName;
  return { baseBranch, startPoint, untrustedSource };
}

interface PrCheckoutIntentParams {
  refName?: string;
  changeRequestNumber: number;
  projectPath?: string;
  repoRoot: string;
  deps: ResolveWorktreeCreationIntentDeps;
}

function resolveInputChangeRequest(
  input: ResolveWorktreeCreationIntentInput,
): { number: number; forge?: string; projectPath?: string } | null {
  if (input.checkoutSource) {
    return {
      number: input.checkoutSource.number,
      ...(input.checkoutSource.forge ? { forge: input.checkoutSource.forge } : {}),
      ...(input.checkoutSource.projectPath
        ? { projectPath: input.checkoutSource.projectPath }
        : {}),
    };
  }
  if (input.githubPrNumber !== undefined) {
    return { number: input.githubPrNumber };
  }
  return null;
}

function assertCheckoutSourceMatchesResolvedForge(
  source: { forge?: string },
  deps: ResolveWorktreeCreationIntentDeps,
): void {
  if (source.forge && source.forge !== deps.forge) {
    throw new CheckoutSourceForgeMismatchError({
      checkoutSourceForge: source.forge,
      workspaceForge: deps.forge,
    });
  }
}

async function resolvePrCheckoutIntent(params: PrCheckoutIntentParams): Promise<
  Extract<WorktreeCreationIntent, { kind: "checkout-change-request" }> & {
    checkoutRefs: WorktreeCheckoutRef[];
  }
> {
  const { deps } = params;
  const service = deps.forgeService;
  const checkoutTarget = await resolvePrCheckoutTarget(params);
  const headRef = await resolvePrHeadRef({
    refName: params.refName,
    changeRequestNumber: params.changeRequestNumber,
    checkoutTarget,
    repoRoot: params.repoRoot,
    deps,
  });

  const canCrossRepo =
    hasCheckoutRefs(checkoutTarget) || service.supportsCrossRepoCheckoutWithoutRefs === true;
  if (checkoutTarget.isCrossRepository && !canCrossRepo) {
    throw new UnsupportedForgeCheckoutTargetError(deps.forge);
  }

  const baseRefName =
    checkoutTarget.baseRefName.trim() || (await resolveDefaultBranch(params.repoRoot, deps));
  const defaultRefs = service.defaultCheckoutRefs?.({
    changeRequestNumber: params.changeRequestNumber,
    headRef,
  }) ?? [{ remoteName: "origin", remoteRef: `refs/heads/${headRef}` }];
  const localBranchName = service.buildPrLocalBranchName?.({ headRef, checkoutTarget });
  const crossRepository = resolveCrossRepositoryFields(checkoutTarget);
  const checkoutRefs = checkoutTarget.checkoutRefs ?? defaultRefs;
  const trackRemote =
    checkoutTarget.isCrossRepository || checkoutTarget.headRefKind === "pull-ref"
      ? undefined
      : resolveTrackRemote(checkoutRefs);

  return {
    kind: "checkout-change-request",
    forge: deps.forge,
    changeRequestNumber: params.changeRequestNumber,
    headRef,
    ...crossRepository,
    baseRefName,
    checkoutRefs,
    ...(localBranchName && localBranchName !== headRef ? { localBranchName } : {}),
    ...(trackRemote ? { trackRemote } : {}),
  };
}

/**
 * The remote whose copy of the head branch a same-repository change request's worktree tracks: a
 * remote of the clone that serves it, `origin` first. Only a remote that serves the change request
 * points at its repository; in a fork clone `origin` is the fork, and a branch of the same name
 * there is someone else's.
 */
function resolveTrackRemote(checkoutRefs: WorktreeCheckoutRef[]): string | undefined {
  const cloneRemotes = checkoutRefs
    .map((ref) => ref.remoteName ?? "origin")
    // A URL serves the change request without being a remote of the clone: nothing to track.
    .filter((remoteName) => !parseGitRemoteLocation(remoteName));
  return cloneRemotes.includes("origin") ? "origin" : cloneRemotes[0];
}

function resolveCrossRepositoryFields(target: PullRequestCheckoutTarget): {
  headRepositoryOwner?: string;
  headRepository?: string;
  pushRemoteUrl?: string;
} {
  if (!target.isCrossRepository) return {};
  const headRepositoryOwner = target.headOwnerLogin?.trim() || undefined;
  const headRepository = resolveHeadRepository(target);
  const pushRemoteUrl = target.headRepositorySshUrl || target.headRepositoryUrl || undefined;
  return {
    ...(headRepositoryOwner ? { headRepositoryOwner } : {}),
    ...(headRepository ? { headRepository } : {}),
    ...(pushRemoteUrl ? { pushRemoteUrl } : {}),
  };
}

function resolveHeadRepository(target: PullRequestCheckoutTarget): string | undefined {
  const url = target.headRepositoryUrl ?? target.headRepositorySshUrl;
  if (!url) return target.headOwnerLogin?.trim() || "unknown repository";
  const path = url
    .replace(/\.git$/, "")
    .split(/[/:]/)
    .filter(Boolean);
  const repository = path.at(-1);
  const owner = target.headOwnerLogin?.trim() || path.at(-2);
  return (owner && repository ? `${owner}/${repository}` : repository) ?? "unknown repository";
}

function hasCheckoutRefs(target: PullRequestCheckoutTarget): boolean {
  return Array.isArray(target.checkoutRefs) && target.checkoutRefs.length > 0;
}

async function resolvePrCheckoutTarget(params: {
  changeRequestNumber: number;
  projectPath?: string;
  repoRoot: string;
  deps: ResolveWorktreeCreationIntentDeps;
}): Promise<PullRequestCheckoutTarget> {
  return params.deps.forgeService.getPullRequestCheckoutTarget({
    cwd: params.repoRoot,
    number: params.changeRequestNumber,
    ...(params.projectPath ? { projectPath: params.projectPath } : {}),
  });
}

async function resolveDefaultBaseRef(
  repoRoot: string,
  deps: ResolveWorktreeCreationIntentDeps,
): Promise<string> {
  return requireDefault(await deps.resolveDefaultBaseRef(repoRoot));
}

async function resolveDefaultBranch(
  repoRoot: string,
  deps: ResolveWorktreeCreationIntentDeps,
): Promise<string> {
  return requireDefault(await deps.resolveDefaultBranch(repoRoot));
}

function requireDefault(value: string | null): string {
  if (!value) throw new Error("Unable to resolve repository default branch");
  return value;
}

async function resolvePrHeadRef(params: {
  refName?: string;
  changeRequestNumber: number;
  checkoutTarget: PullRequestCheckoutTarget;
  repoRoot: string;
  deps: ResolveWorktreeCreationIntentDeps;
}): Promise<string> {
  const trimmedRefName = params.refName?.trim();
  if (trimmedRefName) {
    return trimmedRefName;
  }
  const checkoutTargetHeadRef = params.checkoutTarget.headRefName.trim();
  if (checkoutTargetHeadRef) {
    return checkoutTargetHeadRef;
  }
  return params.deps.forgeService.getPullRequestHeadRef({
    cwd: params.repoRoot,
    number: params.changeRequestNumber,
  });
}
