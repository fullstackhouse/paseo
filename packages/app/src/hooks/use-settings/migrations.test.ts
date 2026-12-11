import { describe, expect, it } from "vitest";
import { createInMemoryKeyValueStorage } from "./fakes";
import { APP_SETTINGS_KEY, SETTINGS_MIGRATIONS_KEY } from "./keys";
import { migrateAppSettings } from "./migrations";
import { DEFAULT_CLIENT_SETTINGS, type AppSettings, type SendBehavior } from "./storage";

function settingsWith(sendBehavior: SendBehavior): AppSettings {
  return { ...DEFAULT_CLIENT_SETTINGS, sendBehavior };
}

type Storage = ReturnType<typeof createInMemoryKeyValueStorage>;

function appliedIds(storage: Storage): string[] {
  const raw = storage.entries.get(SETTINGS_MIGRATIONS_KEY);
  return raw === undefined ? [] : JSON.parse(raw).applied;
}

function storedSendBehavior(storage: Storage): SendBehavior | undefined {
  const raw = storage.entries.get(APP_SETTINGS_KEY);
  return raw === undefined ? undefined : JSON.parse(raw).sendBehavior;
}

function storedChatDisplay(storage: Storage): string | undefined {
  const raw = storage.entries.get(APP_SETTINGS_KEY);
  return raw === undefined ? undefined : JSON.parse(raw).chatDisplay;
}

function storedContentFontSize(storage: Storage): number | undefined {
  const raw = storage.entries.get(APP_SETTINGS_KEY);
  return raw === undefined ? undefined : JSON.parse(raw).contentFontSize;
}

/** An in-memory storage whose write to `failingKey` always throws, as a full disk would. */
function createFailingWriteStorage(failingKey: string): Storage {
  const storage = createInMemoryKeyValueStorage();
  const setItem = storage.setItem.bind(storage);
  return Object.assign(storage, {
    async setItem(key: string, value: string) {
      if (key === failingKey) throw new Error(`write to ${key} failed`);
      await setItem(key, value);
    },
  });
}

