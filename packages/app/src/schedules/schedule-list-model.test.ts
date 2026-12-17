import type { ScheduleRun, ScheduleSummary } from "@getpaseo/protocol/schedule/types";
import { describe, expect, it } from "vitest";
import type { AggregatedSchedule } from "./aggregated-schedules";
import type { ResolvedSchedule } from "./schedule-derivation";
import {
  deriveScheduleLastRun,
  groupScheduleRows,
  matchesScheduleSearch,
  toScheduleListRow,
  type ScheduleListRow,
} from "./schedule-list-model";

const AGENT_ID = "00000000-0000-4000-8000-000000000001";

function makeSchedule(overrides: Partial<AggregatedSchedule> = {}): AggregatedSchedule {
  return {
    id: "schedule-1",
    serverId: "host-1",
    serverName: "build-box",
    name: "Nightly",
    prompt: "Run the task",
    cadence: { type: "every", everyMs: 60_000 },
    target: { type: "new-agent", config: { provider: "codex", cwd: "/work/orbit" } },
    status: "active",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    nextRunAt: "2026-12-17T09:00:00.000Z",
    lastRunAt: null,
    pausedAt: null,
    expiresAt: null,
    maxRuns: null,
    ...overrides,
  };
}

function makeRun(overrides: Partial<ScheduleRun> = {}): ScheduleRun {
  return {
    id: "run-1",
    scheduledFor: "2026-12-16T06:00:00.000Z",
    startedAt: "2026-12-16T06:00:00.000Z",
    endedAt: "2026-12-16T06:05:00.000Z",
    status: "succeeded",
    agentId: null,
    workspaceId: null,
    output: null,
    error: null,
    attention: null,
    ...overrides,
  };
}

function lastRunOf(run: ScheduleRun): NonNullable<ScheduleSummary["lastRun"]> {
  const { output: _output, ...rest } = run;
  return rest;
}

function waiting(overrides: Partial<ScheduleRun> & { reason?: string; message?: string | null }) {
  const { reason = "plugin", message = null, ...run } = overrides;
  return makeRun({ ...run, attention: { reason, message, resolvedAt: null } });
}

