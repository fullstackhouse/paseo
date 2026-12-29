import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { InstalledPlugin } from "./types";
import {
  currentPluginScreen,
  describePluginSurfacePlaceholder,
  getPluginSurfaceContributionServerIds,
  parsePluginOpenScreenInput,
  resolvePluginScreenTitle,
  resolvePluginSurfaceContribution,
  resolvePluginSurfacePlaceholder,
  resolvePluginScreenFallbackHost,
  shouldShowPluginHostPicker,
} from "./surface-contribution";

it("shows loading instead of unavailable while the host catalog is pending", () => {
  expect(
    resolvePluginSurfacePlaceholder({ connectionStatus: "online", catalogStatus: "loading" }),
  ).toBe("loading");
});

it.each([
  ["online", "ready", "unavailable"],
  ["online", "error", "error"],
  ["connecting", "ready", "loading"],
  ["offline", "loading", "offline"],
  ["error", "loading", "offline"],
] as const)("shows %s host with %s catalog as %s", (connectionStatus, catalogStatus, expected) => {
  expect(resolvePluginSurfacePlaceholder({ connectionStatus, catalogStatus })).toBe(expected);
});

it("names the plugin's host only when it is another one", () => {
  expect(describePluginSurfacePlaceholder("offline", "Laptop")).toBe(
    "This plugin runs on Laptop, which is offline.",
  );
  expect(describePluginSurfacePlaceholder("offline", null)).toBe("Plugin host is offline.");
});

function installation(
  serverId: string,
  surfaces: string[],
  sidebarItems: Array<{ id: string; surface: string }> = [],
  pluginId = "review",
): InstalledPlugin {
  return {
    id: pluginId,
    serverId,
    clientBundle: serverId,
    lifetime: new AbortController(),
    locale: "en",
    i18n: new PluginTranslationRuntime({ getLocale: () => "en", subscribe: () => () => {} }),
    queryClient: new QueryClient(),
    paseo: {} as InstalledPlugin["paseo"],
    invoke: async () => undefined,
    isRunningOnHost: () => true,
    subscribe: () => {
      throw new Error("Subscriptions are not used here");
    },
    cleanup: () => undefined,
    settingsScreens: [],
    surfaces: surfaces.map((id) => ({ id, title: id, Component: () => null })),
    sidebarViews: [],
    sidebarItems: { header: [], footer: [] },
    workspaceRowBadgeItems: [],
    legacySidebarItems: sidebarItems.map((item) => ({
      ...item,
      title: item.id,
      icon: "Blocks",
    })),
    filePanels: [],
    composerItems: [],
    composerPillItems: [],
    newWorkspaceItems: [],
    workspacePanels: [],
    actions: [],
    keybindings: [],
    commandCenterItems: [],
    clientSlashCommands: [],
    linkHandlers: [],
    attachmentSources: [],
    attachmentActions: [],
    themes: [],
    timelineTransformers: [],
    timelineRenderers: [],
    notificationOpenHandlers: [],
    chatFooterItems: [],
  };
}

describe("plugin surface contribution identity", () => {
  const installations = [
    installation(
      "host-v1",
      ["overview", "surface-v1"],
      [{ id: "overview", surface: "surface-v1" }],
    ),
    installation(
      "host-v2",
      ["overview", "surface-v2"],
      [{ id: "overview", surface: "surface-v2" }],
    ),
    installation("same-surface", ["overview"]),
    installation("other-contribution", ["surface-v1"], [{ id: "other", surface: "surface-v1" }]),
    installation(
      "other-plugin",
      ["overview", "surface-v1"],
      [{ id: "overview", surface: "surface-v1" }],
      "other",
    ),
  ];

  it("resolves a sidebar contribution by its explicit identity across host version drift", () => {
    const identity = { kind: "sidebar", id: "overview" } as const;
    const resolved = resolvePluginSurfaceContribution(installations[0] ?? null, identity);

    expect(resolved.sidebarItem?.id).toBe("overview");
    expect(resolved.surface?.id).toBe("surface-v1");
    expect(getPluginSurfaceContributionServerIds(installations, "review", identity)).toEqual([
      "host-v1",
      "host-v2",
      "same-surface",
    ]);
  });

  it("does not let a same-id sidebar contribution capture a direct surface", () => {
    const identity = { kind: "surface", id: "overview" } as const;
    const resolved = resolvePluginSurfaceContribution(installations[0] ?? null, identity);

    expect(resolved.sidebarItem).toBeNull();
    expect(resolved.surface?.id).toBe("overview");
    expect(getPluginSurfaceContributionServerIds(installations, "review", identity)).toEqual([
      "host-v1",
      "host-v2",
      "same-surface",
    ]);
  });

  it("opens a direct screen without borrowing a legacy item that points at it", () => {
    const resolved = resolvePluginSurfaceContribution(installations[0] ?? null, {
      kind: "surface",
      id: "surface-v1",
    });

    expect(resolved.sidebarItem).toBeNull();
    expect(resolved.surface?.id).toBe("surface-v1");
  });

  it("resolves an old sidebar link to the same-id screen once the plugin has migrated", () => {
    const resolved = resolvePluginSurfaceContribution(installations[2] ?? null, {
      kind: "sidebar",
      id: "overview",
    });

    expect(resolved.sidebarItem).toBeNull();
    expect(resolved.surface?.id).toBe("overview");
    expect(
      resolvePluginSurfaceContribution(installations[2] ?? null, { kind: "sidebar", id: "missing" })
        .surface,
    ).toBeNull();
  });
});

