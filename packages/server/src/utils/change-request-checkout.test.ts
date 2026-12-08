import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { isPlatform } from "../test-utils/platform.js";
import {
  buildForkLocalBranchName,
  normalizeForgeOwnerForBranch,
  resolvePullHeadCheckoutRefs,
} from "./change-request-checkout.js";
import { fetchFirstAvailableRef } from "./worktree.js";

describe("normalizeForgeOwnerForBranch", () => {
  it("lowercases a valid login", () => {
    expect(normalizeForgeOwnerForBranch("Contributor")).toBe("contributor");
  });

  it("allows dots and underscores", () => {
    expect(normalizeForgeOwnerForBranch("a.b_c")).toBe("a.b_c");
  });

  it("rejects a login starting with a dash", () => {
    expect(normalizeForgeOwnerForBranch("-abc")).toBeNull();
  });

  it("rejects a login starting with a dot", () => {
    expect(normalizeForgeOwnerForBranch(".hidden")).toBeNull();
  });

  it("rejects a login containing '..'", () => {
    expect(normalizeForgeOwnerForBranch("a..b")).toBeNull();
  });

  it("rejects a login ending in .lock", () => {
    expect(normalizeForgeOwnerForBranch("contributor.lock")).toBeNull();
  });

  it("rejects a login with a path traversal segment", () => {
    expect(normalizeForgeOwnerForBranch("../evil")).toBeNull();
  });

  it("rejects an empty or null login", () => {
    expect(normalizeForgeOwnerForBranch(null)).toBeNull();
    expect(normalizeForgeOwnerForBranch("")).toBeNull();
    expect(normalizeForgeOwnerForBranch("   ")).toBeNull();
  });
});

describe("buildForkLocalBranchName", () => {
  const fork = { headRef: "patch-1", number: 42, isCrossRepository: true };

  it("keeps the head ref for a same-repository head", () => {
    expect(
      buildForkLocalBranchName({ ...fork, isCrossRepository: false, headOwnerLogin: "arthur" }),
    ).toBe("patch-1");
  });

  it("prefixes a fork head with the lowercased owner", () => {
    expect(buildForkLocalBranchName({ ...fork, headOwnerLogin: "Arthur" })).toBe("arthur/patch-1");
  });

  it("falls back to the pr number when the owner is unknown", () => {
    expect(buildForkLocalBranchName({ ...fork, headOwnerLogin: null })).toBe("pr-42/patch-1");
  });

  it("falls back to the pr number when the owner is not a safe ref segment", () => {
    expect(buildForkLocalBranchName({ ...fork, headOwnerLogin: "-zaphod" })).toBe("pr-42/patch-1");
  });

  // pull-ref-only heads (agit PRs, deleted branches) report headRef as the
  // literal pull ref, e.g. refs/pull/42/head, not a real branch name
  it("collapses a same-repository pull-ref-only head to pr-<number>", () => {
    expect(
      buildForkLocalBranchName({
        ...fork,
        isCrossRepository: false,
        headOwnerLogin: "arthur",
        headRefKind: "pull-ref",
      }),
    ).toBe("pr-42");
  });

  it("prefixes pr-<number> with the owner for a fork pull-ref-only head", () => {
    expect(
      buildForkLocalBranchName({ ...fork, headOwnerLogin: "Arthur", headRefKind: "pull-ref" }),
    ).toBe("arthur/pr-42");
  });

  it("does not double the pr number when the fork owner is unknown and there is no head branch", () => {
    expect(
      buildForkLocalBranchName({ ...fork, headOwnerLogin: null, headRefKind: "pull-ref" }),
    ).toBe("pr-42");
  });
});

