import { createHash } from "node:crypto";

// FSH fork: reading a usage-limit failure. The error text is all a provider gives for some
// limits, and all a stored record keeps, so the reset time is read from it when the provider
// didn't report one (Claude's rejected rate_limit_event).

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// "resets Dec 7 at 2pm (Europe/Warsaw)", "resets 5:10pm (Europe/Warsaw)", Codex's "try again at
// 3:05 PM". The last one in the
// text wins: a spend-limit message names the plan window that frees the account after the cap.
const RESETS_PATTERN =
  /(?:resets|try again at)\s+(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s+at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*\(([^)]+)\))?/gi;
// Older Claude Code: "Claude AI usage limit reached|<epoch seconds>".
const EPOCH_PATTERN = /usage limit reached\|(\d{9,11})/i;
// Codex on another day: "try again at Dec 5th, 2026 3:05 PM" (codex-rs format_retry_timestamp),
// in the zone of the machine running it.
const CODEX_DATED_PATTERN =
  /try again at ([A-Za-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?, (\d{4}) (\d{1,2}):(\d{2}) ?(am|pm)/i;

/**
 * When the limit in a failed turn's text resets, as an ISO time, or null when the text names none.
 * A time without a zone is read in `defaultTimeZone` (the daemon's own, where the CLI printed it).
 */
export function parseLimitReset(
  text: string,
  now: number,
  defaultTimeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string | null {
  const epoch = EPOCH_PATTERN.exec(text);
  if (epoch) return new Date(Number(epoch[1]) * 1000).toISOString();
  const dated = CODEX_DATED_PATTERN.exec(text);
  if (dated && isTimeZone(defaultTimeZone)) {
    const [, monthName, day, year, hourText, minute, meridiem] = dated;
    const month = MONTHS.indexOf(monthName!.toLowerCase());
    const hour = (Number(hourText) % 12) + (meridiem!.toLowerCase() === "pm" ? 12 : 0);
    if (month >= 0)
      return new Date(
        zonedTime(Number(year), month, Number(day), hour, Number(minute), defaultTimeZone),
      ).toISOString();
  }
  const matches = [...text.matchAll(RESETS_PATTERN)];
  const match = matches.at(-1);
  if (!match) return null;
  const [, monthName, dayText, hourText, minuteText, meridiem, zone] = match;
  const timeZone = zone?.trim() || defaultTimeZone;
  if (!isTimeZone(timeZone)) return null;
  const hour = (Number(hourText) % 12) + (meridiem!.toLowerCase() === "pm" ? 12 : 0);
  const minute = Number(minuteText ?? 0);
  const today = wallDate(now, timeZone);
  if (monthName) {
    const month = MONTHS.indexOf(monthName.toLowerCase());
    if (month < 0) return null;
    // A date more than a day behind today is next year's (a reset is never far in the past).
    for (const year of [today.year, today.year + 1]) {
      const at = zonedTime(year, month, Number(dayText), hour, minute, timeZone);
      if (at > now - 86_400_000) return new Date(at).toISOString();
    }
    return null;
  }
  // A time up to an hour ago just passed (printed to the minute, read seconds later); earlier
  // than that it means tomorrow.
  for (const offsetDays of [0, 1]) {
    const at = zonedTime(today.year, today.month, today.day + offsetDays, hour, minute, timeZone);
    if (at > now - 3_600_000) return new Date(at).toISOString();
  }
  return null;
}

function isTimeZone(timeZone: string): boolean {
  try {
    return Boolean(new Intl.DateTimeFormat("en-US", { timeZone }));
  } catch {
    return false;
  }
}

function wallParts(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get("year"),
    month: get("month") - 1,
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

function wallDate(at: number, timeZone: string) {
  const { year, month, day } = wallParts(at, timeZone);
  return { year, month, day };
}

/** The instant a wall-clock time in `timeZone` names. */
function zonedTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const wall = Date.UTC(year, month, day, hour, minute);
  let at = wall;
  // Two passes settle the zone offset, DST changes included.
  for (let pass = 0; pass < 2; pass++) {
    const seen = wallParts(at, timeZone);
    const seenWall = Date.UTC(seen.year, seen.month, seen.day, seen.hour, seen.minute, seen.second);
    at += wall - seenWall;
  }
  return at;
}

// The environment that picks which login a provider CLI uses. Everything else in it (PATH,
// locale, the agent's own variables) doesn't change the account.
const LOGIN_ENV =
  /^(HOME|USERPROFILE|CLAUDE_CONFIG_DIR|CODEX_HOME|.+_API_KEY|.+_AUTH_TOKEN|.+_OAUTH_TOKEN|.+_BASE_URL)$/;

/**
 * Which account a usage limit belongs to: agents of one provider family and model running under
 * the same login share it. Two config dirs signed in to the same account count as two, which only
 * costs an extra probe. Hashed, so no credential is stored.
 */
export function limitAccount(
  provider: string,
  env: Readonly<Record<string, string | undefined>>,
  model?: string | null,
) {
  const family = provider.split("/")[0]!;
  const login = Object.keys(env)
    .filter((key) => LOGIN_ENV.test(key) && env[key])
    .sort()
    .map((key) => `${key}=${env[key]}`);
  // Per model too: Claude's weekly limits can be per model, and a Sonnet turn that completes
  // says nothing about an Opus limit.
  const hash = createHash("sha256")
    .update(JSON.stringify([login, model ?? null]))
    .digest("hex")
    .slice(0, 16);
  return `${family}:${hash}`;
}

/**
 * The account of a live agent: the daemon's env under the agent's own launch env, and its
 * configured model. Not the open session's env, which some providers report empty and others
 * fill from runtime settings, so a closed and an open session of one agent would differ.
 */
export function agentLimitAccount(
  agent: {
    provider: string;
    launchEnv?: Readonly<Record<string, string>>;
    config: { model?: string | null };
  },
  baseEnv: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return limitAccount(agent.provider, { ...baseEnv, ...agent.launchEnv }, agent.config.model);
}
