import { resolve } from "node:path";
import { Command } from "commander";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import { selectDaemonTarget } from "../../utils/daemon-target.js";
import { runCreateCommand } from "./create.js";
import { runUpdateCommand } from "./update.js";

import {
  compileEveryPresetToCron,
  parseScheduleCreateInput,
  parseScheduleUpdateInput,
} from "./shared.js";
import { createScheduleInspectRows } from "./schema.js";

const scheduleCreate = vi.fn();
const scheduleUpdate = vi.fn();
const scheduleInspect = vi.fn();
let hostFeatures: Record<string, boolean> = {};
let hostProfiles: AgentProfile[] = [];

vi.mock("../../utils/client.js", () => ({
  connectToDaemon: vi.fn(async () => ({
    scheduleCreate,
    scheduleUpdate,
    scheduleInspect,
    getLastServerInfoMessage: () => ({ features: hostFeatures }),
    getDaemonConfig: async () => ({ config: { agentProfiles: hostProfiles } }),
    close: async () => {},
  })),
  getDaemonHost: vi.fn(() => "ws://127.0.0.1:6767"),
}));

const baseOptions = {
  daemonTarget: selectDaemonTarget({ home: process.cwd() }, {}),
  prompt: "do the thing",
  every: "5m",
  provider: "claude",
};

const baseCron = {
  daemonTarget: selectDaemonTarget({ home: process.cwd() }, {}),
  prompt: "do the thing",
  cron: "0 9 * * *",
  provider: "claude",
};

describe("parseScheduleCreateInput cwd/host validation", () => {
  test("no host, no cwd → defaults to process.cwd()", () => {
    const input = parseScheduleCreateInput(baseOptions);
    expect(input.target).toEqual({
      type: "new-agent",
      config: { provider: "claude", cwd: process.cwd() },
    });
  });

  test("no host, with cwd → uses provided cwd", () => {
    const input = parseScheduleCreateInput({ ...baseOptions, cwd: "/some/other/path" });
    expect(input.target).toEqual({
      type: "new-agent",
      config: { provider: "claude", cwd: "/some/other/path" },
    });
  });

  test("host with cwd → uses provided cwd", () => {
    const input = parseScheduleCreateInput({
      ...baseOptions,
      daemonTarget: selectDaemonTarget({ host: "dev:12345" }, {}),
      cwd: "/remote/project",
    });
    expect(input.target).toEqual({
      type: "new-agent",
      config: { provider: "claude", cwd: "/remote/project" },
    });
  });

  test("host without cwd → throws MISSING_CWD", () => {
    expect(() =>
      parseScheduleCreateInput({
        ...baseOptions,
        daemonTarget: selectDaemonTarget({ host: "dev:12345" }, {}),
      }),
    ).toThrow(
      expect.objectContaining({
        code: "MISSING_CWD",
        message: expect.stringContaining("--cwd is required when --host is specified"),
      }),
    );
  });

  test("PASEO_HOST without cwd → throws MISSING_CWD", () => {
    const daemonTarget = selectDaemonTarget({}, { PASEO_HOST: "dev:12345" });

    expect(() => parseScheduleCreateInput({ ...baseOptions, daemonTarget })).toThrow(
      expect.objectContaining({
        code: "MISSING_CWD",
        message: expect.stringContaining("--cwd is required"),
      }),
    );
  });

  test("explicit home beats PASEO_HOST and defaults cwd locally", () => {
    const daemonTarget = selectDaemonTarget({ home: process.cwd() }, { PASEO_HOST: "dev:12345" });
    expect(parseScheduleCreateInput({ ...baseOptions, daemonTarget }).target).toEqual({
      type: "new-agent",
      config: { provider: "claude", cwd: process.cwd() },
    });
  });

  test("host with whitespace-only cwd → throws MISSING_CWD", () => {
    expect(() =>
      parseScheduleCreateInput({
        ...baseOptions,
        daemonTarget: selectDaemonTarget({ host: "dev:12345" }, {}),
        cwd: "   ",
      }),
    ).toThrow(expect.objectContaining({ code: "MISSING_CWD" }));
  });
});

