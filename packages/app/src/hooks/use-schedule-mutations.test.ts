import { QueryClient } from "@tanstack/react-query";
import type { ScheduleRun, ScheduleSummary } from "@getpaseo/protocol/schedule/types";
import { describe, expect, it } from "vitest";
import type {
  AggregatedSchedule,
  FetchAggregatedSchedulesResult,
  FetchAggregatedSchedulesState,
} from "@/schedules/aggregated-schedules";
import { schedulesQueryBaseKey } from "@/schedules/aggregated-schedules";
import { resolveAttentionRun, updateAggregatedSchedulesData } from "./use-schedule-mutations";

function schedule(overrides: Partial<AggregatedSchedule> = {}): AggregatedSchedule {
  const base: ScheduleSummary = {
    id: "schedule-1",
    name: "Nightly",
    prompt: "Run the task",
    cadence: { type: "every", everyMs: 60_000 },
    target: { type: "new-agent", config: { provider: "codex", cwd: "/tmp/project" } },
    status: "active",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    nextRunAt: "2026-07-02T01:00:00.000Z",
    lastRunAt: null,
    pausedAt: null,
    expiresAt: null,
    maxRuns: null,
  };
  return { ...base, serverId: "host-a", serverName: "Host A", ...overrides };
}

function pauseSchedules(schedules: AggregatedSchedule[]): AggregatedSchedule[] {
  return schedules.map((entry) => ({ ...entry, status: "paused" }));
}

function pauseAggregatedSchedules(
  current: FetchAggregatedSchedulesState | undefined,
): FetchAggregatedSchedulesState | undefined {
  return updateAggregatedSchedulesData(current, pauseSchedules);
}

describe("schedule mutation cache updates", () => {
  it("updates the canonical loaded data field", () => {
    const current: FetchAggregatedSchedulesResult = {
      status: "loaded",
      data: [schedule()],
      hostErrors: [],
    };

    const result = updateAggregatedSchedulesData(current, pauseSchedules);

    expect(result).toEqual({
      status: "loaded",
      data: [schedule({ status: "paused" })],
      hostErrors: [],
    });
  });

  it("leaves an empty cache entry empty", () => {
    const result = updateAggregatedSchedulesData(undefined, () => [schedule()]);

    expect(result).toBeUndefined();
  });

  it("leaves connecting cache entries untouched while updating loaded entries", () => {
    const queryClient = new QueryClient();
    const connectingKey = [...schedulesQueryBaseKey, "connecting"];
    const loadedKey = [...schedulesQueryBaseKey, "loaded"];
    const connecting = { status: "connecting" } as const;
    const loaded: FetchAggregatedSchedulesResult = {
      status: "loaded",
      data: [schedule()],
      hostErrors: [],
    };
    queryClient.setQueryData(connectingKey, connecting);
    queryClient.setQueryData(loadedKey, loaded);

    expect(() => {
      queryClient.setQueriesData<FetchAggregatedSchedulesState>(
        { queryKey: schedulesQueryBaseKey },
        pauseAggregatedSchedules,
      );
    }).not.toThrow();

    expect(queryClient.getQueryData(connectingKey)).toEqual(connecting);
    expect(queryClient.getQueryData(loadedKey)).toEqual({
      status: "loaded",
      data: [schedule({ status: "paused" })],
      hostErrors: [],
    });
  });
});

function missedRun(id: string): ScheduleRun {
  return {
    id,
    scheduledFor: "2026-07-01T09:00:00.000Z",
    startedAt: "2026-07-01T12:00:00.000Z",
    endedAt: "2026-07-01T12:00:00.000Z",
    status: "failed",
    agentId: null,
    workspaceId: null,
    output: null,
    error: "Didn't run",
    attention: { reason: "missed", message: null, resolvedAt: null },
  };
}

function attentionRunsOf(entry: AggregatedSchedule): ScheduleRun[] {
  return entry.attentionRuns ?? [];
}

function resolvedAtOf(run: ScheduleRun): string | null | undefined {
  return run.attention?.resolvedAt;
}

describe("resolveAttentionRun", () => {
  it("resolves only the named run on the named host", () => {
    const schedules = [
      schedule({ attentionRuns: [missedRun("run-1"), missedRun("run-2")] }),
      schedule({ serverId: "host-b", attentionRuns: [missedRun("run-1")] }),
    ];

    const result = resolveAttentionRun(
      schedules,
      { serverId: "host-a", scheduleId: "schedule-1", runId: "run-1" },
      "2026-07-01T12:05:00.000Z",
    );

    const resolvedAt = result.flatMap(attentionRunsOf).map(resolvedAtOf);
    expect(resolvedAt).toEqual(["2026-07-01T12:05:00.000Z", null, null]);
  });
});
