import type { HostResourceUsage } from "@getpaseo/protocol/messages";
import type { UsageTone } from "@/usage/types";

export const HOST_LOAD_WARNING_PERCENT = 80;
export const HOST_LOAD_DANGER_PERCENT = 90;

export type HostResourceDisk = HostResourceUsage["disks"][number];
export type HostResourceGroup = NonNullable<HostResourceUsage["groups"]>[number];

/** Normal below 80%, warning from 80%, danger from 90%. An unknown reading is normal. */
export function loadTone(percent: number | undefined): UsageTone {
  if (percent === undefined) return "default";
  if (percent >= HOST_LOAD_DANGER_PERCENT) return "danger";
  if (percent >= HOST_LOAD_WARNING_PERCENT) return "warning";
  return "default";
}

/** `part` as a share of `total`, or undefined when `total` is not a size. */
export function sharePercent(part: number, total: number): number | undefined {
  if (!(total > 0)) return undefined;
  return (part / total) * 100;
}

export function memoryUsedPercent(usage: HostResourceUsage): number | undefined {
  return sharePercent(usage.memory.usedBytes, usage.memory.totalBytes);
}

export function diskUsedPercent(disk: HostResourceDisk): number | undefined {
  return sharePercent(disk.totalBytes - disk.freeBytes, disk.totalBytes);
}

/** The fullest volume's used share: the one reading the overview shows for all disks. */
export function fullestDiskPercent(usage: HostResourceUsage): number | undefined {
  let fullest: number | undefined;
  for (const disk of usage.disks) {
    const percent = diskUsedPercent(disk);
    if (percent !== undefined && (fullest === undefined || percent > fullest)) fullest = percent;
  }
  return fullest;
}

/** Binary units: 1536 -> "1.5 KB". Under ten of a unit keeps one decimal. */
export function formatBytes(bytes: number, locale?: string): string {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unit > 0 && value < 10 ? 1 : 0,
  }).format(value);
  return `${formatted} ${units[unit]}`;
}

/** A whole percent, or "—" when the daemon could not read it. */
export function formatPercent(percent: number | undefined, locale?: string): string {
  if (percent === undefined) return "—";
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(percent)}%`;
}

/** A group's CPU as a share of one core, like `top`: 250 is two and a half cores. */
export function formatCoreShare(cpuPercent: number | undefined, locale?: string): string {
  return formatPercent(cpuPercent, locale);
}

export function formatLoadAverage(loadAverage: readonly number[] | undefined): string | null {
  if (!loadAverage || loadAverage.length === 0) return null;
  return loadAverage.map((value) => value.toFixed(2)).join(" / ");
}

export interface HostLoadHost {
  serverId: string;
  isConnected: boolean;
  supportsHostLoad: boolean;
}

/**
 * The host the sidebar item reads: the active workspace's host, else the first connected host
 * that reports load.
 */
export function resolveHostLoadHostId(input: {
  activeServerId: string | null;
  hosts: readonly HostLoadHost[];
}): string | null {
  const reporting = input.hosts.filter((host) => host.isConnected && host.supportsHostLoad);
  const active = reporting.find((host) => host.serverId === input.activeServerId);
  return (active ?? reporting[0])?.serverId ?? null;
}