describe("currentPluginScreen", () => {
  const plugin = installation(
    "local",
    ["overview", "details"],
    [{ id: "legacy", surface: "details" }],
  );

  it("reads the open screen and its params from direct and legacy routes on the installation's host", () => {
    expect(
      currentPluginScreen(plugin, "/h/local/plugin/review/surface/overview", {
        serverId: "local",
        pluginId: "review",
        contributionKind: "surface",
        contributionId: "overview",
        "param.botId": "bot-2",
      }),
    ).toEqual({ screenId: "overview", params: { botId: "bot-2" } });
    expect(currentPluginScreen(plugin, "/h/local/plugin/review/sidebar/legacy", {})).toEqual({
      screenId: "details",
      params: {},
    });
  });

  it("is null on another host, another plugin, or a missing screen", () => {
    expect(currentPluginScreen(plugin, "/h/remote/plugin/review/surface/overview", {})).toBeNull();
    expect(currentPluginScreen(plugin, "/h/local/plugin/other/surface/overview", {})).toBeNull();
    expect(currentPluginScreen(plugin, "/h/local/plugin/review/surface/missing", {})).toBeNull();
    expect(currentPluginScreen(plugin, "/h/local/workspace/abc", {})).toBeNull();
  });
});

describe("parsePluginOpenScreenInput", () => {
  const plugin = installation("local", ["bot"]);

  it("accepts a registered screen with or without string params, under any key", () => {
    expect(parsePluginOpenScreenInput(plugin, { screenId: "bot" })).toEqual({
      screenId: "bot",
      params: {},
      workspaceId: null,
      workspaceServerId: null,
      location: "workspace",
    });
    expect(parsePluginOpenScreenInput(plugin, { screenId: "bot", params: { botId: "2" } })).toEqual(
      {
        screenId: "bot",
        params: { botId: "2" },
        workspaceId: null,
        workspaceServerId: null,
        location: "workspace",
      },
    );
    expect(
      parsePluginOpenScreenInput(plugin, { screenId: "bot", params: { serverId: "x" } }),
    ).toEqual({
      screenId: "bot",
      params: { serverId: "x" },
      workspaceId: null,
      workspaceServerId: null,
      location: "workspace",
    });
  });

  it("takes a workspace to open the screen in as a tab", () => {
    expect(parsePluginOpenScreenInput(plugin, { screenId: "bot", workspaceId: " ws-1 " })).toEqual({
      screenId: "bot",
      params: {},
      workspaceId: "ws-1",
      workspaceServerId: null,
      location: "workspace",
    });
    expect(parsePluginOpenScreenInput(plugin, { screenId: "bot", workspaceId: " " })).toMatchObject(
      {
        workspaceId: null,
      },
    );
    expect(() => parsePluginOpenScreenInput(plugin, { screenId: "bot", workspaceId: 1 })).toThrow(
      "workspaceId must be a string",
    );
  });

  it("takes the host of the workspace", () => {
    const input = { screenId: "bot", workspaceId: "ws-1" };
    expect(
      parsePluginOpenScreenInput(plugin, { ...input, workspaceServerId: " remote " }),
    ).toMatchObject({ workspaceId: "ws-1", workspaceServerId: "remote" });
    expect(() => parsePluginOpenScreenInput(plugin, { ...input, workspaceServerId: 1 })).toThrow(
      "workspaceServerId must be a string",
    );
  });

  it("takes the Explorer sidebar as the tab's location", () => {
    expect(
      parsePluginOpenScreenInput(plugin, {
        screenId: "bot",
        workspaceId: "ws-1",
        location: "explorer",
      }),
    ).toMatchObject({ workspaceId: "ws-1", location: "explorer" });
    expect(() =>
      parsePluginOpenScreenInput(plugin, {
        screenId: "bot",
        workspaceId: "ws-1",
        location: "side",
      }),
    ).toThrow('location must be "workspace" or "explorer"');
  });

  it("throws on a bare id, an unknown screen, or params that are not strings", () => {
    expect(() => parsePluginOpenScreenInput(plugin, "bot")).toThrow(
      "{ screenId, params?, workspaceId?, workspaceServerId?, location? }",
    );
    expect(() => parsePluginOpenScreenInput(plugin, { screenId: "missing" })).toThrow(
      "unavailable: missing",
    );
    expect(() =>
      parsePluginOpenScreenInput(plugin, { screenId: "bot", params: { botId: 2 } }),
    ).toThrow("botId must be a string");
    expect(() => parsePluginOpenScreenInput(plugin, { screenId: "bot", params: ["2"] })).toThrow(
      "must be an object of strings",
    );
  });
});

