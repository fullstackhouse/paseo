import { i18n } from "@/i18n/i18next";
import type { ScheduleSummary } from "@getpaseo/protocol/schedule/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  describeCron,
  describeScheduleWhen,
  everyMsToParts,
  formatCadence,
  describeNextRun,
  isNewAgentSchedule,
  scheduleProductName,
  partsToEveryMs,
  resolveScheduleTitle,
  validateCron,
} from "./schedule-format";

function createSchedule(input: {
  name?: string | null;
  prompt?: string;
  title?: string | null;
  targetType?: "agent" | "new-agent";
}): ScheduleSummary {
  return {
    id: "schedule-1",
    name: input.name ?? null,
    prompt: input.prompt ?? "Run the task",
    cadence: { type: "every", everyMs: 60_000 },
    target:
      input.targetType === "agent"
        ? { type: "agent", agentId: "00000000-0000-4000-8000-000000000000" }
        : {
            type: "new-agent",
            config: {
              provider: "codex",
              cwd: "/tmp/project",
              title: input.title,
            },
          },
    status: "active",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    nextRunAt: null,
    lastRunAt: null,
    pausedAt: null,
    expiresAt: null,
    maxRuns: null,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("schedule title helpers", () => {
  it("identifies new-agent schedules", () => {
    expect(isNewAgentSchedule(createSchedule({ targetType: "new-agent" }))).toBe(true);
    expect(isNewAgentSchedule(createSchedule({ targetType: "agent" }))).toBe(false);
  });

  it("labels engine records by product meaning", () => {
    expect(scheduleProductName(createSchedule({ targetType: "new-agent" }))).toBe("Schedule");
    expect(scheduleProductName(createSchedule({ targetType: "agent" }))).toBe("Heartbeat");
  });

  it("resolves display titles by name, config title, prompt, then fallback", () => {
    expect(
      resolveScheduleTitle(createSchedule({ name: "Morning run", title: "Config title" })),
    ).toBe("Morning run");
    expect(resolveScheduleTitle(createSchedule({ name: " ", title: "Config title" }))).toBe(
      "Config title",
    );
    expect(
      resolveScheduleTitle(createSchedule({ name: " ", title: " ", prompt: "\nPrompt line" })),
    ).toBe("Prompt line");
    expect(resolveScheduleTitle(createSchedule({ name: " ", title: " ", prompt: "\n  " }))).toBe(
      "Untitled schedule",
    );
  });
});

describe("interval formatting", () => {
  it("round-trips interval parts and formats cadence labels", () => {
    expect(everyMsToParts(2 * 24 * 60 * 60_000)).toEqual({ value: 2, unit: "days" });
    expect(everyMsToParts(3 * 60 * 60_000)).toEqual({ value: 3, unit: "hours" });
    expect(everyMsToParts(90_000)).toEqual({ value: 2, unit: "minutes" });
    expect(everyMsToParts(0)).toEqual({ value: 1, unit: "hours" });

    expect(partsToEveryMs(2, "hours")).toBe(2 * 60 * 60_000);
    expect(partsToEveryMs(0, "minutes")).toBe(60_000);
    expect(formatCadence({ type: "every", everyMs: 2 * 60 * 60_000 })).toBe("Every 2 hours");
  });
});

describe("describeCron", () => {
  it("shows the weekday preview in Korean without changing the stored timezone", async () => {
    const language = i18n.language;
    try {
      await i18n.changeLanguage("ko");
      expect(
        describeCron({ type: "cron", expression: "0 9 * * 1-5", timezone: "Asia/Seoul" }),
      ).toBe("평일 09:00 (Asia/Seoul)");
    } finally {
      await i18n.changeLanguage(language);
    }
  });

  it("humanizes common fixed-time cron shapes", () => {
    expect(describeCron({ type: "cron", expression: "* * * * *" })).toBe("Every minute");
    expect(describeCron({ type: "cron", expression: "0 * * * *" })).toBe("Every hour");
    expect(describeCron({ type: "cron", expression: "15 * * * *" })).toBe("Every hour at :15");
    expect(describeCron({ type: "cron", expression: "0 9 * * *" })).toBe("Daily at 09:00 UTC");
    expect(describeCron({ type: "cron", expression: "0 9 * * 1-5" })).toBe("Weekdays at 09:00 UTC");
    expect(describeCron({ type: "cron", expression: "0 9 * * 0,6" })).toBe("Weekends at 09:00 UTC");
    expect(describeCron({ type: "cron", expression: "0 9 * * 1" })).toBe("Mondays at 09:00 UTC");
  });

  it("labels fixed-time cron cadences with their stored timezone", () => {
    expect(
      describeCron({
        type: "cron",
        expression: "0 9 * * *",
        timezone: "America/New_York",
      }),
    ).toBe("Daily at 09:00 America/New_York");
    expect(
      formatCadence({
        type: "cron",
        expression: "0 9 * * 1-5",
        timezone: "Europe/Madrid",
      }),
    ).toBe("Weekdays at 09:00 Europe/Madrid");
  });

  it("keeps timezone-less fixed-time cron cadences labeled as UTC", () => {
    expect(formatCadence({ type: "cron", expression: "0 9 * * *" })).toBe("Daily at 09:00 UTC");
  });

  it("returns null for invalid or unrecognized valid cron expressions", () => {
    expect(describeCron({ type: "cron", expression: "not a cron" })).toBeNull();
    expect(describeCron({ type: "cron", expression: "*/5 * * * *" })).toBeNull();
    expect(formatCadence({ type: "cron", expression: "0 9 * * *" })).toBe("Daily at 09:00 UTC");
  });
});

describe("describeScheduleWhen", () => {
  const DEVICE = "Europe/Lisbon";
  const cron = (expression: string, extra: { timezone?: string; maxRuns?: number | null } = {}) =>
    describeScheduleWhen(
      {
        cadence: { type: "cron", expression, timezone: extra.timezone ?? DEVICE },
        maxRuns: extra.maxRuns ?? null,
      },
      DEVICE,
    );
  const every = (everyMs: number) =>
    describeScheduleWhen({ cadence: { type: "every", everyMs }, maxRuns: null }, DEVICE);

  it("reads intervals short", () => {
    expect(every(30 * 60_000)).toEqual({ text: "Every 30 min", mono: false });
    expect(every(60_000)).toEqual({ text: "Every minute", mono: false });
    expect(every(60 * 60_000)).toEqual({ text: "Every hour", mono: false });
    expect(every(6 * 60 * 60_000)).toEqual({ text: "Every 6 hours", mono: false });
    expect(every(24 * 60 * 60_000)).toEqual({ text: "Every day", mono: false });
    expect(every(2 * 24 * 60 * 60_000)).toEqual({ text: "Every 2 days", mono: false });
  });

  it("reads fixed-time crons short, without the device's own zone", () => {
    expect(cron("0 6 * * *").text).toBe("Daily 06:00");
    expect(cron("0 9 * * 1-5").text).toBe("Weekdays 09:00");
    expect(cron("30 7 * * 1-5").text).toBe("Weekdays 07:30");
    expect(cron("0 10 * * 0,6").text).toBe("Weekends 10:00");
    expect(cron("0 10 * * 1").text).toBe("Mon 10:00");
    expect(cron("0 17 * * 5").text).toBe("Fri 17:00");
    expect(cron("0 10 * * 1,3,5").text).toBe("Mon, Wed, Fri 10:00");
    expect(cron("0 3 1 * *").text).toBe("Monthly, 1st 03:00");
    expect(cron("0 3 22 * *").text).toBe("Monthly, 22nd 03:00");
    expect(cron("0 3 13 * *").text).toBe("Monthly, 13th 03:00");
  });

  it("reads repeating crons without a fixed time", () => {
    expect(cron("* * * * *").text).toBe("Every minute");
    expect(cron("0 * * * *").text).toBe("Every hour");
    expect(cron("15 * * * *").text).toBe("Every hour at :15");
    expect(cron("*/15 * * * *").text).toBe("Every 15 min");
    expect(cron("0 */4 * * *").text).toBe("Every 4 hours");
    expect(cron("0 */4 * * *", { timezone: "Europe/Warsaw" }).text).toBe("Every 4 hours");
  });

  it("reads a dated cron as once when it runs once, else yearly", () => {
    expect(cron("0 9 22 12 *", { maxRuns: 1 })).toEqual({
      text: "Once, Dec 22 09:00",
      mono: false,
    });
    expect(cron("0 9 22 12 *").text).toBe("Every year, Dec 22 09:00");
    expect(cron("0 9 22 12 *", { maxRuns: 3 }).text).toBe("Every year, Dec 22 09:00");
  });

  it("names the city of a zone other than the device's", () => {
    expect(cron("0 10 * * 1", { timezone: "Europe/Warsaw" }).text).toBe("Mon 10:00 Warsaw");
    expect(cron("0 9 * * *", { timezone: "America/New_York" }).text).toBe("Daily 09:00 New York");
    expect(
      describeScheduleWhen(
        { cadence: { type: "cron", expression: "0 9 * * *" }, maxRuns: null },
        DEVICE,
      ).text,
    ).toBe("Daily 09:00 UTC");
    expect(
      describeScheduleWhen(
        { cadence: { type: "cron", expression: "0 9 * * *", timezone: "UTC" }, maxRuns: null },
        "Etc/UTC",
      ).text,
    ).toBe("Daily 09:00");
  });

  it("shows a cron it can't put in words as written, in mono", () => {
    expect(cron("*/7 9-17 * * 1-5")).toEqual({ text: "*/7 9-17 * * 1-5", mono: true });
    expect(cron("0 9 1-7 * 1")).toEqual({ text: "0 9 1-7 * 1", mono: true });
    expect(cron(" not a cron ")).toEqual({ text: "not a cron", mono: true });
  });

  it("shows a step that leaves an uneven gap as written, in mono", () => {
    expect(cron("*/45 * * * *")).toEqual({ text: "*/45 * * * *", mono: true });
    expect(cron("*/7 * * * *")).toEqual({ text: "*/7 * * * *", mono: true });
    expect(cron("0 */5 * * *")).toEqual({ text: "0 */5 * * *", mono: true });
    expect(cron("30 */7 * * *")).toEqual({ text: "30 */7 * * *", mono: true });
    expect(cron("*/20 * * * *").text).toBe("Every 20 min");
    expect(cron("0 */6 * * *").text).toBe("Every 6 hours");
    expect(cron("30 */12 * * *").text).toBe("Every 12 hours at :30");
  });
});

describe("validateCron", () => {
  it("accepts structurally valid cron expressions", () => {
    expect(validateCron("*/5 9-17 * 1,6 1-5")).toBeNull();
  });

  it("rejects step fields with extra slash tokens", () => {
    expect(validateCron("*/5/2 * * * *")).toBe("Invalid minute step");
  });

  it("rejects malformed fields with targeted messages", () => {
    expect(validateCron("")).toBe("Enter a cron expression");
    expect(validateCron("* * *")).toBe("Cron expressions must have 5 fields");
    expect(validateCron("60 * * * *")).toBe("Invalid minute value");
    expect(validateCron("* 24 * * *")).toBe("Invalid hour value");
    expect(validateCron("* * 31-1 * *")).toBe("Invalid day-of-month range");
    expect(validateCron("* * * */0 *")).toBe("Invalid month step");
    expect(validateCron("* * * * mon")).toBe("Invalid day-of-week value");
  });
});

describe("describeNextRun", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const next = (iso: string) => describeNextRun(new Date(iso), now);

  it("words the distance to the next run", () => {
    expect(next("2025-12-31T23:00:00.000Z").label).toBe("soon");
    expect(next("2026-01-01T00:00:15.000Z").label).toBe("soon");
    expect(next("2026-01-01T00:30:00.000Z").label).toBe("in 30m");
    expect(next("2026-01-01T03:00:00.000Z").label).toBe("in 3h");
    expect(next("2026-01-03T00:00:00.000Z").label).toBe("in 2d");
  });

  it("wakes at the finer tier before the label switches to it", () => {
    expect(next("2026-01-01T00:00:15.000Z").resolution).toBe("static");
    expect(next("2026-01-01T00:30:00.000Z").resolution).toBe("minute");
    expect(next("2026-01-01T01:30:00.000Z").resolution).toBe("minute");
    expect(next("2026-01-01T03:00:00.000Z").resolution).toBe("hour");
    expect(next("2026-01-02T12:00:00.000Z").resolution).toBe("hour");
    expect(next("2026-01-05T00:00:00.000Z").resolution).toBe("day");
  });
});