describe("parseScheduleCreateInput first-run timing", () => {
  test("--every compiles to cron and waits for the next slot", () => {
    const input = parseScheduleCreateInput(baseOptions);
    expect(input.cadence).toEqual({ type: "cron", expression: "*/5 * * * *" });
    expect(input.runOnCreate).toBe(false);
  });

  test("--cron with no run-now flag waits for the next cron slot", () => {
    const input = parseScheduleCreateInput(baseCron);
    expect(input.runOnCreate).toBe(false);
  });

  test("--cron with --run-now fires immediately on creation", () => {
    const input = parseScheduleCreateInput({ ...baseCron, runNow: true });
    expect(input.runOnCreate).toBe(true);
  });

  test("--cron with --timezone stores a timezone-aware cadence", () => {
    const input = parseScheduleCreateInput({
      ...baseCron,
      timezone: "  America/New_York  ",
    });

    expect(input.cadence).toEqual({
      type: "cron",
      expression: "0 9 * * *",
      timezone: "America/New_York",
    });
  });

  test("--run-now is orthogonal to a compiled preset", () => {
    const input = parseScheduleCreateInput({ ...baseOptions, runNow: true });
    expect(input.runOnCreate).toBe(true);
  });

  test("--timezone without --cron is rejected", () => {
    expect(() => parseScheduleCreateInput({ ...baseOptions, timezone: "Europe/Zurich" })).toThrow(
      expect.objectContaining({
        code: "INVALID_TIME_ZONE",
        message: "--timezone can only be used with --cron",
      }),
    );
  });
});

describe("parseScheduleCreateInput description", () => {
  test("trims the description and drops an empty one", () => {
    expect(
      parseScheduleCreateInput({ ...baseOptions, description: "  Keeps CI green.  " }),
    ).toMatchObject({ description: "Keeps CI green." });
    expect(parseScheduleCreateInput({ ...baseOptions, description: "   " })).not.toHaveProperty(
      "description",
    );
  });
});

describe("--description on a host without schedule descriptions", () => {
  const daemonTarget = selectDaemonTarget({ home: process.cwd() }, {});

  test("create and update fail asking to update the host, sending nothing", async () => {
    hostFeatures = {};
    scheduleCreate.mockClear();
    scheduleUpdate.mockClear();
    scheduleInspect.mockResolvedValue({
      requestId: "r",
      schedule: { target: { type: "new-agent" } },
      error: null,
    });
    const updateTheHost = expect.objectContaining({
      code: "UNSUPPORTED_BY_HOST",
      details: "Update the host to a newer Paseo version.",
    });

    await expect(
      runCreateCommand(
        "p",
        { daemonTarget, every: "5m", provider: "claude", description: "Keeps CI green." },
        new Command(),
      ),
    ).rejects.toEqual(updateTheHost);
    await expect(
      runUpdateCommand("s1", { daemonTarget, description: "" }, new Command()),
    ).rejects.toEqual(updateTheHost);
    expect(scheduleCreate).not.toHaveBeenCalled();
    expect(scheduleUpdate).not.toHaveBeenCalled();
  });

  test("create without --description still works there", async () => {
    hostFeatures = {};
    scheduleCreate.mockResolvedValueOnce({
      requestId: "r",
      schedule: {
        id: "s1",
        name: null,
        cadence: { type: "cron", expression: "*/5 * * * *" },
        target: { type: "new-agent", config: { provider: "claude", cwd: "/w" } },
        status: "active",
        nextRunAt: null,
        lastRunAt: null,
      },
      error: null,
    });

    await expect(
      runCreateCommand("p", { daemonTarget, every: "5m", provider: "claude" }, new Command()),
    ).resolves.toMatchObject({ type: "single", data: { id: "s1" } });
  });
});

