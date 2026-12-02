import { afterEach, describe, expect, it } from "vitest";
import { createHostLoadHistory } from "./host-load-history.js";

describe("createHostLoadHistory", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  function fixture() {
    let clock = 0;
    let busy = 0;
    let idle = 0;
    const history = createHostLoadHistory({
      intervalMs: 10_000,
      capacity: 3,
      now: () => clock,
      readCpu: () => ({ idle, total: busy + idle }),
      readMemory: async () => ({ totalBytes: 1000, usedBytes: 250 + clock / 100 }),
      readDisks: async (paths) => paths.map((path) => ({ path, totalBytes: 100, freeBytes: 40 })),
    });
    history.start({ diskPaths: async () => ["/data"] });
    cleanups.push(() => history.stop());
    function advance(ms: number, busyShare: number) {
      clock += ms;
      busy += ms * busyShare;
      idle += ms * (1 - busyShare);
    }
    return { history, advance };
  }

  it("records CPU over each interval and memory at each reading", async () => {
    const { history, advance } = fixture();
    advance(10_000, 0.75);
    await history.record();
    expect(history.snapshot()).toEqual({
      intervalMs: 10_000,
      memoryTotalBytes: 1000,
      points: [
        {
          at: 10_000,
          cpuPercent: 75,
          memoryUsedBytes: 350,
          disks: [{ path: "/data", totalBytes: 100, freeBytes: 40 }],
        },
      ],
    });
  });

  it("keeps only the newest readings", async () => {
    const { history, advance } = fixture();
    for (const share of [0.1, 0.2, 0.3, 0.4]) {
      advance(10_000, share);
      await history.record();
    }
    expect(history.snapshot().points.map((point) => point.cpuPercent)).toEqual([20, 30, 40]);
  });

  it("leaves CPU out when no time passed", async () => {
    const { history } = fixture();
    await history.record();
    expect(history.snapshot().points[0]).not.toHaveProperty("cpuPercent");
  });
});