describe("migrateAppSettings", () => {
  it("flips a stored interrupt to steer and marks itself applied", async () => {
    const storage = createInMemoryKeyValueStorage();

    const result = await migrateAppSettings(settingsWith("interrupt"), storage);

    expect(result.sendBehavior).toBe("steer");
    expect(storedSendBehavior(storage)).toBe("steer");
    expect(appliedIds(storage)).toEqual([
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
    ]);
  });

  it("leaves interrupt alone once the migration has run", async () => {
    const storage = createInMemoryKeyValueStorage();
    await migrateAppSettings(settingsWith("interrupt"), storage);

    const result = await migrateAppSettings(settingsWith("interrupt"), storage);

    expect(result.sendBehavior).toBe("interrupt");
  });

  it("leaves queue alone", async () => {
    const storage = createInMemoryKeyValueStorage();

    const result = await migrateAppSettings(settingsWith("queue"), storage);

    expect(result.sendBehavior).toBe("queue");
    expect(storage.entries.has(APP_SETTINGS_KEY)).toBe(false);
    expect(appliedIds(storage)).toEqual([
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
    ]);
  });

  it("marks itself applied on a fresh install without rewriting settings", async () => {
    const storage = createInMemoryKeyValueStorage();

    await migrateAppSettings(settingsWith("steer"), storage);

    expect(storage.entries.has(APP_SETTINGS_KEY)).toBe(false);
    expect(appliedIds(storage)).toEqual([
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
    ]);
  });

  it("keeps unknown migration ids written by a newer client", async () => {
    const storage = createInMemoryKeyValueStorage({
      [SETTINGS_MIGRATIONS_KEY]: JSON.stringify({ applied: ["some-later-migration"] }),
    });

    await migrateAppSettings(settingsWith("interrupt"), storage);

    expect(appliedIds(storage)).toEqual([
      "some-later-migration",
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
    ]);
  });

  it("migrates every mobile 15px content preference to 16px", async () => {
    const storage = createInMemoryKeyValueStorage();
    const settings = { ...settingsWith("steer"), contentFontSize: 15 };

    const result = await migrateAppSettings(settings, storage, { native: true });

    expect(result.contentFontSize).toBe(16);
    expect(storedContentFontSize(storage)).toBe(16);
    expect(appliedIds(storage)).toEqual([
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
      "mobile-content-16",
    ]);
  });

  it("leaves a 15px web content preference unchanged", async () => {
    const storage = createInMemoryKeyValueStorage();
    const settings = { ...settingsWith("steer"), contentFontSize: 15 };

    const result = await migrateAppSettings(settings, storage, { native: false });

    expect(result.contentFontSize).toBe(15);
    expect(storedContentFontSize(storage)).toBeUndefined();
    expect(appliedIds(storage)).toEqual([
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
    ]);
  });

  it("lets a mobile user choose 15px after the default migration ran", async () => {
    const storage = createInMemoryKeyValueStorage();
    await migrateAppSettings({ ...settingsWith("steer"), contentFontSize: 15 }, storage, {
      native: true,
    });

    const result = await migrateAppSettings(
      { ...settingsWith("steer"), contentFontSize: 15 },
      storage,
      { native: true },
    );

    expect(result.contentFontSize).toBe(15);
  });

  it.each(["full", "collapseTurns"] as const)(
    "moves an existing install's %s chat display to collapse tool calls once",
    async (chatDisplay) => {
      const storage = createInMemoryKeyValueStorage({
        [SETTINGS_MIGRATIONS_KEY]: JSON.stringify({ applied: ["steer-default"] }),
      });

      const result = await migrateAppSettings({ ...settingsWith("steer"), chatDisplay }, storage);

      expect(result.chatDisplay).toBe("collapseToolCalls");
      expect(storedChatDisplay(storage)).toBe("collapseToolCalls");
    },
  );

  it("keeps a fresh profile's chat display and marks the migration applied", async () => {
    const storage = createInMemoryKeyValueStorage();

    const result = await migrateAppSettings(
      { ...settingsWith("steer"), chatDisplay: "full" },
      storage,
    );

    expect(result.chatDisplay).toBe("full");
    expect(storage.entries.has(APP_SETTINGS_KEY)).toBe(false);
    expect(appliedIds(storage)).toContain("collapse-tool-calls-default");
  });

  it("lets a user choose full after the collapse tool calls migration ran", async () => {
    const storage = createInMemoryKeyValueStorage({
      [SETTINGS_MIGRATIONS_KEY]: JSON.stringify({ applied: ["steer-default"] }),
    });
    await migrateAppSettings({ ...settingsWith("steer"), chatDisplay: "full" }, storage);

    const result = await migrateAppSettings(
      { ...settingsWith("steer"), chatDisplay: "full" },
      storage,
    );

    expect(result.chatDisplay).toBe("full");
  });

  it("stays unmarked when the settings write fails, so a later launch retries", async () => {
    const storage = createFailingWriteStorage(APP_SETTINGS_KEY);

    await expect(migrateAppSettings(settingsWith("interrupt"), storage)).rejects.toThrow();

    expect(appliedIds(storage)).toEqual([]);
  });

  it("re-runs harmlessly when the marker write fails after settings landed", async () => {
    const failing = createFailingWriteStorage(SETTINGS_MIGRATIONS_KEY);
    await expect(migrateAppSettings(settingsWith("interrupt"), failing)).rejects.toThrow();
    expect(storedSendBehavior(failing)).toBe("steer");

    const recovered = createInMemoryKeyValueStorage(Object.fromEntries(failing.entries));
    const result = await migrateAppSettings(settingsWith("steer"), recovered);

    expect(result.sendBehavior).toBe("steer");
    expect(appliedIds(recovered)).toEqual([
      "steer-default",
      "collapse-tool-calls-default",
      "explorer-always-default",
      "auto-install-updates-default",
    ]);
  });

  it("moves the Explorer to open on every workspace once, then keeps a later pick", async () => {
    const storage = createInMemoryKeyValueStorage();
    storage.entries.set(SETTINGS_MIGRATIONS_KEY, JSON.stringify({ applied: ["steer-default"] }));
    const needed: AppSettings = { ...DEFAULT_CLIENT_SETTINGS, explorerOnWorkspaceEnter: "needed" };

    const first = await migrateAppSettings(needed, storage);
    expect(first.explorerOnWorkspaceEnter).toBe("always");
    expect(JSON.parse(storage.entries.get(APP_SETTINGS_KEY) ?? "{}").explorerOnWorkspaceEnter).toBe(
      "always",
    );

    const never: AppSettings = { ...DEFAULT_CLIENT_SETTINGS, explorerOnWorkspaceEnter: "never" };
    expect((await migrateAppSettings(never, storage)).explorerOnWorkspaceEnter).toBe("never");
  });

  it("turns on installing updates when idle once, then keeps a later off", async () => {
    const storage = createInMemoryKeyValueStorage();
    const off: AppSettings = { ...DEFAULT_CLIENT_SETTINGS, autoInstallUpdatesWhenIdle: false };

    const first = await migrateAppSettings(off, storage);
    expect(first.autoInstallUpdatesWhenIdle).toBe(true);
    expect(
      JSON.parse(storage.entries.get(APP_SETTINGS_KEY) ?? "{}").autoInstallUpdatesWhenIdle,
    ).toBe(true);

    expect((await migrateAppSettings(off, storage)).autoInstallUpdatesWhenIdle).toBe(false);
  });

  it("leaves a fresh profile's seeded Explorer setting alone", async () => {
    const storage = createInMemoryKeyValueStorage();
    const needed: AppSettings = { ...DEFAULT_CLIENT_SETTINGS, explorerOnWorkspaceEnter: "needed" };

    expect((await migrateAppSettings(needed, storage)).explorerOnWorkspaceEnter).toBe("needed");
  });
});
