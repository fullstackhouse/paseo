import { i18n } from "@/i18n/i18next";
import type { ScheduleCadence, ScheduleSummary } from "@getpaseo/protocol/schedule/types";
import { validateCronExpression } from "@getpaseo/protocol/schedule/cron-expression";
import type { RelativeTimeLabel } from "./time";

export type IntervalUnit = "minutes" | "hours" | "days";
type CronCadence = Extract<ScheduleCadence, { type: "cron" }>;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = MS_PER_MINUTE * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;

const UNIT_MS: Record<IntervalUnit, number> = {
  minutes: MS_PER_MINUTE,
  hours: MS_PER_HOUR,
  days: MS_PER_DAY,
};

const DAY_LABEL_KEYS = [
  "schedules.sunday",
  "schedules.monday",
  "schedules.tuesday",
  "schedules.wednesday",
  "schedules.thursday",
  "schedules.friday",
  "schedules.saturday",
] as const;

export function isNewAgentSchedule(schedule: ScheduleSummary): boolean {
  return schedule.target.type === "new-agent";
}

export function scheduleProductName(schedule: ScheduleSummary): "Heartbeat" | "Schedule" {
  return schedule.target.type === "agent" ? "Heartbeat" : "Schedule";
}

export function resolveScheduleTitle(schedule: ScheduleSummary): string {
  const name = schedule.name?.trim();
  if (name) {
    return name;
  }
  if (schedule.target.type === "new-agent") {
    const configTitle = schedule.target.config.title?.trim();
    if (configTitle) {
      return configTitle;
    }
  }
  const firstPromptLine = schedule.prompt
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstPromptLine || `Untitled ${scheduleProductName(schedule).toLowerCase()}`;
}

function pluralize(value: number, noun: string): string {
  return value === 1 ? `1 ${noun}` : `${value} ${noun}s`;
}

export function everyMsToParts(ms: number): { value: number; unit: IntervalUnit } {
  if (!Number.isFinite(ms) || ms <= 0) {
    return { value: 1, unit: "hours" };
  }
  if (ms % MS_PER_DAY === 0) {
    return { value: ms / MS_PER_DAY, unit: "days" };
  }
  if (ms % MS_PER_HOUR === 0) {
    return { value: ms / MS_PER_HOUR, unit: "hours" };
  }
  return { value: Math.max(1, Math.round(ms / MS_PER_MINUTE)), unit: "minutes" };
}

export function partsToEveryMs(value: number, unit: IntervalUnit): number {
  const normalized = Number.isFinite(value) ? Math.max(1, Math.round(value)) : 1;
  return normalized * UNIT_MS[unit];
}

const UNIT_NOUN: Record<IntervalUnit, string> = {
  minutes: "minute",
  hours: "hour",
  days: "day",
};

function formatEvery(everyMs: number): string {
  const { value, unit } = everyMsToParts(everyMs);
  return `Every ${pluralize(value, UNIT_NOUN[unit])}`;
}

export function formatCadence(cadence: ScheduleCadence): string {
  if (cadence.type === "every") {
    return formatEvery(cadence.everyMs);
  }
  return describeCron(cadence) ?? cadence.expression;
}

/**
 * Humanize a handful of common 5-field cron shapes. Returns null when the
 * expression is valid but not one of the recognized patterns (callers fall
 * back to showing the raw expression).
 */
export function describeCron(cadence: CronCadence): string | null {
  const trimmed = cadence.expression.trim();
  if (validateCron(trimmed) !== null) {
    return null;
  }

  const [minute, hour, dayOfMonth, month, dayOfWeek] = trimmed.split(/\s+/);

  // Only humanize the simple "fixed time" family: literal minute/hour with the
  // date fields either wildcarded or a recognized day-of-week constraint.
  const minuteNum = Number.parseInt(minute, 10);
  const isLiteralMinute = /^\d+$/.test(minute);
  const isWildcardMonth = month === "*";
  const isWildcardDom = dayOfMonth === "*";

  if (minute === "*" && hour === "*" && isWildcardMonth && isWildcardDom && dayOfWeek === "*") {
    return i18n.t("schedules.minute");
  }

  if (!isLiteralMinute || !isWildcardMonth || !isWildcardDom) {
    return null;
  }

  // every hour, or every hour at :MM
  if (hour === "*") {
    if (dayOfWeek !== "*") {
      return null;
    }
    return minuteNum === 0
      ? i18n.t("schedules.hour")
      : i18n.t("schedules.hourAt", { minute: pad2(minuteNum) });
  }

  if (!/^\d+$/.test(hour)) {
    return null;
  }
  const time = `${pad2(Number.parseInt(hour, 10))}:${pad2(minuteNum)}`;
  const timezone = cadence.timezone ?? "UTC";
  const dayLabel = describeCronDay(dayOfWeek);
  return dayLabel ? i18n.t("schedules.at", { day: dayLabel, time, timezone }) : null;
}

