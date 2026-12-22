#!/usr/bin/env npx tsx

import assert from "node:assert";
import { createE2ETestContext } from "./helpers/test-daemon.ts";

console.log("=== Workspace Pin Commands ===\n");

const ctx = await createE2ETestContext({ timeout: 30000 });

async function listedPinnedAt(workspaceId: string): Promise<string | null | undefined> {
  const listed = await ctx.paseo(["workspace", "ls", "--json"]);
  assert.strictEqual(listed.exitCode, 0, listed.stderr);
  const rows = JSON.parse(listed.stdout) as Array<{ workspaceId: string; pinnedAt: string | null }>;
  return rows.find((workspace) => workspace.workspaceId === workspaceId)?.pinnedAt;
}

try {
  const created = await ctx.paseo([
    "workspace",
    "create",
    "--isolation",
    "local",
    "--path",
    ctx.workDir,
    "--title",
    "Pin me",
    "--json",
  ]);
  assert.strictEqual(created.exitCode, 0, created.stderr);
  const workspaceId = JSON.parse(created.stdout).workspaceId as string;
  assert.strictEqual(await listedPinnedAt(workspaceId), null);

  const pinned = await ctx.paseo(["workspace", "pin", workspaceId, "--json"]);
  assert.strictEqual(pinned.exitCode, 0, pinned.stderr);
  const pinResult = JSON.parse(pinned.stdout) as { workspaceId: string; pinnedAt: string };
  assert.strictEqual(pinResult.workspaceId, workspaceId);
  assert.ok(!Number.isNaN(Date.parse(pinResult.pinnedAt)), pinned.stdout);
  assert.strictEqual(await listedPinnedAt(workspaceId), pinResult.pinnedAt);

  const unpinned = await ctx.paseo(["workspace", "unpin", workspaceId, "--json"]);
  assert.strictEqual(unpinned.exitCode, 0, unpinned.stderr);
  assert.deepStrictEqual(JSON.parse(unpinned.stdout), { workspaceId, pinnedAt: null });
  assert.strictEqual(await listedPinnedAt(workspaceId), null);

  const missing = await ctx.paseo(["workspace", "pin", "wks_missing", "--json"]);
  assert.notStrictEqual(missing.exitCode, 0);
  assert.match(missing.stderr + missing.stdout, /Workspace not found/);

  for (const command of ["pin", "unpin"]) {
    const extra = await ctx.paseo(["workspace", command, workspaceId, "wks_other"]);
    assert.notStrictEqual(extra.exitCode, 0);
    assert.match(extra.stderr, /too many arguments/);
  }
  assert.strictEqual(await listedPinnedAt(workspaceId), null);

  const archived = await ctx.paseo(["workspace", "archive", workspaceId, "--json"]);
  assert.strictEqual(archived.exitCode, 0, archived.stderr);
  const pinArchived = await ctx.paseo(["workspace", "pin", workspaceId, "--json"]);
  assert.notStrictEqual(pinArchived.exitCode, 0);
  assert.match(pinArchived.stderr + pinArchived.stdout, /is archived/);
} finally {
  await ctx.stop();
}

console.log("=== Workspace Pin Command Tests Passed ===");
