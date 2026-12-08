import {
  isGitHubHost,
  parseGitHubRemoteIdentity,
  parseGitRemoteLocation,
} from "@getpaseo/protocol/git-remote";
import type {
  PullRequestCheckoutRef,
  PullRequestCheckoutTarget,
} from "../services/forge-service.js";
import { runGitCommand } from "./run-git-command.js";

// upstream for clones where origin is your fork
export function buildPullHeadCheckoutRefs(number: number): PullRequestCheckoutRef[] {
  return [
    { remoteName: "origin", remoteRef: `refs/pull/${number}/head` },
    { remoteName: "upstream", remoteRef: `refs/pull/${number}/head` },
  ];
}

/** The `owner/repository` label shown for a change request's head repository. */
export function describeHeadRepository(
  target: Pick<
    PullRequestCheckoutTarget,
    "headOwnerLogin" | "headRepositoryUrl" | "headRepositorySshUrl"
  >,
): string {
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

export interface PullHeadSourceInput {
  cwd: string;
  number: number;
  /** owner/name of the repository the pull request belongs to. */
  repo: string;
  repositoryUrl: string;
  repositorySshUrl: string | null;
  /** The pull request's head commit, to recognise a remote whose URL no longer names the repo. */
  headOid: string | null;
}

interface CloneRemote {
  name: string;
  /** The URL as configured, and as git uses it after `insteadOf` rewriting. */
  urls: string[];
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
  const remotes = await readCloneRemotes(input.cwd);
  const repoHost = parseGitRemoteLocation(input.repositoryUrl)?.host ?? null;
  const wanted = input.repo.toLowerCase();
  const named = remotes.filter((remote) =>
    remote.urls.some((url) => remoteUrlNamesRepo({ url, repoHost, wanted })),
  );
  // A renamed or transferred repository, or a remote behind an SSH host alias, has a URL that no
  // longer names the repository. Recognise it by serving this pull request's head commit.
  const serving =
    named.length > 0 ? named : await findRemotesServingHead({ input, remotes, remoteRef });
  if (serving.length > 0) {
    return serving.map(({ name }) => ({ remoteName: name, remoteRef }));
  }
  // git fetch takes a URL where it takes a remote name. Use the transport the clone already uses,
  // so its credentials apply.
  const origin = remotes.find(({ name }) => name === "origin") ?? remotes[0];
  const transport = origin ? parseGitRemoteLocation(origin.urls[0] ?? "")?.transport : undefined;
  const sshUrl = transport === "ssh" || transport === "scp" ? input.repositorySshUrl : null;
  return [{ remoteName: sshUrl ?? input.repositoryUrl, remoteRef }];
}

function remoteUrlNamesRepo(params: {
  url: string;
  repoHost: string | null;
  wanted: string;
}): boolean {
  const location = parseGitRemoteLocation(params.url);
  if (!location || !params.repoHost || !isSameForgeHost(location.host, params.repoHost)) {
    return false;
  }
  return parseGitHubRemoteIdentity(location.path)?.repo.toLowerCase() === params.wanted;
}

// github.com is also reached as ssh.github.com; any other host must match as is.
function isSameForgeHost(a: string, b: string): boolean {
  return a === b || (isGitHubHost(a) && isGitHubHost(b));
}

async function findRemotesServingHead(params: {
  input: PullHeadSourceInput;
  remotes: CloneRemote[];
  remoteRef: string;
}): Promise<CloneRemote[]> {
  const { headOid } = params.input;
  if (!headOid) return [];
  const served = await Promise.all(
    params.remotes.map(async (remote) => {
      const oid = await readRemoteRefOid({
        cwd: params.input.cwd,
        remote: remote.name,
        ref: params.remoteRef,
      });
      return oid === headOid ? remote : null;
    }),
  );
  return served.filter((remote): remote is CloneRemote => remote !== null);
}

async function readRemoteRefOid(params: {
  cwd: string;
  remote: string;
  ref: string;
}): Promise<string | null> {
  try {
    const { stdout } = await runGitCommand(["ls-remote", params.remote, params.ref], {
      cwd: params.cwd,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
      timeout: 15_000,
    });
    return stdout.split(/\s/, 1)[0] || null;
  } catch {
    // An unreachable remote cannot be the one to fetch from.
    return null;
  }
}

async function readCloneRemotes(cwd: string): Promise<CloneRemote[]> {
  const configured = await readConfiguredRemoteUrls(cwd);
  return Promise.all(
    configured.map(async ({ name, url }) => {
      const effective = await readEffectiveRemoteUrl(cwd, name);
      return { name, urls: effective && effective !== url ? [url, effective] : [url] };
    }),
  );
}

async function readConfiguredRemoteUrls(cwd: string): Promise<{ name: string; url: string }[]> {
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

// `ls-remote --get-url` applies `insteadOf` (a `gh:owner/repo` shorthand) without contacting the remote.
async function readEffectiveRemoteUrl(cwd: string, remote: string): Promise<string | null> {
  try {
    const { stdout } = await runGitCommand(["ls-remote", "--get-url", remote], {
      cwd,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      timeout: 5_000,
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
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