describe("deriveScheduleLastRun", () => {
  it("reads Never when the host reports no run", () => {
    expect(deriveScheduleLastRun(makeSchedule({ lastRun: null }))).toEqual({ kind: "never" });
  });

  it("reads the time only from an older host, which sends no last run", () => {
    expect(deriveScheduleLastRun(makeSchedule({ lastRunAt: "2026-12-16T09:00:00.000Z" }))).toEqual({
      kind: "time",
      startedAt: "2026-12-16T09:00:00.000Z",
    });
    expect(deriveScheduleLastRun(makeSchedule())).toEqual({ kind: "never" });
  });

  it("reads how the newest run ended", () => {
    const succeeded = makeRun({ status: "succeeded", startedAt: "2026-12-16T09:00:00.000Z" });
    expect(deriveScheduleLastRun(makeSchedule({ lastRun: lastRunOf(succeeded) }))).toEqual({
      kind: "succeeded",
      startedAt: "2026-12-16T09:00:00.000Z",
    });
    const running = makeRun({ status: "running", endedAt: null });
    expect(deriveScheduleLastRun(makeSchedule({ lastRun: lastRunOf(running) }))).toEqual({
      kind: "running",
    });
  });

  it("reads a failed run as Failed with its reason, opening that run", () => {
    const failed = makeRun({
      id: "run-9",
      status: "failed",
      agentId: AGENT_ID,
      error: "  Agent exited with code 1 ",
    });
    expect(deriveScheduleLastRun(makeSchedule({ lastRun: lastRunOf(failed) }))).toEqual({
      kind: "failed",
      count: 1,
      reason: "Agent exited with code 1",
      startedAt: failed.startedAt,
      target: { kind: "run", runId: "run-9" },
    });
  });

  it("opens the newest waiting run's agent and counts every waiting run", () => {
    const schedule = makeSchedule({
      lastRun: lastRunOf(makeRun()),
      attentionRuns: [
        waiting({ id: "run-1", startedAt: "2026-11-30T10:00:00.000Z", agentId: AGENT_ID }),
        waiting({
          id: "run-3",
          startedAt: "2026-12-14T10:00:00.000Z",
          agentId: AGENT_ID,
          workspaceId: "ws-3",
        }),
        waiting({ id: "run-2", startedAt: "2026-12-07T10:00:00.000Z", agentId: AGENT_ID }),
      ],
    });
    expect(deriveScheduleLastRun(schedule)).toEqual({
      kind: "needs-you",
      count: 3,
      target: { kind: "agent", agentId: AGENT_ID, workspaceId: "ws-3" },
    });
  });

  it("keeps Needs you over a newer run that succeeded or is running", () => {
    const older = waiting({ id: "run-1", agentId: AGENT_ID, startedAt: "2026-12-01T10:00:00Z" });
    for (const status of ["succeeded", "running"] as const) {
      const newest = makeRun({ id: "run-2", status, startedAt: "2026-12-16T10:00:00Z" });
      expect(
        deriveScheduleLastRun(makeSchedule({ lastRun: lastRunOf(newest), attentionRuns: [older] }))
          .kind,
      ).toBe("needs-you");
    }
  });

  it("keeps Needs you over newer failed runs, counting and opening only what needs you", () => {
    const older = waiting({
      id: "run-1",
      agentId: AGENT_ID,
      workspaceId: "ws-1",
      reason: "permission",
      startedAt: "2026-12-01T10:00:00Z",
    });
    const failed = waiting({
      id: "run-2",
      status: "failed",
      reason: "failed",
      message: "Agent exited with code 1",
      startedAt: "2026-12-16T10:00:00Z",
    });
    const failedAgain = waiting({
      id: "run-3",
      status: "failed",
      reason: "failed",
      startedAt: "2026-12-16T11:00:00Z",
    });
    expect(
      deriveScheduleLastRun(
        makeSchedule({
          lastRun: lastRunOf(failedAgain),
          attentionRuns: [older, failed, failedAgain],
        }),
      ),
    ).toEqual({
      kind: "needs-you",
      count: 1,
      target: { kind: "agent", agentId: AGENT_ID, workspaceId: "ws-1" },
    });
  });

  it("reads Needs you on an older host too, which reports waiting runs but no last run", () => {
    const schedule = makeSchedule({
      lastRunAt: "2026-12-16T10:00:00Z",
      attentionRuns: [waiting({ agentId: AGENT_ID })],
    });
    expect(deriveScheduleLastRun(schedule).kind).toBe("needs-you");
  });

  it("ignores runs whose attention is resolved", () => {
    const resolved = makeRun({
      attention: { reason: "plugin", message: null, resolvedAt: "2026-12-16T11:00:00Z" },
    });
    expect(
      deriveScheduleLastRun(makeSchedule({ lastRun: null, attentionRuns: [resolved] })),
    ).toEqual({ kind: "never" });
  });

  it("reads a run that failed before its agent started as Failed, opening the run", () => {
    const schedule = makeSchedule({
      lastRun: null,
      attentionRuns: [
        waiting({
          id: "run-7",
          status: "failed",
          reason: "failed",
          message: "Daemon restarted before the scheduled run completed",
          error: "ignored when the message says why",
        }),
      ],
    });
    expect(deriveScheduleLastRun(schedule)).toEqual({
      kind: "failed",
      count: 1,
      reason: "Daemon restarted before the scheduled run completed",
      startedAt: "2026-12-16T06:00:00.000Z",
      target: { kind: "run", runId: "run-7" },
    });
  });

  it("falls back to the run's error for a failed reason with no message", () => {
    const schedule = makeSchedule({
      attentionRuns: [waiting({ status: "failed", reason: "failed", error: "Exited with 2" })],
    });
    const lastRun = deriveScheduleLastRun(schedule);
    expect(lastRun.kind === "failed" && lastRun.reason).toBe("Exited with 2");
  });

  it("opens the run of a failed waiting run, even one that started an agent, and counts", () => {
    const schedule = makeSchedule({
      attentionRuns: [
        waiting({ id: "run-1", reason: "failed", startedAt: "2026-12-15T10:00:00Z" }),
        waiting({
          id: "run-2",
          reason: "failed",
          agentId: AGENT_ID,
          startedAt: "2026-12-16T10:00:00Z",
        }),
      ],
    });
    expect(deriveScheduleLastRun(schedule)).toMatchObject({
      kind: "failed",
      count: 2,
      target: { kind: "run", runId: "run-2" },
    });
  });

  it("reads any reason other than failed, known or new, as Needs you", () => {
    for (const reason of ["permission", "plugin", "something-newer"]) {
      expect(
        deriveScheduleLastRun(makeSchedule({ attentionRuns: [waiting({ reason, id: "run-5" })] })),
      ).toEqual({ kind: "needs-you", count: 1, target: { kind: "run", runId: "run-5" } });
    }
  });
});

