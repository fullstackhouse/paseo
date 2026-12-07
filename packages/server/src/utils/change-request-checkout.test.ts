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

  /**
   * A fork clone of acme/repo: `origin` is me/repo. Both repositories have a pull request #7 with
   * different heads. GitHub URLs are rewritten to local bare repositories with `insteadOf`.
   */
  function createForkClone(): { clone: string; upstreamHead: string; forkHead: string } {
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
    const upstreamDir = bare("upstream", upstreamHead);
    const forkDir = bare("fork", forkHead);
    const clone = path.join(root, "clone");
    git(root, "clone", forkDir, clone);
    git(clone, "remote", "set-url", "origin", "https://github.com/me/repo.git");
    git(clone, "config", `url.${forkDir}.insteadOf`, "https://github.com/me/repo.git");
    // The longest matching prefix wins, so the `.git` form needs its own rewrite.
    git(clone, "config", "--add", `url.${upstreamDir}.insteadOf`, "https://github.com/acme/repo");
    git(
      clone,
      "config",
      "--add",
      `url.${upstreamDir}.insteadOf`,
      "https://github.com/acme/repo.git",
    );
    return { clone, upstreamHead, forkHead };
  }

  const pullRequest = {
    number: 7,
    repo: "acme/repo",
    repositoryUrl: "https://github.com/acme/repo",
    repositorySshUrl: "git@github.com:acme/repo.git",
  };

  async function fetchPullHead(clone: string): Promise<string> {
    const sources = await resolvePullHeadCheckoutRefs({ cwd: clone, ...pullRequest });
    await fetchFirstAvailableRef({ cwd: clone, sources, destination: "refs/heads/review" });
    return git(clone, "rev-parse", "refs/heads/review");
  }

  it("fetches the pull request from the remote pointing at its repository, not the fork", async () => {
    const { clone, upstreamHead } = createForkClone();
    git(clone, "remote", "add", "acme", "https://github.com/acme/repo.git");

    await expect(resolvePullHeadCheckoutRefs({ cwd: clone, ...pullRequest })).resolves.toEqual([
      { remoteName: "acme", remoteRef: "refs/pull/7/head" },
    ]);
    expect(await fetchPullHead(clone)).toBe(upstreamHead);
  });

  it("fetches from the repository's URL when no remote points at it", async () => {
    const { clone, upstreamHead, forkHead } = createForkClone();

    await expect(resolvePullHeadCheckoutRefs({ cwd: clone, ...pullRequest })).resolves.toEqual([
      { remoteName: "https://github.com/acme/repo", remoteRef: "refs/pull/7/head" },
    ]);
    const fetched = await fetchPullHead(clone);
    expect(fetched).toBe(upstreamHead);
    expect(fetched).not.toBe(forkHead);
  });

  it("uses the repository's SSH URL when the clone's origin uses SSH", async () => {
    const { clone } = createForkClone();
    git(clone, "remote", "set-url", "origin", "git@github.com:me/repo.git");

    await expect(resolvePullHeadCheckoutRefs({ cwd: clone, ...pullRequest })).resolves.toEqual([
      { remoteName: "git@github.com:acme/repo.git", remoteRef: "refs/pull/7/head" },
    ]);
  });
});
