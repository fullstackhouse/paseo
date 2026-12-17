import { describe, expect, it } from "vitest";
import type { ScheduleRun } from "@getpaseo/protocol/schedule/types";
import {
  describeScheduleRun,
  describeScheduleRuns,
  resolveScheduleRunsSheetView,
} from "./schedule-runs";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

function run(overrides: Partial<ScheduleRun>): ScheduleRun {
  return {
    id: "run-1",
    scheduledFor: "2026-11-08T09:00:00.000Z",
    startedAt: "2026-11-08T09:00:00.000Z",
    endedAt: "2026-11-08T09:04:12.000Z",
    status: "succeeded",
    agentId: AGENT_ID,
    workspaceId: "ws-1",
    output: null,
    error: null,
    ...overrides,
  };
}

const NOW = new Date("2026-11-08T10:00:00.000Z");

describe("describeScheduleRun", () => {
  it("describes a finished run with its duration and agent", () => {
    const view = describeScheduleRun(run({}), NOW);
    expect(view.badge).toEqual({ label: "Succeeded", variant: "success" });
    expect(view.durationLabel).toBe("Took 4m 12s");
    expect(view.error).toBeNull();
    expect(view.agentId).toBe(AGENT_ID);
    expect(view.workspaceId).toBe("ws-1");
  });

  it("counts a running run's duration up to now", () => {
    const view = describeScheduleRun(
      run({ status: "running", endedAt: null, startedAt: "2026-11-08T09:58:30.000Z" }),
      NOW,
    );
    expect(view.badge.label).toBe("Running");
    expect(view.durationLabel).toBe("Running for 1m 30s");
  });

  it("shows the error only for failed runs", () => {
    expect(describeScheduleRun(run({ status: "failed", error: " boom " }), NOW).error).toBe("boom");
    expect(describeScheduleRun(run({ status: "failed", error: "  " }), NOW).error).toBeNull();
    expect(describeScheduleRun(run({ error: "stale" }), NOW).error).toBeNull();
  });

  it("keeps the agent's final message as the run's report", () => {
    expect(describeScheduleRun(run({ output: "\n## Done\n" }), NOW).output).toBe("## Done");
    expect(describeScheduleRun(run({ output: " " }), NOW).output).toBeNull();
    expect(describeScheduleRun(run({ output: null }), NOW).output).toBeNull();
  });

  it("marks a run that needs you until its attention is resolved", () => {
    const flagged = run({
      attention: { reason: "plugin", message: " 2 open asks ", resolvedAt: null },
    });
    expect(describeScheduleRun(flagged, NOW).badge).toEqual({
      label: "Needs you",
      variant: "warning",
    });
    expect(describeScheduleRun(flagged, NOW).attentionMessage).toBe("2 open asks");

    const resolved = run({
      attention: { reason: "plugin", message: "2 open asks", resolvedAt: NOW.toISOString() },
    });
    expect(describeScheduleRun(resolved, NOW).badge.label).toBe("Succeeded");
    expect(describeScheduleRun(resolved, NOW).attentionMessage).toBeNull();
  });

  it("shows a failed run that needs you through its error, not twice", () => {
    const failed = describeScheduleRun(
      run({
        status: "failed",
        error: "boom",
        attention: { reason: "failed", message: "boom", resolvedAt: null },
      }),
      NOW,
    );
    expect(failed.badge.label).toBe("Needs you");
    expect(failed.error).toBe("boom");
    expect(failed.attentionMessage).toBeNull();
  });

  it("treats a missing workspace as null", () => {
    expect(describeScheduleRun(run({ workspaceId: undefined }), NOW).workspaceId).toBeNull();
  });
});

describe("describeScheduleRuns", () => {
  it("orders runs newest-first", () => {
    const views = describeScheduleRuns(
      [
        run({ id: "old", startedAt: "2026-11-01T09:00:00.000Z" }),
        run({ id: "new", startedAt: "2026-11-08T09:00:00.000Z" }),
      ],
      NOW,
    );
    expect(views.map((view) => view.id)).toEqual(["new", "old"]);
  });
});

describe("resolveScheduleRunsSheetView", () => {
  const views = describeScheduleRuns([run({ id: "run-1" })], NOW);

  it("waits for the run it opened on while that run hasn't loaded", () => {
    const view = resolveScheduleRunsSheetView({
      runs: views,
      selectedRunId: "run-2",
      awaitingRunId: "run-2",
      isError: false,
    });
    expect(view).toEqual({ kind: "loading" });
  });

  it("opens the run once it loads", () => {
    const loaded = describeScheduleRuns([run({ id: "run-1" }), run({ id: "run-2" })], NOW);
    const view = resolveScheduleRunsSheetView({
      runs: loaded,
      selectedRunId: "run-2",
      awaitingRunId: "run-2",
      isError: false,
    });
    expect(view).toMatchObject({ kind: "run", run: { id: "run-2" } });
  });

  it("shows the list when the loaded runs don't have it", () => {
    const view = resolveScheduleRunsSheetView({
      runs: views,
      selectedRunId: "run-2",
      awaitingRunId: null,
      isError: false,
    });
    expect(view).toEqual({ kind: "list", runs: views });
  });

  it("shows the list after Back, even while still waiting", () => {
    const view = resolveScheduleRunsSheetView({
      runs: views,
      selectedRunId: null,
      awaitingRunId: "run-2",
      isError: false,
    });
    expect(view).toEqual({ kind: "list", runs: views });
  });

  it("shows a failed load instead of waiting", () => {
    const view = resolveScheduleRunsSheetView({
      runs: null,
      selectedRunId: "run-2",
      awaitingRunId: "run-2",
      isError: true,
    });
    expect(view).toEqual({ kind: "error" });
  });

  it("shows the loader before anything loads, and an empty history", () => {
    const base = { selectedRunId: null, awaitingRunId: null, isError: false };
    expect(resolveScheduleRunsSheetView({ ...base, runs: null })).toEqual({ kind: "loading" });
    expect(resolveScheduleRunsSheetView({ ...base, runs: [] })).toEqual({ kind: "empty" });
  });
});
