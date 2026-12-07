import { parseGitHubRemoteIdentity, parseGitRemoteLocation } from "@getpaseo/protocol/git-remote";
import type { PullRequestCheckoutRef } from "../services/forge-service.js";
import { runGitCommand } from "./run-git-command.js";

// upstream for clones where origin is your fork
export function buildPullHeadCheckoutRefs(number: number): PullRequestCheckoutRef[] {
  return [
    { remoteName: "origin", remoteRef: `refs/pull/${number}/head` },
    { remoteName: "upstream", remoteRef: `refs/pull/${number}/head` },
  ];
}

export interface PullHeadSourceInput {
  cwd: string;
  number: number;
  /** owner/name of the repository the pull request belongs to. */
  repo: string;
  repositoryUrl: string;
  repositorySshUrl: string | null;
}

/**
 * Where to fetch a GitHub pull request's head from: every remote of the clone that points at the
 * pull request's repository, or that repository's URL when none does. Pull request numbers are per
 * repository, so a remote pointing elsewhere (a fork clone's `origin`) can serve a different pull
 * request under the same number.
 */
export async function resolvePullHeadCheckoutRefs(
  input: PullHeadSourceInput,
): Promise<PullRequestCheckoutRef[]> {
  const remoteRef = `refs/pull/${input.number}/head`;
  const remotes = await readRemoteUrls(input.cwd);
  const wanted = input.repo.toLowerCase();
  const matching = remotes.filter(({ url }) => {
    const location = parseGitRemoteLocation(url);
    const identity = location ? parseGitHubRemoteIdentity(location.path) : null;
    return identity?.repo.toLowerCase() === wanted;
  });
  if (matching.length > 0) {
    return matching.map(({ name }) => ({ remoteName: name, remoteRef }));
  }
  // git fetch takes a URL where it takes a remote name. Use the transport the clone already uses,
  // so its credentials apply.
  const origin = remotes.find(({ name }) => name === "origin") ?? remotes[0];
  const transport = origin ? parseGitRemoteLocation(origin.url)?.transport : undefined;
  const sshUrl = transport === "ssh" || transport === "scp" ? input.repositorySshUrl : null;
  return [{ remoteName: sshUrl ?? input.repositoryUrl, remoteRef }];
}

async function readRemoteUrls(cwd: string): Promise<{ name: string; url: string }[]> {
  let stdout: string;
  try {
    ({ stdout } = await runGitCommand(["config", "--get-regexp", String.raw`^remote\..*\.url$`], {
      cwd,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      timeout: 5_000,
      // git exits 1 when the clone has no remotes.
      acceptExitCodes: [0, 1],
    }));
  } catch {
    return [];
  }
  return stdout.split("\n").flatMap((line) => {
    const [, name, url] = /^remote\.(.+)\.url\s+(\S+)\s*$/.exec(line) ?? [];
    return name && url ? [{ name, url }] : [];
  });
}

// forgejo username pattern, covers github logins too
export function normalizeForgeOwnerForBranch(owner: string | null): string | null {
  const normalized = owner?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9][a-z0-9_.-]*$/.test(normalized)) {
    return null;
  }
  // git refuses .. and .lock, trailing dot too
  if (normalized.includes("..") || normalized.endsWith(".") || normalized.endsWith(".lock")) {
    return null;
  }
  return normalized;
}

export interface ForkLocalBranchNameInput {
  headRef: string;
  number: number;
  isCrossRepository: boolean;
  headOwnerLogin: string | null;
  /** "pull-ref" when headRef is a synthetic pull ref, not a real branch name (agit PRs, deleted branches); undefined means "branch" */
  headRefKind?: "branch" | "pull-ref";
}

export function buildForkLocalBranchName(params: ForkLocalBranchNameInput): string {
  const pullRefFallback = `pr-${params.number}`;
  // headRef is the literal pull ref (e.g. refs/pull/42/head) when there is no
  // real branch to name after, so use the pr number instead
  const headSegment = params.headRefKind === "pull-ref" ? pullRefFallback : params.headRef;
  if (!params.isCrossRepository) {
    return headSegment;
  }
  const owner = normalizeForgeOwnerForBranch(params.headOwnerLogin);
  if (!owner) {
    // don't double up pr-<n>/pr-<n> when the owner is also unknown
    return headSegment === pullRefFallback ? headSegment : `${pullRefFallback}/${headSegment}`;
  }
  return `${owner}/${headSegment}`;
}