describe("resolvePluginScreenTitle", () => {
  const resolve = new PluginTranslationRuntime({ getLocale: () => "en", subscribe: () => () => {} })
    .resolve;
  const Component = () => null;
  const botNames: Record<string, string> = { "bot-1": "Bot 1", "bot-2": "Bot 2" };
  const bot = {
    id: "bot",
    title: (params: Record<string, string>) => botNames[params.botId] ?? "",
    Component,
  };

  it("uses a string title as is", () => {
    expect(
      resolvePluginScreenTitle({ id: "deploys", title: "Deploys", Component }, null, {}, resolve),
    ).toBe("Deploys");
  });

  it("derives a function title from the params it is given", () => {
    expect(resolvePluginScreenTitle(bot, null, { botId: "bot-2" }, resolve)).toBe("Bot 2");
    expect(resolvePluginScreenTitle(bot, null, { botId: "bot-1" }, resolve)).toBe("Bot 1");
  });

  it("falls back to the screen id when the function returns empty or throws", () => {
    expect(resolvePluginScreenTitle(bot, null, { botId: "missing" }, resolve)).toBe("bot");
    const throwing = {
      id: "bot",
      title: () => {
        throw new Error("no bots loaded");
      },
      Component,
    };
    expect(resolvePluginScreenTitle(throwing, null, {}, resolve)).toBe("bot");
  });

  it("uses the title of a legacy item that points at the screen", () => {
    const legacy = { id: "entry", title: "Legacy entry", icon: "Server", surface: "main" };
    expect(
      resolvePluginScreenTitle({ id: "main", title: "main", Component }, legacy, {}, resolve),
    ).toBe("Legacy entry");
  });
});

describe("screens that show every host", () => {
  function allHosts(serverId: string, hostPicker: boolean): InstalledPlugin {
    const plugin = installation(serverId, ["asks"]);
    // eslint-disable-next-line no-map-spread
    plugin.surfaces = plugin.surfaces.map((surface) => ({ ...surface, hostPicker }));
    return plugin;
  }
  const identity = { kind: "surface", id: "asks" } as const;
  const online = new Map([
    ["a", "online"],
    ["b", "online"],
    ["c", "offline"],
  ] as const);

  it("keeps the host picker by default and leaves it out when the screen opts out", () => {
    const [byDefault] = allHosts("a", true).surfaces;
    const [optedOut] = allHosts("a", false).surfaces;
    expect(shouldShowPluginHostPicker(byDefault ?? null, 2)).toBe(true);
    expect(shouldShowPluginHostPicker({ ...byDefault!, hostPicker: undefined }, 2)).toBe(true);
    expect(shouldShowPluginHostPicker(byDefault ?? null, 1)).toBe(false);
    expect(shouldShowPluginHostPicker(optedOut ?? null, 2)).toBe(false);
  });

  it("opens an opted-out screen through another online host when its own host cannot render it", () => {
    const installations = [allHosts("b", false), allHosts("c", false)];
    expect(
      resolvePluginScreenFallbackHost({
        installations,
        pluginId: "review",
        identity,
        serverId: "a",
        canRender: false,
        statuses: online,
      }),
    ).toBe("b");
  });

  it("stays on a host that still renders the screen, so a mounted screen keeps its state", () => {
    expect(
      resolvePluginScreenFallbackHost({
        installations: [allHosts("a", false), allHosts("b", false)],
        pluginId: "review",
        identity,
        serverId: "a",
        canRender: true,
        statuses: new Map([
          ["a", "offline"],
          ["b", "online"],
        ]),
      }),
    ).toBeNull();
  });

  it("never moves a default screen or moves to an offline host", () => {
    const input = {
      pluginId: "review",
      identity,
      serverId: "a",
      canRender: false,
      statuses: online,
    } as const;
    expect(
      resolvePluginScreenFallbackHost({ ...input, installations: [allHosts("b", true)] }),
    ).toBeNull();
    expect(
      resolvePluginScreenFallbackHost({ ...input, installations: [allHosts("c", false)] }),
    ).toBeNull();
  });
});
