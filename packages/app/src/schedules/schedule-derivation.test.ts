import { i18n } from "@/i18n/i18next";
import type { ScheduleSummary } from "@getpaseo/protocol/schedule/types";
import { describe, expect, it } from "vitest";
import { resolveSchedule, scheduleBucket, type ScheduleTargetAgent } from "./schedule-derivation";

const NOW = Date.parse("2026-07-02T00:00:00.000Z");
const AGENT_ID = "00000000-0000-4000-8000-000000000000";

function makeSchedule(overrides: Partial<ScheduleSummary>): ScheduleSummary {
  return {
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
    ...overrides,
  };
}

function resolve(
  schedule: ScheduleSummary,
  options?: {
    agents?: Array<[string, ScheduleTargetAgent]>;
    projects?: Array<[string, string]>;
    agentDataLoaded?: boolean;
  },
) {
  return resolveSchedule({
    schedule,
    serverId: "host-1",
    now: NOW,
    agentsByKey: new Map(options?.agents ?? []),
    projectNameByCwd: new Map(options?.projects ?? []),
    agentDataLoaded: options?.agentDataLoaded ?? true,
    t: i18n.t,
  });
}

describe("resolveSchedule state", () => {
  it("keeps active and paused schedules runnable", () => {
    expect(resolve(makeSchedule({ status: "active" })).state).toBe("active");
    expect(resolve(makeSchedule({ status: "paused" })).state).toBe("paused");
    expect(scheduleBucket("active")).toBe("runnable");
    expect(scheduleBucket("paused")).toBe("runnable");
  });

  it("treats a past expiresAt as expired regardless of status", () => {
    const result = resolve(
      makeSchedule({ status: "active", expiresAt: "2026-07-01T00:00:00.000Z" }),
    );
    expect(result.state).toBe("expired");
    expect(result.bucket).toBe("ended");
  });

  it("ignores an unparseable expiresAt", () => {
    expect(resolve(makeSchedule({ expiresAt: "not-a-date" })).state).toBe("active");
  });

  it("derives finished only from completed-and-not-expired", () => {
    expect(resolve(makeSchedule({ status: "completed" })).state).toBe("finished");
    expect(
      resolve(makeSchedule({ status: "completed", expiresAt: "2026-07-01T00:00:00.000Z" })).state,
    ).toBe("expired");
  });

  it("marks an agent target gone when the client has no such agent", () => {
    const schedule = makeSchedule({ target: { type: "agent", agentId: AGENT_ID } });
    expect(resolve(schedule).state).toBe("targetGone");
    expect(resolve(schedule).bucket).toBe("runnable");
  });

  it("does not claim gone before the agent directory has loaded", () => {
    const schedule = makeSchedule({ target: { type: "agent", agentId: AGENT_ID } });
    expect(resolve(schedule, { agentDataLoaded: false }).state).toBe("active");
  });

  it("prefers target-gone over the raw paused/completed status for a live agent target", () => {
    const paused = makeSchedule({
      status: "paused",
      target: { type: "agent", agentId: AGENT_ID },
    });
    expect(resolve(paused).state).toBe("targetGone");
  });

  it("never claims a new-agent cwd is gone", () => {
    expect(resolve(makeSchedule({ status: "active" })).state).toBe("active");
  });
});

describe("resolveSchedule provider and project", () => {
  const agent = (overrides: Partial<ScheduleTargetAgent> = {}): ScheduleTargetAgent => ({
    provider: "claude",
    cwd: null,
    projectName: null,
    ...overrides,
  });
  const heartbeat = () => makeSchedule({ target: { type: "agent", agentId: AGENT_ID } });

  it("puts a heartbeat under the project its agent was placed in", () => {
    const result = resolve(heartbeat(), {
      agents: [[`host-1:${AGENT_ID}`, agent({ cwd: "/wt/fix-build", projectName: "orbit" })]],
    });
    expect(result.provider).toBe("claude");
    expect(result.project).toEqual({ name: "orbit", path: null, isProjectRoot: true });
  });

  it("places an unplaced heartbeat by its agent's folder", () => {
    const result = resolve(heartbeat(), {
      agents: [[`host-1:${AGENT_ID}`, agent({ cwd: "/tmp/project" })]],
      projects: [["host-1:/tmp/project", "My Project"]],
    });
    expect(result.project).toEqual({
      name: "My Project",
      path: "/tmp/project",
      isProjectRoot: true,
    });
  });

  it("lists a heartbeat whose agent is gone under no project, with no glyph", () => {
    const result = resolve(heartbeat());
    expect(result.provider).toBeNull();
    expect(result.project).toEqual({ name: null, path: null, isProjectRoot: false });
  });

  it("names a new-agent cwd by matched project, else by its folder", () => {
    const matched = makeSchedule({
      target: { type: "new-agent", config: { provider: "codex", cwd: "/tmp/project" } },
    });
    const placed = resolve(matched, { projects: [["host-1:/tmp/project", "My Project"]] });
    expect(placed.provider).toBe("codex");
    expect(placed.project).toEqual({
      name: "My Project",
      path: "/tmp/project",
      isProjectRoot: true,
    });

    const unmatched = makeSchedule({
      target: {
        type: "new-agent",
        config: { provider: "codex", cwd: "/Users/alex/.local/share/routines/ledger/" },
      },
    });
    expect(resolve(unmatched).project).toEqual({
      name: "ledger",
      path: "~/.local/share/routines/ledger/",
      isProjectRoot: false,
    });
  });
});
