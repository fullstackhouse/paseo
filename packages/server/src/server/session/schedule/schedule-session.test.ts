import { describe, expect, it } from "vitest";
import pino from "pino";
import { ScheduleSession } from "./schedule-session.js";
import { createStub } from "../../test-utils/class-mocks.js";
import { findByType } from "../../test-utils/session-stubs.js";
import type { SessionOutboundMessage } from "../../messages.js";
import type { ScheduleService } from "../../schedule/service.js";

function makeSession(schedule: { [K in keyof ScheduleService]?: unknown }) {
  const emitted: SessionOutboundMessage[] = [];
  const session = new ScheduleSession({
    host: { emit: (message) => emitted.push(message) },
    scheduleService: createStub<ScheduleService>(schedule),
    logger: pino({ level: "silent" }),
  });
  return { session, emitted };
}

describe("ScheduleSession", () => {
  it("schedule/create returns a summary with the runs stripped", async () => {
    const stored = {
      id: "s1",
      name: null,
      prompt: "p",
      cadence: { type: "every" as const, everyMs: 1000 },
      target: { type: "agent" as const, agentId: "a" },
      status: "active" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      nextRunAt: null,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs: [
        {
          id: "run-1",
          scheduledFor: "2026-01-01T00:00:00.000Z",
          startedAt: "2026-01-01T00:00:00.000Z",
          endedAt: null,
          status: "running" as const,
          agentId: null,
          output: null,
          error: null,
        },
      ],
    };
    const { session, emitted } = makeSession({ create: async () => stored });

    await session.handleScheduleCreateRequest({
      type: "schedule/create",
      requestId: "sc1",
      prompt: "p",
      cadence: { type: "every", everyMs: 1000 },
      target: { type: "agent", agentId: "a" },
    });

    const response = findByType(emitted, "schedule/create/response");
    expect(response?.payload.schedule).toBeDefined();
    expect(response?.payload.schedule).not.toHaveProperty("runs");
    expect(response?.payload.schedule.id).toBe("s1");
  });

  it("schedule/create remaps a self target to an agent target before creating", async () => {
    let received: Parameters<ScheduleService["create"]>[0] | undefined;
    const stored = {
      id: "s2",
      name: null,
      prompt: "p",
      cadence: { type: "every" as const, everyMs: 1000 },
      target: { type: "agent" as const, agentId: "agent-9" },
      status: "active" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      nextRunAt: null,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs: [],
    };
    const { session, emitted } = makeSession({
      create: async (input: Parameters<ScheduleService["create"]>[0]) => {
        received = input;
        return stored;
      },
    });

    await session.handleScheduleCreateRequest({
      type: "schedule/create",
      requestId: "sc2",
      prompt: "p",
      cadence: { type: "every", everyMs: 1000 },
      target: { type: "self", agentId: "agent-9" },
    });

    expect(received?.target).toEqual({ type: "agent", agentId: "agent-9" });
    expect(findByType(emitted, "schedule/create/response")?.payload.error).toBeNull();
  });

  it("schedule/list carries the newest run, by start, without its output", async () => {
    const run = (id: string, startedAt: string) => ({
      id,
      scheduledFor: startedAt,
      startedAt,
      endedAt: startedAt,
      status: "failed" as const,
      agentId: null,
      workspaceId: null,
      output: `output of ${id}`,
      error: `error of ${id}`,
    });
    const schedule = (id: string, runs: ReturnType<typeof run>[]) => ({
      id,
      name: null,
      prompt: "p",
      cadence: { type: "every" as const, everyMs: 1000 },
      target: { type: "agent" as const, agentId: "a" },
      status: "active" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      nextRunAt: null,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs,
    });
    const { session, emitted } = makeSession({
      list: async () => [
        schedule("with-runs", [
          run("run-2", "2026-01-02T00:00:00.000Z"),
          run("run-3", "2026-01-03T00:00:00.000Z"),
          run("run-1", "2026-01-01T00:00:00.000Z"),
        ]),
        schedule("never-ran", []),
      ],
    });

    await session.handleScheduleListRequest({ type: "schedule/list", requestId: "sl1" });

    const [withRuns, neverRan] = findByType(emitted, "schedule/list/response")!.payload.schedules;
    const { output: _output, ...newestWithoutOutput } = run("run-3", "2026-01-03T00:00:00.000Z");
    expect(withRuns?.lastRun).toEqual(newestWithoutOutput);
    expect(neverRan?.lastRun).toBeNull();
  });

  it("passes a description through on create, and a null one through on update", async () => {
    const stored = {
      id: "s3",
      name: null,
      description: "Keeps CI green.",
      prompt: "p",
      cadence: { type: "every" as const, everyMs: 1000 },
      target: { type: "agent" as const, agentId: "a" },
      status: "active" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      nextRunAt: null,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs: [],
    };
    let created: Parameters<ScheduleService["create"]>[0] | undefined;
    let updated: Parameters<ScheduleService["update"]>[0] | undefined;
    const { session } = makeSession({
      create: async (input: Parameters<ScheduleService["create"]>[0]) => {
        created = input;
        return stored;
      },
      update: async (input: Parameters<ScheduleService["update"]>[0]) => {
        updated = input;
        return stored;
      },
    });

    await session.handleScheduleCreateRequest({
      type: "schedule/create",
      requestId: "sc3",
      prompt: "p",
      description: "Keeps CI green.",
      cadence: { type: "every", everyMs: 1000 },
      target: { type: "agent", agentId: "a" },
    });
    await session.handleScheduleUpdateRequest({
      type: "schedule/update",
      requestId: "su3",
      scheduleId: "s3",
      description: null,
    });

    expect(created?.description).toBe("Keeps CI green.");
    expect(updated).toEqual({ id: "s3", description: null });
  });
});
