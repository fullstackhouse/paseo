import { execFile } from "node:child_process";
import { readFile, readlink, stat, statfs } from "node:fs/promises";
import { cpus, freemem, loadavg, totalmem } from "node:os";
import { promisify } from "node:util";
import type { HostResourceUsage } from "@getpaseo/protocol/messages";
import { listTerminalWorkerRecords } from "../../terminal/terminal-worker-record.js";
import {
  collectDescendants,
  matchWorkspace,
  parseLsofCwdOutput,
  parseProcStatCpuSeconds,
  parsePsOutput,
  parseVmStatUsedBytes,
  type ProcessRow,
  type WorkspacePath,
} from "./parse.js";

const execFileAsync = promisify(execFile);

/** A baseline older than this is no live window; the sampler measures a fresh one instead. */
const MAX_BASELINE_AGE_MS = 30_000;
/** Below this the window is too short for a stable percentage; reuse the last result. */
const MIN_WINDOW_MS = 1_000;
/** Window measured when there is no usable baseline, so the first read still has CPU numbers. */
const PRIME_WINDOW_MS = 1_000;

type HostResourceGroup = NonNullable<HostResourceUsage["groups"]>[number];

export interface HostResourceWorkspace {
  workspaceId: string;
  name: string;
  cwd: string;
  worktreeRoot: string | null;
}

export interface HostResourceAgent {
  workspaceId?: string;
  lifecycle: string;
}

export interface HostResourceSampleInput {
  workspaces: HostResourceWorkspace[];
  agents: HostResourceAgent[];
}

export interface HostResourceSampler {
  sample(input: HostResourceSampleInput): Promise<HostResourceUsage>;
}

export interface CpuTimes {
  idle: number;
  total: number;
}

interface Capture {
  at: number;
  cpu: CpuTimes | undefined;
  processes: ProcessRow[] | undefined;
}