describe("--profile", () => {
  const daemonTarget = selectDaemonTarget({ home: process.cwd() }, {});
  const stored = {
    id: "s1",
    name: null,
    prompt: "p",
    cadence: { type: "cron", expression: "*/5 * * * *" },
    target: { type: "new-agent", config: { provider: "claude", cwd: "/w" } },
    status: "active",
    runs: [],
  };

  beforeEach(() => {
    hostFeatures = { scheduleProfiles: true };
    hostProfiles = [
      { id: "p1", name: "Reviewer", provider: "claude", model: "m1" },
      { id: "p2", name: "twin", provider: "claude" },
      { id: "p3", name: "twin", provider: "codex" },
    ];
    for (const mock of [scheduleCreate, scheduleUpdate, scheduleInspect]) {
      mock.mockReset().mockResolvedValue({ requestId: "r", schedule: stored, error: null });
    }
  });

  test("create finds the profile by name and sends its id", async () => {
    await runCreateCommand("p", { daemonTarget, every: "5m", profile: "reviewer" }, new Command());
    expect(scheduleCreate.mock.lastCall?.[0].target.config).toEqual({
      provider: "claude",
      profileId: "p1",
      cwd: process.cwd(),
    });
  });

  test("update switches the profile, and --no-profile stops following it", async () => {
    await runUpdateCommand("s1", { daemonTarget, profile: "p3" }, new Command());
    expect(scheduleUpdate.mock.lastCall?.[0].newAgentConfig).toEqual({ profileId: "p3" });
    await runUpdateCommand("s1", { daemonTarget, profile: false }, new Command());
    expect(scheduleUpdate.mock.lastCall?.[0].newAgentConfig).toEqual({ profileId: null });
  });

  test.each([
    ["an unknown name", { profile: "nope" }, "INVALID_PROFILE"],
    ["a name two profiles share", { profile: "twin" }, "INVALID_PROFILE"],
    ["--provider beside it", { profile: "p1", provider: "codex" }, "CONFLICTING_PROFILE"],
  ])("rejects %s, sending nothing", async (_case, flags, code) => {
    const rejection = expect.objectContaining({ code });
    await expect(
      runCreateCommand("p", { daemonTarget, every: "5m", ...flags }, new Command()),
    ).rejects.toEqual(rejection);
    await expect(runUpdateCommand("s1", { daemonTarget, ...flags }, new Command())).rejects.toEqual(
      rejection,
    );
    expect(scheduleCreate).not.toHaveBeenCalled();
    expect(scheduleUpdate).not.toHaveBeenCalled();
  });

  test("asks to update a host that doesn't know profiles on schedules", async () => {
    hostFeatures = {};
    await expect(
      runCreateCommand("p", { daemonTarget, every: "5m", profile: "p1" }, new Command()),
    ).rejects.toEqual(expect.objectContaining({ code: "UNSUPPORTED_BY_HOST" }));
    expect(scheduleCreate).not.toHaveBeenCalled();
  });
});

describe("createScheduleInspectRows", () => {
  test("shows the description under the name, null when the schedule has none", () => {
    const schedule = {
      id: "abc",
      name: "orbit-ci",
      description: "Keeps CI green.",
      prompt: "check CI",
      cadence: { type: "cron" as const, expression: "0 9 * * *" },
      target: { type: "agent" as const, agentId: "agent-1" },
      status: "active" as const,
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
      nextRunAt: null,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs: [],
    };
    const rows = createScheduleInspectRows(schedule);
    expect(rows.slice(1, 3)).toEqual([
      { key: "Name", value: "orbit-ci" },
      { key: "Description", value: "Keeps CI green." },
    ]);
    const { description: _description, ...withoutDescription } = schedule;
    expect(createScheduleInspectRows(withoutDescription)[2]).toEqual({
      key: "Description",
      value: "null",
    });
  });
});

describe("parseScheduleCreateInput thinking", () => {
  test("sets the thinking option for each scheduled new-agent run", () => {
    const input = parseScheduleCreateInput({
      ...baseOptions,
      cwd: "/project",
      thinking: "  high  ",
    });

    expect(input.target).toEqual({
      type: "new-agent",
      config: {
        provider: "claude",
        cwd: "/project",
        thinkingOptionId: "high",
      },
    });
  });
});

describe("parseScheduleCreateInput archive on finish", () => {
  test.each([false, true])("stores %s on the new-agent target", (archiveOnFinish) => {
    const input = parseScheduleCreateInput({ ...baseOptions, cwd: "/project", archiveOnFinish });

    expect(input.target).toEqual({
      type: "new-agent",
      config: { provider: "claude", cwd: "/project", archiveOnFinish },
    });
  });

  test("rejects the flag on an agent target", () => {
    expect(() =>
      parseScheduleCreateInput({
        daemonTarget: baseOptions.daemonTarget,
        prompt: "do the thing",
        every: "5m",
        target: "00000000-0000-4000-8000-000000000001",
        archiveOnFinish: false,
      }),
    ).toThrow(expect.objectContaining({ code: "INVALID_TARGET" }));
  });
});

