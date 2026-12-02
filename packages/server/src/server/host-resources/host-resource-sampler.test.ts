import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createHostResourceSampler } from "./host-resource-sampler.js";

const posixOnly = process.platform === "win32" ? describe.skip : describe;

posixOnly("createHostResourceSampler", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  async function startBusyChild(): Promise<{ dir: string; child: ChildProcess }> {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(), "paseo-host-usage-")));
    const child = spawn(process.execPath, ["-e", "for(;;){}"], { cwd: dir, stdio: "ignore" });
    cleanups.push(async () => {
      child.kill("SIGKILL");
      await rm(dir, { recursive: true, force: true });
    });
    return { dir, child };
  }

  it("reports host totals and attributes a child process to its workspace", async () => {
    const { dir } = await startBusyChild();
    const sampler = createHostResourceSampler({ paseoHome: tmpdir() });

    const usage = await sampler.sample({
      workspaces: [{ workspaceId: "ws-1", name: "Busy", cwd: dir, worktreeRoot: null }],
      agents: [{ workspaceId: "ws-1", lifecycle: "running" }],
    });

    expect(usage.cpu.cores).toBeGreaterThan(0);
    expect(usage.cpu.usagePercent).toBeGreaterThan(0);
    expect(usage.memory.usedBytes).toBeGreaterThan(0);
    expect(usage.memory.usedBytes).toBeLessThanOrEqual(usage.memory.totalBytes);
    expect(usage.disks.length).toBeGreaterThan(0);
    const group = usage.groups?.find((entry) => entry.workspaceId === "ws-1");
    expect(group).toMatchObject({ kind: "workspace", name: "Busy", runningAgents: 1 });
    expect(group?.processCount).toBe(1);
    // A busy loop holds about one core for the whole one-second priming window.
    expect(group?.cpuPercent).toBeGreaterThan(50);
    expect(usage.groups?.some((entry) => entry.kind === "paseo")).toBe(true);
  });

  it("puts a child outside every workspace under Other", async () => {
    await startBusyChild();
    const sampler = createHostResourceSampler({ paseoHome: tmpdir() });

    const usage = await sampler.sample({ workspaces: [], agents: [] });

    expect(
      usage.groups?.find((entry) => entry.kind === "other")?.processCount,
    ).toBeGreaterThanOrEqual(1);
  });
});
