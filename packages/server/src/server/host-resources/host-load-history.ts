import type { HostResourceHistory, HostResourceUsage } from "@getpaseo/protocol/messages";
import {
  cpuUsagePercent,
  readCpuTimes,
  readDisks,
  readMemory,
  type CpuTimes,
} from "./host-resource-sampler.js";

const DEFAULT_INTERVAL_MS = 10_000;
/** One hour at the default interval. */
const DEFAULT_CAPACITY = 360;

type HostResourceHistoryPoint = HostResourceHistory["points"][number];

export interface HostLoadHistory {
  /** `diskPaths` lists the paths whose volumes to record: Paseo's home and each workspace. */
  start(options: { diskPaths: () => Promise<string[]> }): void;
  stop(): void;
  /** Takes one reading now. The timer calls this; tests call it directly. */
  record(): Promise<void>;
  snapshot(): HostResourceHistory;
}

export interface HostLoadHistoryOptions {
  intervalMs?: number;
  capacity?: number;
  now?: () => number;
  readCpu?: () => CpuTimes | undefined;
  readMemory?: () => Promise<HostResourceUsage["memory"]>;
  readDisks?: (paths: string[]) => Promise<HostResourceUsage["disks"]>;
}

/**
 * Host CPU, memory and disks every `intervalMs`, kept in memory for the last `capacity` readings, so a
 * client opening a host's Load page sees the recent past. Host-wide numbers only: no process
 * scan, so the always-on cost is one `os.cpus()` call, a `stat` per path and `statfs` per volume,
 * and on macOS one `vm_stat`.
 */
export function createHostLoadHistory(options: HostLoadHistoryOptions = {}): HostLoadHistory {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const capacity = options.capacity ?? DEFAULT_CAPACITY;
  const now = options.now ?? Date.now;
  const readCpu = options.readCpu ?? readCpuTimes;
  const readMem = options.readMemory ?? (() => readMemory(process.platform));
  const readVolumes = options.readDisks ?? readDisks;
  let diskPaths: () => Promise<string[]> = async () => [];
  const points: HostResourceHistoryPoint[] = [];
  let memoryTotalBytes = 0;
  let previousCpu = readCpu();
  let timer: NodeJS.Timeout | null = null;

  async function record(): Promise<void> {
    const cpu = readCpu();
    const [memory, disks] = await Promise.all([
      readMem(),
      diskPaths().then(readVolumes, () => undefined),
    ]);
    const cpuPercent = cpuUsagePercent(previousCpu, cpu);
    previousCpu = cpu;
    memoryTotalBytes = memory.totalBytes;
    points.push({
      at: now(),
      ...(cpuPercent === undefined ? {} : { cpuPercent }),
      memoryUsedBytes: memory.usedBytes,
      ...(disks ? { disks } : {}),
    });
    if (points.length > capacity) points.splice(0, points.length - capacity);
  }

  return {
    start(startOptions) {
      if (timer) return;
      diskPaths = startOptions.diskPaths;
      previousCpu = readCpu();
      timer = setInterval(() => {
        // A failed reading leaves a gap; the next tick tries again.
        record().catch(() => undefined);
      }, intervalMs);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    record,
    snapshot() {
      return { intervalMs, memoryTotalBytes, points: [...points] };
    },
  };
}

let defaultHistory: HostLoadHistory | null = null;

/** One history per daemon process, started with the daemon. */
export function getHostLoadHistory(): HostLoadHistory {
  defaultHistory ??= createHostLoadHistory();
  return defaultHistory;
}