export interface HostResourceSamplerOptions {
  paseoHome: string;
  platform?: NodeJS.Platform;
  daemonPid?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export function createHostResourceSampler(
  options: HostResourceSamplerOptions,
): HostResourceSampler {
  const platform = options.platform ?? process.platform;
  const daemonPid = options.daemonPid ?? process.pid;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let baseline: Capture | null = null;
  let last: { at: number; usage: HostResourceUsage } | null = null;
  let inFlight: Promise<HostResourceUsage> | null = null;

  async function capture(): Promise<Capture> {
    return {
      at: now(),
      cpu: readCpuTimes(),
      processes: platform === "win32" ? undefined : await readProcesses(platform),
    };
  }

  async function measure(input: HostResourceSampleInput): Promise<HostResourceUsage> {
    let previous = baseline;
    if (!previous || now() - previous.at > MAX_BASELINE_AGE_MS) {
      previous = await capture();
      await sleep(PRIME_WINDOW_MS);
    }
    const current = await capture();
    baseline = current;
    const windowSeconds = Math.max(0.001, (current.at - previous.at) / 1000);

    const [memory, disks, groups] = await Promise.all([
      readMemory(platform),
      readDisks([options.paseoHome, ...input.workspaces.map((workspace) => workspace.cwd)]),
      current.processes
        ? buildGroups({
            input,
            previous: previous.processes ?? [],
            current: current.processes,
            windowSeconds,
            roots: [daemonPid, ...(await readTerminalWorkerPids(options.paseoHome))],
            platform,
          })
        : Promise.resolve(undefined),
    ]);

    const loadAverage = platform === "win32" ? undefined : loadavg();
    const usagePercent = cpuUsagePercent(previous.cpu, current.cpu);
    return {
      sampledAt: new Date(current.at).toISOString(),
      cpu: {
        cores: cpus().length,
        ...(usagePercent === undefined ? {} : { usagePercent }),
        ...(loadAverage ? { loadAverage } : {}),
      },
      memory,
      disks,
      ...(groups ? { groups } : {}),
    };
  }

  return {
    async sample(input) {
      if (last && now() - last.at < MIN_WINDOW_MS) return last.usage;
      if (inFlight) return inFlight;
      inFlight = measure(input)
        .then((usage) => {
          last = { at: now(), usage };
          return usage;
        })
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    },
  };
}

let defaultSampler: { paseoHome: string; sampler: HostResourceSampler } | null = null;

/** One sampler per daemon process, so every client reads the same CPU baseline. */
export function getHostResourceSampler(paseoHome: string): HostResourceSampler {
  if (defaultSampler?.paseoHome !== paseoHome) {
    defaultSampler = { paseoHome, sampler: createHostResourceSampler({ paseoHome }) };
  }
  return defaultSampler.sampler;
}

export function readCpuTimes(): CpuTimes | undefined {
  const perCore = cpus();
  if (perCore.length === 0) return undefined;
  let idle = 0;
  let total = 0;
  for (const core of perCore) {
    const { user, nice, sys, idle: coreIdle, irq } = core.times;
    idle += coreIdle;
    total += user + nice + sys + coreIdle + irq;
  }
  return { idle, total };
}

export function cpuUsagePercent(
  previous: CpuTimes | undefined,
  current: CpuTimes | undefined,
): number | undefined {
  if (!previous || !current) return undefined;
  const total = current.total - previous.total;
  const idle = current.idle - previous.idle;
  if (total <= 0 || idle < 0) return undefined;
  return roundTenth(Math.min(100, Math.max(0, ((total - idle) / total) * 100)));
}

export async function readMemory(platform: NodeJS.Platform): Promise<HostResourceUsage["memory"]> {
  const totalBytes = totalmem();
  if (platform === "darwin") {
    const output = await runTool("/usr/bin/vm_stat", []);
    const used = output === undefined ? undefined : parseVmStatUsedBytes(output);
    if (used !== undefined) return { totalBytes, usedBytes: Math.min(totalBytes, used) };
  }
  return { totalBytes, usedBytes: Math.max(0, totalBytes - freemem()) };
}

export async function readDisks(paths: string[]): Promise<HostResourceUsage["disks"]> {
  const byDevice = new Map<number, string>();
  for (const candidate of paths) {
    const device = await stat(candidate).then(
      (stats) => stats.dev,
      () => undefined,
    );
    if (device === undefined) continue;
    const known = byDevice.get(device);
    if (known === undefined || candidate.length < known.length) byDevice.set(device, candidate);
  }
  const disks: HostResourceUsage["disks"] = [];
  for (const diskPath of byDevice.values()) {
    const stats = await statfs(diskPath).catch(() => undefined);
    if (!stats) continue;
    disks.push({
      path: diskPath,
      totalBytes: stats.blocks * stats.bsize,
      freeBytes: stats.bavail * stats.bsize,
    });
  }
  return disks;
}

async function readProcesses(platform: NodeJS.Platform): Promise<ProcessRow[] | undefined> {
  const output = await runTool("ps", ["-axo", "pid=,ppid=,rss=,time="]);
  if (output === undefined) return undefined;
  const rows = parsePsOutput(output);
  if (platform !== "linux") return rows;
  // Linux `ps` reports CPU time in whole seconds, too coarse for a one-second window.
  await Promise.all(
    rows.map(async (row) => {
      const procStat = await readFile(`/proc/${row.pid}/stat`, "utf8").catch(() => undefined);
      const cpuSeconds = procStat === undefined ? undefined : parseProcStatCpuSeconds(procStat);
      if (cpuSeconds !== undefined) row.cpuSeconds = cpuSeconds;
    }),
  );
  return rows;
}

async function readTerminalWorkerPids(paseoHome: string): Promise<number[]> {
  try {
    const records = await listTerminalWorkerRecords(paseoHome);
    return [...new Set(records.flatMap((file) => ("record" in file ? [file.record.pid] : [])))];
  } catch {
    return [];
  }
}

async function readCwds(pids: number[], platform: NodeJS.Platform): Promise<Map<number, string>> {
  if (pids.length === 0) return new Map();
  if (platform === "linux") {
    const entries = await Promise.all(
      pids.map(async (pid) => {
        const cwd = await readlink(`/proc/${pid}/cwd`).catch(() => undefined);
        return cwd === undefined ? null : ([pid, cwd] as const);
      }),
    );
    return new Map(entries.filter((entry) => entry !== null));
  }
  const output = await runTool("lsof", ["-a", "-d", "cwd", "-Fn", "-p", pids.join(",")]);
  return output === undefined ? new Map() : parseLsofCwdOutput(output);
}

async function buildGroups(params: {
  input: HostResourceSampleInput;
  previous: ProcessRow[];
  current: ProcessRow[];
  windowSeconds: number;
  roots: number[];
  platform: NodeJS.Platform;
}): Promise<HostResourceGroup[]> {
  const { input, previous, current, windowSeconds, roots, platform } = params;
  const rootSet = new Set(roots);
  const tracked = collectDescendants(current, roots);
  const children = [...tracked].filter((pid) => !rootSet.has(pid));
  const cwds = await readCwds(children, platform);
  const previousCpu = new Map(previous.map((row) => [row.pid, row.cpuSeconds]));
  const workspacePaths: WorkspacePath[] = input.workspaces.flatMap((workspace) => [
    { workspaceId: workspace.workspaceId, path: workspace.cwd },
    ...(workspace.worktreeRoot
      ? [{ workspaceId: workspace.workspaceId, path: workspace.worktreeRoot }]
      : []),
  ]);

  interface Totals {
    cpuSeconds: number;
    rssBytes: number;
    processCount: number;
  }
  const totals = new Map<string, Totals>();
  function add(key: string, row: ProcessRow) {
    const entry = totals.get(key) ?? { cpuSeconds: 0, rssBytes: 0, processCount: 0 };
    // A pid with no baseline started inside the window, so all its CPU time is recent.
    entry.cpuSeconds += Math.max(0, row.cpuSeconds - (previousCpu.get(row.pid) ?? 0));
    entry.rssBytes += row.rssBytes;
    entry.processCount += 1;
    totals.set(key, entry);
  }
  for (const row of current) {
    if (!tracked.has(row.pid)) continue;
    if (rootSet.has(row.pid)) {
      add("paseo", row);
      continue;
    }
    const cwd = cwds.get(row.pid);
    const workspaceId = cwd === undefined ? null : matchWorkspace(cwd, workspacePaths);
    add(workspaceId === null ? "other" : `workspace:${workspaceId}`, row);
  }

  const runningAgents = new Map<string, number>();
  for (const agent of input.agents) {
    if (agent.lifecycle !== "running" || !agent.workspaceId) continue;
    runningAgents.set(agent.workspaceId, (runningAgents.get(agent.workspaceId) ?? 0) + 1);
  }

  const groups: HostResourceGroup[] = [];
  function toGroup(entry: Totals | undefined) {
    return {
      cpuPercent: roundTenth(((entry?.cpuSeconds ?? 0) / windowSeconds) * 100),
      rssBytes: entry?.rssBytes ?? 0,
      processCount: entry?.processCount ?? 0,
    };
  }
  for (const workspace of input.workspaces) {
    const entry = totals.get(`workspace:${workspace.workspaceId}`);
    const agents = runningAgents.get(workspace.workspaceId) ?? 0;
    if (!entry && agents === 0) continue;
    groups.push({
      kind: "workspace",
      workspaceId: workspace.workspaceId,
      name: workspace.name,
      ...toGroup(entry),
      runningAgents: agents,
    });
  }
  for (const kind of ["paseo", "other"] as const) {
    const entry = totals.get(kind);
    if (!entry) continue;
    groups.push({
      kind,
      name: kind === "paseo" ? "Paseo" : "Other",
      ...toGroup(entry),
      runningAgents: 0,
    });
  }
  return groups.sort((a, b) => (b.cpuPercent ?? 0) - (a.cpuPercent ?? 0));
}

async function runTool(file: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(file, args, {
      encoding: "utf8",
      timeout: 5_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    // lsof exits 1 when one of the pids exited in the meantime; its output is still good.
    const stdout = (error as { stdout?: unknown }).stdout;
    return typeof stdout === "string" && stdout.length > 0 ? stdout : undefined;
  }
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}
