import { describe, expect, it } from "vitest";
import {
  diskUsedPercent,
  formatBytes,
  formatCoreShare,
  formatLoadAverage,
  formatPercent,
  fullestDiskPercent,
  loadTone,
  resolveHostLoadHostId,
  sharePercent,
} from "./model";

const usage = (disks: { totalBytes: number; freeBytes: number }[]) =>
  ({
    sampledAt: "2026-12-02T00:00:00.000Z",
    cpu: { cores: 8 },
    memory: { totalBytes: 100, usedBytes: 50 },
    disks: disks.map((disk, index) => ({ path: `/v${index}`, ...disk })),
  }) as Parameters<typeof fullestDiskPercent>[0];

describe("loadTone", () => {
  it("is normal below 80, warning from 80, danger from 90", () => {
    expect(loadTone(0)).toBe("default");
    expect(loadTone(79.9)).toBe("default");
    expect(loadTone(80)).toBe("warning");
    expect(loadTone(89.9)).toBe("warning");
    expect(loadTone(90)).toBe("danger");
    expect(loadTone(100)).toBe("danger");
  });

  it("treats an unknown reading as normal", () => {
    expect(loadTone(undefined)).toBe("default");
  });
});

describe("percentages", () => {
  it("is unknown when the total is not a size", () => {
    expect(sharePercent(1, 0)).toBeUndefined();
    expect(diskUsedPercent({ path: "/", totalBytes: 0, freeBytes: 0 })).toBeUndefined();
  });

  it("computes a disk's used share", () => {
    expect(diskUsedPercent({ path: "/", totalBytes: 200, freeBytes: 50 })).toBe(75);
  });

  it("reads the fullest disk, or nothing without disks", () => {
    expect(
      fullestDiskPercent(
        usage([
          { totalBytes: 100, freeBytes: 50 },
          { totalBytes: 100, freeBytes: 5 },
        ]),
      ),
    ).toBe(95);
    expect(fullestDiskPercent(usage([]))).toBeUndefined();
  });
});

describe("formatting", () => {
  it("formats bytes in binary units", () => {
    expect(formatBytes(0, "en")).toBe("0 B");
    expect(formatBytes(1536, "en")).toBe("1.5 KB");
    expect(formatBytes(12 * 1024 ** 3, "en")).toBe("12 GB");
    expect(formatBytes(5.25 * 1024 ** 4, "en")).toBe("5.3 TB");
  });

  it("shows an unknown percent as a dash, never zero", () => {
    expect(formatPercent(undefined, "en")).toBe("—");
    expect(formatPercent(0, "en")).toBe("0%");
    expect(formatPercent(33.6, "en")).toBe("34%");
  });

  it("shows a group's CPU as a share of one core", () => {
    expect(formatCoreShare(250, "en")).toBe("250%");
    expect(formatCoreShare(undefined, "en")).toBe("—");
  });

  it("joins load averages, or says nothing without them", () => {
    expect(formatLoadAverage([1.5, 0.25, 0.1])).toBe("1.50 / 0.25 / 0.10");
    expect(formatLoadAverage(undefined)).toBeNull();
    expect(formatLoadAverage([])).toBeNull();
  });
});

describe("resolveHostLoadHostId", () => {
  const host = (serverId: string, isConnected = true, supportsHostLoad = true) => ({
    serverId,
    isConnected,
    supportsHostLoad,
  });

  it("prefers the active workspace's host", () => {
    expect(resolveHostLoadHostId({ activeServerId: "b", hosts: [host("a"), host("b")] })).toBe("b");
  });

  it("falls to the first connected host that reports load", () => {
    expect(
      resolveHostLoadHostId({
        activeServerId: "b",
        hosts: [host("a", false), host("b", true, false), host("c"), host("d")],
      }),
    ).toBe("c");
  });

  it("is null when no host reports load", () => {
    expect(
      resolveHostLoadHostId({ activeServerId: null, hosts: [host("a", true, false)] }),
    ).toBeNull();
  });
});