describe("parseScheduleUpdateInput", () => {
  const updateOptions = { id: "abc", daemonTarget: baseOptions.daemonTarget };

  test("resolves relative directories only for local updates", () => {
    const options = { ...updateOptions, cwd: " ./beta " };
    expect(parseScheduleUpdateInput(options).newAgentConfig?.cwd).toBe(resolve("beta"));
    const daemonTarget = selectDaemonTarget({ host: "dev:12345" }, {});
    expect(parseScheduleUpdateInput({ ...options, daemonTarget }).newAgentConfig?.cwd).toBe(
      "./beta",
    );
  });

  test.each([false, true])("patches archiveOnFinish to %s", (archiveOnFinish) => {
    expect(parseScheduleUpdateInput({ ...updateOptions, archiveOnFinish })).toEqual({
      id: "abc",
      newAgentConfig: { archiveOnFinish },
    });
  });

  test("rejects calls with no fields to update", () => {
    expect(() => parseScheduleUpdateInput({ ...updateOptions })).toThrow(
      expect.objectContaining({ code: "NO_UPDATES" }),
    );
  });

  test("parses prompt and name updates", () => {
    expect(
      parseScheduleUpdateInput({ ...updateOptions, prompt: "  hello  ", name: "  named  " }),
    ).toEqual({
      id: "abc",
      name: "named",
      prompt: "hello",
    });
  });

  test("parses a description update; an empty string clears it", () => {
    expect(parseScheduleUpdateInput({ id: "abc", description: "  Keeps CI green.  " })).toEqual({
      id: "abc",
      description: "Keeps CI green.",
    });
    expect(parseScheduleUpdateInput({ id: "abc", description: "" })).toEqual({
      id: "abc",
      description: null,
    });
  });

  test("name set to empty string clears the name", () => {
    expect(parseScheduleUpdateInput({ ...updateOptions, name: "" })).toEqual({
      id: "abc",
      name: null,
    });
  });

  test("rejects empty prompt", () => {
    expect(() => parseScheduleUpdateInput({ ...updateOptions, prompt: "   " })).toThrow(
      expect.objectContaining({ code: "INVALID_PROMPT" }),
    );
  });

  test("compiles --every cadence to cron", () => {
    expect(parseScheduleUpdateInput({ ...updateOptions, every: "5m" })).toEqual({
      id: "abc",
      cadence: { type: "cron", expression: "*/5 * * * *" },
    });
  });

  test("parses --cron cadence", () => {
    expect(parseScheduleUpdateInput({ ...updateOptions, cron: "30 9 * * *" })).toEqual({
      id: "abc",
      cadence: { type: "cron", expression: "30 9 * * *" },
    });
  });

  test("parses --cron cadence with --timezone", () => {
    expect(
      parseScheduleUpdateInput({ ...updateOptions, cron: "30 9 * * *", timezone: "Europe/Zurich" }),
    ).toEqual({
      id: "abc",
      cadence: { type: "cron", expression: "30 9 * * *", timezone: "Europe/Zurich" },
    });
  });

  test("rejects passing both --every and --cron", () => {
    expect(() =>
      parseScheduleUpdateInput({ ...updateOptions, every: "5m", cron: "0 9 * * *" }),
    ).toThrow(expect.objectContaining({ code: "INVALID_CADENCE" }));
  });

  test("rejects --timezone without --cron", () => {
    expect(() => parseScheduleUpdateInput({ ...updateOptions, timezone: "Europe/Zurich" })).toThrow(
      expect.objectContaining({ code: "INVALID_TIME_ZONE" }),
    );
  });

  test("parses provider/model shorthand and explicit mode", () => {
    expect(
      parseScheduleUpdateInput({
        ...updateOptions,
        provider: "codex/gpt-5",
        mode: "full-access",
        cwd: "/tmp/proj",
      }),
    ).toEqual({
      id: "abc",
      newAgentConfig: {
        provider: "codex",
        model: "gpt-5",
        modeId: "full-access",
        cwd: "/tmp/proj",
      },
    });
  });

  test("--mode with empty value clears the modeId", () => {
    expect(parseScheduleUpdateInput({ ...updateOptions, mode: "" })).toEqual({
      id: "abc",
      newAgentConfig: { modeId: null },
    });
  });

  test("--no-archive-on-finish and --isolation patch the new-agent config", () => {
    expect(
      parseScheduleUpdateInput({ id: "abc", archiveOnFinish: false, isolation: " local " }),
    ).toEqual({
      id: "abc",
      newAgentConfig: { archiveOnFinish: false, isolation: "local" },
    });
  });

  test("rejects an unknown --isolation", () => {
    expect(() => parseScheduleUpdateInput({ id: "abc", isolation: "docker" })).toThrow(
      expect.objectContaining({ code: "INVALID_ISOLATION" }),
    );
  });

  test("rejects empty --cwd", () => {
    expect(() => parseScheduleUpdateInput({ ...updateOptions, cwd: "   " })).toThrow(
      expect.objectContaining({ code: "INVALID_CWD" }),
    );
  });

  test("--max-runs sets a positive integer; --no-max-runs clears", () => {
    expect(parseScheduleUpdateInput({ ...updateOptions, maxRuns: "3" })).toEqual({
      id: "abc",
      maxRuns: 3,
    });
    expect(parseScheduleUpdateInput({ ...updateOptions, clearMaxRuns: true })).toEqual({
      id: "abc",
      maxRuns: null,
    });
  });

  test("rejects passing both --max-runs and --no-max-runs", () => {
    expect(() =>
      parseScheduleUpdateInput({ ...updateOptions, maxRuns: "3", clearMaxRuns: true }),
    ).toThrow(expect.objectContaining({ code: "CONFLICTING_MAX_RUNS" }));
  });

  test("--expires-in computes an absolute timestamp; --no-expires-in clears", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    try {
      expect(parseScheduleUpdateInput({ ...updateOptions, expiresIn: "1h" })).toEqual({
        id: "abc",
        expiresAt: "2026-01-01T01:00:00.000Z",
      });
    } finally {
      vi.useRealTimers();
    }

    expect(parseScheduleUpdateInput({ ...updateOptions, clearExpires: true })).toEqual({
      id: "abc",
      expiresAt: null,
    });
  });

  test("rejects passing both --expires-in and --no-expires-in", () => {
    expect(() =>
      parseScheduleUpdateInput({ ...updateOptions, expiresIn: "1h", clearExpires: true }),
    ).toThrow(expect.objectContaining({ code: "CONFLICTING_EXPIRES" }));
  });
});