function describeCronDay(dayOfWeek: string): string | null {
  if (dayOfWeek === "*") {
    return i18n.t("schedules.daily");
  }
  if (dayOfWeek === "1-5") {
    return i18n.t("schedules.weekdays");
  }
  if (dayOfWeek === "0,6" || dayOfWeek === "6,0") {
    return i18n.t("schedules.weekends");
  }
  if (/^\d$/.test(dayOfWeek)) {
    const day = DAY_LABEL_KEYS[Number.parseInt(dayOfWeek, 10)];
    return day ? i18n.t(day) : null;
  }
  return null;
}

const SHORT_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** The list's When cell: the cadence in a few words, or the raw cron in mono. */
export interface ScheduleWhenLabel {
  text: string;
  mono: boolean;
}

/**
 * The list's short cadence ("Weekdays 09:00", "Every 30 min", "Once, Dec 22 09:00"). A fixed-time
 * cron names its zone's city only when it differs from the device's. A cron with no short form
 * reads as written, in mono.
 */
export function describeScheduleWhen(
  schedule: Pick<ScheduleSummary, "cadence" | "maxRuns">,
  deviceTimeZone: string,
): ScheduleWhenLabel {
  const { cadence } = schedule;
  if (cadence.type === "every") {
    return { text: formatShortEvery(cadence.everyMs), mono: false };
  }
  const expression = cadence.expression.trim();
  const words =
    validateCron(expression) === null
      ? describeShortCron(expression.split(/\s+/), schedule.maxRuns)
      : null;
  if (!words) {
    return { text: expression, mono: true };
  }
  if (!words.fixedTime) {
    return { text: words.text, mono: false };
  }
  const zone = cadence.timezone ?? "UTC";
  const city = sameTimeZone(zone, deviceTimeZone) ? null : timeZoneCity(zone);
  return { text: city ? `${words.text} ${city}` : words.text, mono: false };
}

function formatShortEvery(everyMs: number): string {
  const { value, unit } = everyMsToParts(everyMs);
  if (unit === "minutes") {
    return value === 1 ? "Every minute" : `Every ${value} min`;
  }
  if (value === 1) {
    return unit === "hours" ? "Every hour" : "Every day";
  }
  return `Every ${value} ${unit}`;
}

const STEP_PATTERN = /^\*\/(\d+)$/;

/** A `*\/n` step that repeats evenly through `span` (60 minutes, 24 hours), else null. */
function evenStep(field: string, span: number): number | null {
  const step = STEP_PATTERN.exec(field);
  if (!step) return null;
  const value = Number(step[1]);
  return span % value === 0 ? value : null;
}
const NUMBER_PATTERN = /^\d+$/;

type ShortCron = { text: string; fixedTime: boolean } | null;

function describeShortCron(fields: string[], maxRuns: number | null): ShortCron {
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  const datesFree = dayOfMonth === "*" && month === "*" && dayOfWeek === "*";
  if (datesFree && hour === "*") {
    return describeHourlyCron(minute);
  }
  if (!NUMBER_PATTERN.test(minute)) return null;
  if (STEP_PATTERN.test(hour) && datesFree) {
    // */5 runs at 0, 5, … 20, then 0 again: a 4h gap "Every 5 hours" would hide.
    const hourStep = evenStep(hour, 24);
    if (hourStep === null) return null;
    const every = formatShortEvery(hourStep * MS_PER_HOUR);
    const at = Number(minute);
    return { text: at === 0 ? every : `${every} at :${pad2(at)}`, fixedTime: false };
  }
  if (!NUMBER_PATTERN.test(hour)) return null;
  const time = `${pad2(Number(hour))}:${pad2(Number(minute))}`;
  if (dayOfWeek !== "*" || dayOfMonth === "*") {
    if (dayOfMonth !== "*" || month !== "*") return null;
    const days = describeShortDays(dayOfWeek);
    return days ? { text: `${days} ${time}`, fixedTime: true } : null;
  }
  return describeDatedCron({ dayOfMonth, month, time, maxRuns });
}

