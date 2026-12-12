import type { TFunction } from "i18next";
import { i18n } from "@/i18n/i18next";
import {
  formatPct,
  formatDisplayPct,
  formatProviderUsageLabel,
  formatUsageAccountName,
} from "./format";
import { displayPercent, resolveUsageReport } from "./model";
import { formatPace, usagePace } from "./pace";
import { effectiveUsagePins, usageReportsOn, type UsagePreferences } from "./preferences";
import type { UsageReportEntry, UsageTone } from "./types";

/** One summary window of one account, as the sidebar Usage item shows it. */
export interface PinnedUsageWindow {
  key: string;
  /** Accessible description, including the source, account, window and percent meaning. */
  label: string;
  /** The window's short name ("5h"), empty for none, or its label when the source sends none. */
  shortLabel: string;
  /** Bare period token ("5h", "wk", "mo") used when full short labels overflow the sidebar row. */
  compactLabel: string;
  /** The share shown, under the user's used/remaining preference. */
  percent: number;
  percentText: string;
  /**
   * When the window runs out at its current pace, or that it already has: "runs out Thu 14:20".
   * Empty for a window not at risk, which only the Hosts menu shows.
   */
  forecast: string;
  tone: UsageTone;
}

/** One account's summary windows, under its source's icon. */
export interface PinnedUsageSource {
  key: string;
  icon: string | null;
  windows: PinnedUsageWindow[];
}

/** How much of each window the one-line summary has room for. */
export type PinnedUsageLayout = "meters" | "labels" | "compact" | "percents";

// A meter narrower than this is a sliver that reads as noise rather than a share.
export const MIN_METER_WIDTH = 16;
/** The space between a meter and its text. */
export const METER_GAP = 4;

const DURATION_TOKEN_PATTERN = /^\d+[smhd]$/i;

function normalizePeriodToken(token: string): string | null {
  const lower = token.toLowerCase();
  if (lower === "wk" || lower === "weekly") return "wk";
  if (lower === "mo" || lower === "monthly") return "mo";
  if (DURATION_TOKEN_PATTERN.test(token)) return lower;
  return null;
}

/**
 * Extracts a bare period token ("5h", "wk", "mo") from a window's short label so tight sidebar
 * rows can keep shorthands visible instead of dropping every label when one window is scoped.
 */
function compactShortLabel(shortLabel: string): string {
  const trimmed = shortLabel.trim();
  if (trimmed === "") return "";
  const exact = normalizePeriodToken(trimmed);
  if (exact !== null) return exact;
  const parts = trimmed.split(/\s+/);
  if (parts.length > 1) {
    const first = normalizePeriodToken(parts[0]!);
    if (first !== null) return first;
    const last = normalizePeriodToken(parts[parts.length - 1]!);
    if (last !== null) return last;
  }
  return "";
}

/**
 * The richest layout that fits on one line: every window's meter, else its short label, else its
 * bare period shorthand, else its percent alone. Meters are all or none; a line never mixes them.
 * Until the widths are known it shows labels, which never flashes meters that turn out not to fit.
 */
export function choosePinnedUsageLayout(input: {
  available: number | null;
  labelsWidth: number | null;
  compactWidth: number | null;
  percentsWidth: number | null;
  windowCount: number;
}): PinnedUsageLayout {
  const { available, labelsWidth, compactWidth, percentsWidth, windowCount } = input;
  if (
    available === null ||
    labelsWidth === null ||
    compactWidth === null ||
    percentsWidth === null
  ) {
    return "labels";
  }
  if (labelsWidth + windowCount * (MIN_METER_WIDTH + METER_GAP) <= available) return "meters";
  if (labelsWidth <= available) return "labels";
  if (compactWidth <= available && compactWidth > percentsWidth) return "compact";
  return percentsWidth < labelsWidth ? "percents" : "labels";
}

function describe(entry: UsageReportEntry, windowLabel: string): string {
  return `${formatUsageAccountName(entry)} ${windowLabel}`;
}

/**
 * The pinned usage summary: one group per account in card order, each with its pinned windows in
 * its report's order. The sidebar Usage item (`atRiskOnly`, the default) keeps only the windows
 * that already ran out or will run out before they reset at their current pace; the Hosts menu
 * shows every pinned window. Accounts turned off or left with no window are left out.
 */
export function resolvePinnedUsage(
  reports: readonly UsageReportEntry[],
  preferences: UsagePreferences,
  now: number,
  t: TFunction = i18n.t,
  { atRiskOnly = true }: { atRiskOnly?: boolean } = {},
): PinnedUsageSource[] {
  const pins = effectiveUsagePins(preferences, reports);
  return usageReportsOn(reports, preferences).flatMap((entry) => {
    const { windows: reportWindows, forecastAt } = resolveUsageReport(entry, t);
    const windows = reportWindows.flatMap((window) => {
      const percent = displayPercent(window, preferences.displayAs);
      if (percent === null) return [];
      if (!pins.some((pin) => pin.sourceId === entry.sourceId && pin.windowId === window.id)) {
        return [];
      }
      const pace = usagePace(window, forecastAt, now);
      const atRisk = pace.kind === "reached" || pace.kind === "runsOut";
      const forecast = formatPace(pace, now, t);
      if (atRiskOnly && (!atRisk || !forecast?.label)) return [];
      const shortLabel = window.shortLabel ?? formatProviderUsageLabel(window.id, window.label, t);
      const description = `${describe(entry, formatProviderUsageLabel(window.id, window.label, t))} ${formatDisplayPct(percent, preferences.displayAs, undefined, t)}`;
      const forecastLabel = forecast?.label ?? "";
      return [
        {
          key: `${entry.id}/${window.id}`,
          label: forecastLabel === "" ? description : `${description}, ${forecastLabel}`,
          shortLabel,
          compactLabel: compactShortLabel(shortLabel),
          percent,
          percentText: formatPct(percent),
          forecast: forecastLabel,
          tone: forecast?.tone ?? window.tone ?? "default",
        },
      ];
    });
    if (windows.length === 0) return [];
    return [
      {
        key: entry.id,
        icon: entry.icon ?? null,
        windows,
      },
    ];
  });
}
