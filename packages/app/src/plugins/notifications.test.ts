import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InstalledPlugin } from "./types";

const os = vi.hoisted(() => ({
  supported: true,
  sent: [] as unknown[],
}));

vi.mock("@/utils/os-notifications", () => ({
  isOsNotificationSupported: () => os.supported,
  sendOsNotification: async (payload: unknown) => {
    os.sent.push(payload);
    return true;
  },
}));

const { buildPluginNotificationPayload, createPluginNotify } = await import("./notifications");

const plugin = {
  id: "review",
  serverId: "host",
  surfaces: [{ id: "pr" }],
  lifetime: new AbortController(),
} as unknown as InstalledPlugin;

describe("plugin notifications", () => {
  beforeEach(() => {
    os.supported = true;
    os.sent = [];
  });

  it("encodes a plugin screen click target", () => {
    expect(
      buildPluginNotificationPayload(plugin, {
        title: "Review requested",
        body: "Open the pull request",
        open: { screenId: "pr", params: { number: "4" } },
      }),
    ).toEqual({
      title: "Review requested",
      body: "Open the pull request",
      data: {
        serverId: "host",
        pluginId: "review",
        pluginScreenId: "pr",
        pluginScreenParams: { number: "4" },
      },
    });
  });

  it("encodes a URL click target", () => {
    expect(
      buildPluginNotificationPayload(plugin, {
        title: "Build failed",
        open: { url: "https://example.com/build/9" },
      }),
    ).toEqual({ title: "Build failed", data: { openUrl: "https://example.com/build/9" } });
  });

  it("sends no click target without open", () => {
    expect(buildPluginNotificationPayload(plugin, { title: "Done" })).toEqual({ title: "Done" });
  });

  it.each([
    [{ title: " " }, "non-empty title"],
    [{ title: "T", body: 3 }, "body must be a string"],
    [{ title: "T", open: { url: "javascript:alert(1)" } }, "absolute HTTP(S) URL"],
    [{ title: "T", open: { screenId: "missing" } }, "Plugin screen is unavailable: missing"],
    [{ title: "T", open: { screenId: "pr", params: { n: 1 } } }, "param n must be a string"],
  ])("rejects %j", (input, message) => {
    expect(() => buildPluginNotificationPayload(plugin, input)).toThrow(message);
  });

  it("sends through the OS notification path", async () => {
    const notify = createPluginNotify(plugin);
    await expect(notify?.({ title: "Done", open: { screenId: "pr" } })).resolves.toBe(true);
    expect(os.sent).toEqual([
      {
        title: "Done",
        data: {
          serverId: "host",
          pluginId: "review",
          pluginScreenId: "pr",
          pluginScreenParams: {},
        },
      },
    ]);
  });

  it("is absent where OS notifications are unsupported", () => {
    os.supported = false;
    expect(createPluginNotify(plugin)).toBeUndefined();
  });

  it("shows nothing after the plugin stops", async () => {
    const lifetime = new AbortController();
    const notify = createPluginNotify({ ...plugin, lifetime } as InstalledPlugin);
    lifetime.abort();
    await expect(notify?.({ title: "Late" })).resolves.toBe(false);
    expect(os.sent).toEqual([]);
  });
});