describe("compileEveryPresetToCron", () => {
  test.each([
    ["1m", "*/1 * * * *"],
    ["15m", "*/15 * * * *"],
    ["1h", "0 * * * *"],
    ["6h", "0 */6 * * *"],
    ["1d", "0 0 * * *"],
  ])("compiles %s", (value, expected) => {
    expect(compileEveryPresetToCron(value)).toBe(expected);
  });

  test.each(["30s", "7m", "5h", "2d"])("rejects rolling interval %s", (value) => {
    expect(() => compileEveryPresetToCron(value)).toThrow(
      expect.objectContaining({ code: "UNREPRESENTABLE_CADENCE" }),
    );
  });

  test.each(["15minutes", "junk15m", "1h-nope"])("rejects malformed preset %s", (value) => {
    expect(() => compileEveryPresetToCron(value)).toThrow("Invalid duration format");
  });
});

describe("parseScheduleCreateInput isolation", () => {
  test("sets isolation on the new-agent target", () => {
    const input = parseScheduleCreateInput({
      ...baseOptions,
      cwd: "/project",
      isolation: "worktree",
    });

    expect(input.target).toEqual({
      type: "new-agent",
      config: { provider: "claude", cwd: "/project", isolation: "worktree" },
    });
  });

  test("rejects an unknown isolation", () => {
    expect(() => parseScheduleCreateInput({ ...baseOptions, isolation: "docker" })).toThrow(
      expect.objectContaining({ code: "INVALID_ISOLATION" }),
    );
  });
});

describe("parseScheduleUpdateInput isolation", () => {
  test("patches isolation", () => {
    expect(parseScheduleUpdateInput({ id: "abc", isolation: "local" })).toEqual({
      id: "abc",
      newAgentConfig: { isolation: "local" },
    });
  });
});