describe.skipIf(isPlatform("win32"))("resolvePullHeadCheckoutRefs", () => {
  const cleanup: string[] = [];
  afterEach(() => {
    for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();
  }

  interface Repos {
    root: string;
    upstreamDir: string;
    forkDir: string;
    upstreamHead: string;
    forkHead: string;
  }

  /**
   * acme/repo and its fork me/repo as local bare repositories. Both have a pull request #7 with
   * different heads.
   */
  function createRepos(): Repos {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pull-head-refs-")));
    cleanup.push(root);
    const seed = path.join(root, "seed");
    git(root, "init", "-b", "main", seed);
    git(seed, "config", "user.email", "test@test.com");
    git(seed, "config", "user.name", "Test");
    const commit = (message: string) => {
      git(seed, "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", message);
      return git(seed, "rev-parse", "HEAD");
    };
    commit("initial");
    const upstreamHead = commit("upstream pull request 7");
    const forkHead = commit("fork pull request 7");
    const bare = (name: string, prHead: string) => {
      const dir = path.join(root, `${name}.git`);
      git(root, "clone", "--bare", seed, dir);
      git(dir, "update-ref", "refs/pull/7/head", prHead);
      return dir;
    };
    return {
      root,
      upstreamDir: bare("upstream", upstreamHead),
      forkDir: bare("fork", forkHead),
      upstreamHead,
      forkHead,
    };
  }

  /** Points `url` at a local bare repository, so no test reaches the network. */
  function rewriteUrl(clone: string, dir: string, url: string): void {
    git(clone, "config", "--add", `url.${dir}.insteadOf`, url);
  }

  /**
   * A fork clone of acme/repo: `origin` is me/repo. GitHub URLs are rewritten to the local bare
   * repositories with `insteadOf`.
   */
  function createForkClone(): Repos & { clone: string } {
    const repos = createRepos();
    const clone = path.join(repos.root, "clone");
    git(repos.root, "clone", repos.forkDir, clone);
    git(clone, "remote", "set-url", "origin", "https://github.com/me/repo.git");
    rewriteUrl(clone, repos.forkDir, "https://github.com/me/repo.git");
    // The longest matching prefix wins, so the `.git` form needs its own rewrite.
    rewriteUrl(clone, repos.upstreamDir, "https://github.com/acme/repo");
    rewriteUrl(clone, repos.upstreamDir, "https://github.com/acme/repo.git");
    return { ...repos, clone };
  }

  function pullRequest(repos: Repos) {
    return {
      number: 7,
      repo: "acme/repo",
      repositoryUrl: "https://github.com/acme/repo",
      repositorySshUrl: "git@github.com:acme/repo.git",
      headOid: repos.upstreamHead,
    };
  }

  async function fetchPullHead(repos: Repos & { clone: string }): Promise<string> {
    const sources = await resolvePullHeadCheckoutRefs({ cwd: repos.clone, ...pullRequest(repos) });
    await fetchFirstAvailableRef({ cwd: repos.clone, sources, destination: "refs/heads/review" });
    return git(repos.clone, "rev-parse", "refs/heads/review");
  }

  it("fetches the pull request from the remote pointing at its repository, not the fork", async () => {
    const repos = createForkClone();
    git(repos.clone, "remote", "add", "acme", "https://github.com/acme/repo.git");

    await expect(
      resolvePullHeadCheckoutRefs({ cwd: repos.clone, ...pullRequest(repos) }),
    ).resolves.toEqual([{ remoteName: "acme", remoteRef: "refs/pull/7/head" }]);
    expect(await fetchPullHead(repos)).toBe(repos.upstreamHead);
  });

  it("fetches from the repository's URL when no remote points at it", async () => {
    const repos = createForkClone();

    await expect(
      resolvePullHeadCheckoutRefs({ cwd: repos.clone, ...pullRequest(repos) }),
    ).resolves.toEqual([
      { remoteName: "https://github.com/acme/repo", remoteRef: "refs/pull/7/head" },
    ]);
    const fetched = await fetchPullHead(repos);
    expect(fetched).toBe(repos.upstreamHead);
    expect(fetched).not.toBe(repos.forkHead);
  });

  it("uses the repository's SSH URL when the clone's origin uses SSH", async () => {
    const repos = createForkClone();
    git(repos.clone, "remote", "set-url", "origin", "git@github.com:me/repo.git");
    rewriteUrl(repos.clone, repos.forkDir, "git@github.com:me/repo.git");

    await expect(
      resolvePullHeadCheckoutRefs({ cwd: repos.clone, ...pullRequest(repos) }),
    ).resolves.toEqual([
      { remoteName: "git@github.com:acme/repo.git", remoteRef: "refs/pull/7/head" },
    ]);
  });

  it("matches a remote through its insteadOf shorthand", async () => {
    const repos = createForkClone();
    git(repos.clone, "remote", "add", "acme", "gh:acme/repo");
    git(repos.clone, "config", "url.https://github.com/.insteadOf", "gh:");

    await expect(
      resolvePullHeadCheckoutRefs({ cwd: repos.clone, ...pullRequest(repos) }),
    ).resolves.toEqual([{ remoteName: "acme", remoteRef: "refs/pull/7/head" }]);
  });

  it("does not match a remote on another host with the same owner and name", async () => {
    const repos = createForkClone();
    git(repos.clone, "remote", "add", "mirror", "https://git.example.com/acme/repo.git");
    rewriteUrl(repos.clone, repos.forkDir, "https://git.example.com/acme/repo.git");

    await expect(
      resolvePullHeadCheckoutRefs({ cwd: repos.clone, ...pullRequest(repos) }),
    ).resolves.toEqual([
      { remoteName: "https://github.com/acme/repo", remoteRef: "refs/pull/7/head" },
    ]);
  });

  it("keeps origin when its URL still names the repository's old name", async () => {
    const repos = createRepos();
    const clone = path.join(repos.root, "clone");
    git(repos.root, "clone", repos.upstreamDir, clone);
    // GitHub redirects a renamed repository's old URL, so the clone keeps working under it.
    git(clone, "remote", "set-url", "origin", "https://github.com/acme/old-name.git");
    rewriteUrl(clone, repos.upstreamDir, "https://github.com/acme/old-name.git");

    await expect(
      resolvePullHeadCheckoutRefs({ cwd: clone, ...pullRequest(repos) }),
    ).resolves.toEqual([{ remoteName: "origin", remoteRef: "refs/pull/7/head" }]);
  });
});
