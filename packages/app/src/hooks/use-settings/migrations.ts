import { z } from "zod";
import { readValidatedJson } from "@/storage/validated-storage";
import { APP_SETTINGS_KEY, SETTINGS_MIGRATIONS_KEY } from "./keys";
import type { AppSettings, KeyValueStorage } from "./storage";

const AppliedMigrationsSchema = z.strictObject({ applied: z.array(z.string()) });

/**
 * `sendBehavior` defaulted to "interrupt" for the months before steering existed, and defaults
 * are materialized into storage on first load, so a stored "interrupt" cannot be told apart from
 * a deliberate one. This flips every stored "interrupt" to "steer" exactly once; picking
 * "interrupt" afterwards sticks.
 */
const STEER_DEFAULT_MIGRATION = "steer-default";

/**
 * Existing installs carry whichever chat display v0.14 materialized for them (Full or collapse
 * tool calls from the legacy tool call preference, collapse turns on new installs), which cannot
 * be told apart from a deliberate pick. This moves every
 * existing install to collapse tool calls once; picking another display afterwards sticks.
 * Only installs that have run migrations before are moved: a fresh profile has nothing stale,
 * and keeps whatever its storage was seeded with.
 */
const COLLAPSE_TOOL_CALLS_DEFAULT_MIGRATION = "collapse-tool-calls-default";

/**
 * Entering a workspace opened the Explorer only "when something needs you" by default, and that
 * default was materialized into storage, so it cannot be told apart from a deliberate pick. This
 * moves every existing install to "always" once; picking another value afterwards sticks. A fresh
 * profile has nothing stale and keeps whatever its storage was seeded with.
 */
const EXPLORER_ALWAYS_DEFAULT_MIGRATION = "explorer-always-default";

/**
 * "Install updates when idle" defaulted to off, and that default was materialized into storage,
 * so a stored off cannot be told apart from a deliberate one. This turns it on for every existing
 * install once; turning it off afterwards sticks.
 */
const AUTO_INSTALL_UPDATES_DEFAULT_MIGRATION = "auto-install-updates-default";

/** Existing mobile installs materialized the old 15px content default in storage. */
const MOBILE_CONTENT_16_MIGRATION = "mobile-content-16";

async function readRawSettings(storage: KeyValueStorage): Promise<Record<string, unknown>> {
  const raw = await storage.getItem(APP_SETTINGS_KEY);
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Brings stored settings up to date, returning what the caller should use. Owns both writes so
 * the marker can only ever be written after the settings it describes: a failed marker write
 * leaves the migration to re-run harmlessly, while a failed settings write must leave the marker
 * unwritten or the migration is lost for good.
 */
export async function migrateAppSettings(
  settings: AppSettings,
  storage: KeyValueStorage,
  options: { native?: boolean } = {},
): Promise<AppSettings> {
  const migrationMarker = await readValidatedJson(
    storage,
    SETTINGS_MIGRATIONS_KEY,
    AppliedMigrationsSchema,
  );
  const applied = new Set(migrationMarker?.applied ?? []);
  let addedMigration = false;

  let migrated = settings;
  if (!applied.has(STEER_DEFAULT_MIGRATION)) {
    migrated =
      migrated.sendBehavior === "interrupt" ? { ...migrated, sendBehavior: "steer" } : migrated;
    applied.add(STEER_DEFAULT_MIGRATION);
    addedMigration = true;
  }

  if (!applied.has(COLLAPSE_TOOL_CALLS_DEFAULT_MIGRATION)) {
    migrated =
      migrationMarker === null || migrated.chatDisplay === "collapseToolCalls"
        ? migrated
        : { ...migrated, chatDisplay: "collapseToolCalls" };
    applied.add(COLLAPSE_TOOL_CALLS_DEFAULT_MIGRATION);
    addedMigration = true;
  }

  if (!applied.has(EXPLORER_ALWAYS_DEFAULT_MIGRATION)) {
    migrated =
      migrationMarker === null || migrated.explorerOnWorkspaceEnter === "always"
        ? migrated
        : { ...migrated, explorerOnWorkspaceEnter: "always" };
    applied.add(EXPLORER_ALWAYS_DEFAULT_MIGRATION);
    addedMigration = true;
  }

  if (!applied.has(AUTO_INSTALL_UPDATES_DEFAULT_MIGRATION)) {
    migrated = migrated.autoInstallUpdatesWhenIdle
      ? migrated
      : { ...migrated, autoInstallUpdatesWhenIdle: true };
    applied.add(AUTO_INSTALL_UPDATES_DEFAULT_MIGRATION);
    addedMigration = true;
  }

  if (options.native && !applied.has(MOBILE_CONTENT_16_MIGRATION)) {
    migrated = migrated.contentFontSize === 15 ? { ...migrated, contentFontSize: 16 } : migrated;
    applied.add(MOBILE_CONTENT_16_MIGRATION);
    addedMigration = true;
  }

  if (!addedMigration) {
    return settings;
  }

  if (migrated !== settings) {
    // Patch only what a migration changed onto the raw blob, so values this build cannot parse
    // (written by a newer one) survive.
    const changed = Object.fromEntries(
      Object.entries(migrated).filter(
        ([key, value]) => settings[key as keyof AppSettings] !== value,
      ),
    );
    await storage.setItem(
      APP_SETTINGS_KEY,
      JSON.stringify({ ...(await readRawSettings(storage)), ...changed }),
    );
  }

  await storage.setItem(SETTINGS_MIGRATIONS_KEY, JSON.stringify({ applied: [...applied] }));
  return migrated;
}