/** Minute-level crons that run every hour or more often. */
function describeHourlyCron(minute: string): ShortCron {
  if (minute === "*") return { text: "Every minute", fixedTime: false };
  if (STEP_PATTERN.test(minute)) {
    // */45 runs at :00 and :45, so only a step that divides the hour is "Every n min".
    const minuteStep = evenStep(minute, 60);
    return minuteStep === null
      ? null
      : { text: formatShortEvery(minuteStep * MS_PER_MINUTE), fixedTime: false };
  }
  if (!NUMBER_PATTERN.test(minute)) return null;
  const at = Number(minute);
  return { text: at === 0 ? "Every hour" : `Every hour at :${pad2(at)}`, fixedTime: false };
}

/** A day of the month, every month or in one month: once with one run, else every year. */
function describeDatedCron(input: {
  dayOfMonth: string;
  month: string;
  time: string;
  maxRuns: number | null;
}): ShortCron {
  if (!NUMBER_PATTERN.test(input.dayOfMonth)) return null;
  const day = Number(input.dayOfMonth);
  if (input.month === "*")
    return { text: `Monthly, ${ordinal(day)} ${input.time}`, fixedTime: true };
  if (!NUMBER_PATTERN.test(input.month)) return null;
  const date = `${SHORT_MONTH_NAMES[Number(input.month) - 1]} ${day} ${input.time}`;
  return { text: input.maxRuns === 1 ? `Once, ${date}` : `Every year, ${date}`, fixedTime: true };
}

function describeShortDays(dayOfWeek: string): string | null {
  if (dayOfWeek === "*") return "Daily";
  if (dayOfWeek === "1-5") return "Weekdays";
  if (dayOfWeek === "0,6" || dayOfWeek === "6,0") return "Weekends";
  const days = dayOfWeek.split(",");
  if (!days.every((day) => /^[0-6]$/.test(day))) return null;
  return days.map((day) => SHORT_DAY_NAMES[Number(day)]).join(", ");
}

function ordinal(day: number): string {
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${day}th`;
  const suffix = ["th", "st", "nd", "rd"][day % 10] ?? "th";
  return `${day}${suffix}`;
}

const UTC_ALIASES = new Set(["utc", "etc/utc", "etc/gmt", "gmt", "etc/universal", "universal"]);

function sameTimeZone(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  return a === b || (UTC_ALIASES.has(a) && UTC_ALIASES.has(b));
}

/** "Europe/Warsaw" → "Warsaw", "America/New_York" → "New York", "UTC" → "UTC". */
function timeZoneCity(zone: string): string {
  if (UTC_ALIASES.has(zone.trim().toLowerCase())) return "UTC";
  const city = zone.split("/").pop() ?? zone;
  return city.replace(/_/g, " ");
}

export function validateCron(expr: string): string | null {
  const trimmed = expr.trim();
  if (!trimmed) {
    return "Enter a cron expression";
  }

  const error = validateCronExpression(trimmed);
  return error?.replace(/^Invalid cron /, "Invalid ") ?? null;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/**
 * Forward-relative description of the next run, e.g. "in 3h", "in 2d", "soon", with the
 * resolution it changes at. A label wakes at the finer tier for two units before it switches to
 * it, so "in 1h" is never half an hour stale when it turns into minutes. "soon" stays until the
 * schedule's next run time changes.
 */
export function describeNextRun(date: Date, now: Date = new Date()): RelativeTimeLabel {
  const diffMs = date.getTime() - now.getTime();
  if (diffMs < MS_PER_MINUTE) {
    return { label: "soon", resolution: "static" };
  }
  if (diffMs < 2 * MS_PER_HOUR) {
    const label =
      diffMs < MS_PER_HOUR
        ? `in ${Math.round(diffMs / MS_PER_MINUTE)}m`
        : `in ${Math.round(diffMs / MS_PER_HOUR)}h`;
    return { label, resolution: "minute" };
  }
  if (diffMs < MS_PER_DAY) {
    return { label: `in ${Math.round(diffMs / MS_PER_HOUR)}h`, resolution: "hour" };
  }
  const resolution = diffMs < 2 * MS_PER_DAY ? "hour" : "day";
  return { label: `in ${Math.round(diffMs / MS_PER_DAY)}d`, resolution };
}