const ACTIVE: ResolvedSchedule = {
  state: "active",
  bucket: "runnable",
  provider: "codex",
  project: { name: "orbit", path: "~/work/orbit", isProjectRoot: true },
};

function row(
  id: string,
  options: {
    name?: string;
    description?: string | null;
    prompt?: string;
    project?: string | null;
    path?: string | null;
    isProjectRoot?: boolean;
    nextRunAt?: string | null;
    state?: ResolvedSchedule["state"];
  } = {},
): ScheduleListRow {
  return toScheduleListRow(
    makeSchedule({
      id,
      name: options.name ?? id,
      description: options.description,
      prompt: options.prompt ?? "Run the task",
      nextRunAt: options.nextRunAt === undefined ? "2026-12-17T09:00:00.000Z" : options.nextRunAt,
    }),
    {
      ...ACTIVE,
      state: options.state ?? "active",
      project: {
        name: options.project === undefined ? "orbit" : options.project,
        path: options.path === undefined ? "~/work/orbit" : options.path,
        isProjectRoot: options.isProjectRoot ?? true,
      },
    },
  );
}

function shape(groups: ReturnType<typeof groupScheduleRows>) {
  return groups.map((group) => [group.name, group.rows.map((entry) => entry.schedule.id)]);
}

describe("toScheduleListRow", () => {
  it("keys by host and schedule, trims the description and derives the last run", () => {
    const entry = row("s1", { description: "  Keeps main green.  " });
    expect(entry.key).toBe("host-1:s1");
    expect(entry.title).toBe("s1");
    expect(entry.description).toBe("Keeps main green.");
    expect(entry.lastRun).toEqual({ kind: "never" });
  });

  it("has no description when the host sends none or a blank one", () => {
    expect(row("s1").description).toBeNull();
    expect(row("s2", { description: "   " }).description).toBeNull();
  });
});

describe("groupScheduleRows", () => {
  it("groups by project A–Z, ignoring case, with No project last", () => {
    const groups = groupScheduleRows(
      [
        row("a", { project: "pantry" }),
        row("b", { project: null }),
        row("c", { project: "Ledger" }),
        row("d", { project: "atlas-web" }),
      ],
      "",
    );
    expect(shape(groups)).toEqual([
      ["atlas-web", ["d"]],
      ["Ledger", ["c"]],
      ["pantry", ["a"]],
      [null, ["b"]],
    ]);
  });

  it("puts folders of one name in one group, showing those outside its project folder", () => {
    const groups = groupScheduleRows(
      [
        row("root-a", { project: "orbit" }),
        row("root-b", { name: "b", project: "orbit" }),
        row("routines", { project: "orbit", path: "~/.local/share/routines/orbit" }),
        row("loose", { project: "orbit", path: "/srv/orbit", isProjectRoot: false }),
      ],
      "",
    );
    expect(groups).toHaveLength(1);
    expect(
      Object.fromEntries(groups[0]?.rows.map((entry) => [entry.schedule.id, entry.folder]) ?? []),
    ).toEqual({
      "root-a": null,
      "root-b": null,
      routines: "~/.local/share/routines/orbit",
      loose: "/srv/orbit",
    });
  });

  it("shows the folder of a group named after a folder that is no project", () => {
    const groups = groupScheduleRows(
      [row("loose", { project: "ledger", path: "~/scratch/ledger", isProjectRoot: false })],
      "",
    );
    expect(groups[0]?.rows[0]?.folder).toBe("~/scratch/ledger");
  });

  it("takes the shorter project root as the group's folder on a tie", () => {
    const groups = groupScheduleRows(
      [
        row("long", { path: "~/.local/share/routines/orbit" }),
        row("short", { path: "~/work/orbit" }),
      ],
      "",
    );
    expect(groups[0]?.rows.map((entry) => entry.folder)).toEqual([
      "~/.local/share/routines/orbit",
      null,
    ]);
  });

  it("shows no folder for a heartbeat placed by its agent's project", () => {
    const groups = groupScheduleRows(
      [row("hb", { path: null }), row("other", { path: "~/work/orbit" })],
      "",
    );
    expect(groups[0]?.rows.map((entry) => entry.folder)).toEqual([null, null]);
  });

  it("keeps a row's folder while a search narrows its group", () => {
    const rows = [
      row("a", { name: "Alpha" }),
      row("b", { name: "Beta" }),
      row("routines", { name: "Routine", path: "~/.local/share/routines/orbit" }),
    ];
    const groups = groupScheduleRows(rows, "routine");
    expect(groups[0]?.rows.map((entry) => entry.folder)).toEqual(["~/.local/share/routines/orbit"]);
  });

  it("sorts rows by next run soonest, then those with none by name", () => {
    const groups = groupScheduleRows(
      [
        row("later", { nextRunAt: "2026-12-20T09:00:00.000Z" }),
        row("paused", { name: "Zeta paused", state: "paused", nextRunAt: "2026-12-16T12:00:00Z" }),
        row("gone", { name: "Alpha gone", state: "targetGone", nextRunAt: null }),
        row("soon", { nextRunAt: "2026-12-16T11:07:00.000Z" }),
        row("unscheduled", { name: "Mid", nextRunAt: null }),
      ],
      "",
    );
    expect(shape(groups)).toEqual([["orbit", ["soon", "later", "gone", "unscheduled", "paused"]]]);
  });

  it("orders ended rows, which have no next run, by name", () => {
    const groups = groupScheduleRows(
      [
        row("b", { name: "Ledger Q3 close helper", state: "expired", nextRunAt: null }),
        row("a", { name: "ledger migration dry runs", state: "finished", nextRunAt: null }),
      ],
      "",
    );
    expect(shape(groups)).toEqual([["orbit", ["a", "b"]]]);
  });

  it("keeps only matching rows and hides groups without a match", () => {
    const rows = [
      row("flake-name", { name: "Orbit flake triage", project: "orbit" }),
      row("other", { name: "Nightly dependency audit", project: "orbit" }),
      row("prompt", {
        name: "Pantry: refresh seed data",
        prompt: "Rebuild the seed data and retry FLAKE-prone fixtures.",
        project: "pantry",
      }),
      row("ledger", { name: "Ledger weekly digest", project: "ledger" }),
    ];
    expect(shape(groupScheduleRows(rows, "  Flake "))).toEqual([
      ["orbit", ["flake-name"]],
      ["pantry", ["prompt"]],
    ]);
  });

  it("finds nothing for a query no row matches", () => {
    expect(groupScheduleRows([row("a"), row("b", { project: null })], "zebra")).toEqual([]);
  });
});

describe("matchesScheduleSearch", () => {
  const entry = row("s1", {
    name: "Ledger weekly digest",
    description: "Posts a Monday digest of merged PRs",
    prompt: "Summarise the week",
    project: "ledger",
  });

  it("matches name, description, prompt and project, ignoring case", () => {
    expect(matchesScheduleSearch(entry, "WEEKLY")).toBe(true);
    expect(matchesScheduleSearch(entry, "monday")).toBe(true);
    expect(matchesScheduleSearch(entry, "summarise")).toBe(true);
    expect(matchesScheduleSearch(entry, "LEDGER")).toBe(true);
    expect(matchesScheduleSearch(entry, "")).toBe(true);
    expect(matchesScheduleSearch(entry, "zebra")).toBe(false);
  });

  it("does not match No project or the host by name", () => {
    expect(matchesScheduleSearch(row("s2", { project: null }), "no project")).toBe(false);
    expect(matchesScheduleSearch(entry, "build-box")).toBe(false);
  });
});
