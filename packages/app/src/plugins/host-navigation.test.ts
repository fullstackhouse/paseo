import { describe, expect, it } from "vitest";
import { buildHostAgentDetailRoute, buildHostWorkspaceRoute } from "@/utils/host-routes";
import { createPluginHostNavigation } from "./host-navigation-model";
import { useSidebarViewStore } from "../stores/sidebar-view-store";
import type { InstalledPlugin } from "./types";

describe("plugin host navigation", () => {
  function setup(electron = true) {
    const destinations: unknown[] = [];
    const browsers: string[] = [];
    const focusedHosts: string[] = [];
    const workspaces = new Set(["selected:one", "remote:two"]);
    const screens: unknown[] = [];
    const plugins = [
      { serverId: "selected", id: "inbox", surfaces: [{ id: "review" }] },
      { serverId: "remote", id: "inbox", surfaces: [{ id: "review" }] },
      { serverId: "offline", id: "notes", surfaces: [{ id: "page" }] },
      { serverId: "remote", id: "notes", surfaces: [{ id: "page" }] },
    ] as unknown as InstalledPlugin[];
    const navigation = createPluginHostNavigation("selected", {
      browserAvailable: electron,
      isHostRegistered: (serverId: string) => serverId === "selected" || serverId === "remote",
      resolveWorkspace: ({ serverId, workspaceId }) =>
        workspaces.has(`${serverId}:${workspaceId}`) ? workspaceId : null,
      openAgent: (input) => {
        destinations.push(input);
        return buildHostAgentDetailRoute(input.serverId, input.agentId);
      },
      openWorkspace: (input) => {
        destinations.push(input);
        return buildHostWorkspaceRoute(input.serverId, input.workspaceId);
      },
      focusHost: (serverId) => {
        focusedHosts.push(serverId);
        useSidebarViewStore.getState().focusHost(serverId);
      },
      isHostOnline: (serverId) => serverId !== "offline",
      listPlugins: () => plugins,
      openScreen: (input) => screens.push(input),
      showExplorer: ({ serverId, workspaceId }) => ({
        mode: "pane",
        paneId: `explorer:${serverId}:${workspaceId}`,
      }),
      createBrowser: ({ initialUrl }) => {
        browsers.push(initialUrl);
        return { browserId: `browser-${browsers.length}` };
      },
    });
    return { navigation, destinations, browsers, workspaces, focusedHosts, screens };
  }

  it("passes an agent's timeline position through to the chat", () => {
    const { navigation, destinations } = setup();
    navigation.openAgent({ agentId: "a1", timelinePosition: { epoch: "e1", seq: 7 } });
    navigation.openAgent({ agentId: "a2", serverId: "remote" });
    expect(destinations).toEqual([
      { serverId: "selected", agentId: "a1", timelinePosition: { epoch: "e1", seq: 7 } },
      { serverId: "remote", agentId: "a2" },
    ]);
  });

  it("opens another plugin's screen on the selected or explicit host", () => {
    const { navigation, screens } = setup();
    navigation.openPluginScreen!({
      pluginId: "inbox",
      screenId: "review",
      params: { repo: "acme/shop", number: "12" },
    });
    navigation.openPluginScreen!({ pluginId: "inbox", screenId: "review", serverId: "remote" });
    expect(screens).toEqual([
      {
        serverId: "selected",
        pluginId: "inbox",
        screenId: "review",
        params: { repo: "acme/shop", number: "12" },
      },
      { serverId: "remote", pluginId: "inbox", screenId: "review", params: {} },
    ]);
  });

  it("opens a screen as a tab in the workspace it names", () => {
    const { navigation, destinations, screens } = setup();
    navigation.openPluginScreen!({
      pluginId: "inbox",
      screenId: "review",
      params: { runId: "r1" },
      workspaceId: "one",
    });
    expect(screens).toEqual([]);
    expect(destinations).toEqual([
      {
        serverId: "selected",
        workspaceId: "one",
        target: {
          kind: "plugin_screen",
          pluginId: "inbox",
          screenId: "review",
          params: { runId: "r1" },
        },
      },
    ]);
  });

  it("opens a screen tab in the workspace's Explorer sidebar when asked", () => {
    const { navigation, destinations } = setup();
    navigation.openPluginScreen!({
      pluginId: "inbox",
      screenId: "review",
      params: { runId: "r1" },
      workspaceId: "one",
      location: "explorer",
    });
    expect(destinations).toEqual([
      {
        serverId: "selected",
        workspaceId: "one",
        target: {
          kind: "plugin_screen",
          pluginId: "inbox",
          screenId: "review",
          params: { runId: "r1" },
        },
        placement: { mode: "pane", paneId: "explorer:selected:one" },
      },
    ]);
  });

  it("reports and refuses screens that are not on the host", () => {
    const { navigation, screens } = setup();
    expect(navigation.hasPluginScreen!({ pluginId: "inbox", screenId: "review" })).toBe(true);
    for (const target of [
      { pluginId: "missing", screenId: "review" },
      { pluginId: "inbox", screenId: "missing" },
      { pluginId: "inbox", screenId: "review", serverId: "unknown" },
    ]) {
      expect(navigation.hasPluginScreen!(target)).toBe(false);
      expect(() => navigation.openPluginScreen!(target)).toThrow("Plugin screen is unavailable");
    }
    expect(() =>
      navigation.openPluginScreen!({
        pluginId: "inbox",
        screenId: "review",
        params: { number: 12 } as unknown as Record<string, string>,
      }),
    ).toThrow("must be a string");
    expect(screens).toEqual([]);
  });

  it("opens a screen on another online host when the rendering host lacks its plugin", () => {
    const { navigation, destinations, screens } = setup();
    const target = { pluginId: "notes", screenId: "page" };
    expect(navigation.hasPluginScreen!(target)).toBe(true);
    navigation.openPluginScreen!({ ...target, params: { id: "n1" } });
    expect(destinations).toEqual([]);
    expect(screens).toEqual([
      { serverId: "remote", pluginId: "notes", screenId: "page", params: { id: "n1" } },
    ]);
    expect(navigation.hasPluginScreen!({ ...target, serverId: "selected" })).toBe(false);
  });

  it("opens another host's screen as a tab in the rendering host's workspace", () => {
    const { navigation, destinations, screens } = setup();
    navigation.openPluginScreen!({
      pluginId: "notes",
      screenId: "page",
      workspaceId: "one",
      location: "explorer",
    });
    expect(screens).toEqual([]);
    expect(destinations).toEqual([
      {
        serverId: "selected",
        workspaceId: "one",
        target: {
          kind: "plugin_screen",
          pluginId: "notes",
          screenId: "page",
          params: {},
          serverId: "remote",
        },
        placement: { mode: "pane", paneId: "explorer:selected:one" },
      },
    ]);
  });

  it("opens a named host's screen in a workspace on the host the caller names", () => {
    const { navigation, destinations } = setup();
    navigation.openPluginScreen!({
      pluginId: "inbox",
      screenId: "review",
      serverId: "remote",
      workspaceId: "one",
      workspaceServerId: "selected",
    });
    expect(destinations).toMatchObject([
      { serverId: "selected", workspaceId: "one", target: { serverId: "remote" } },
    ]);
  });

  it("focuses the destination host and clears filters that could hide its workspace", () => {
    useSidebarViewStore.setState({
      groupMode: "status",
      hostFilters: ["selected", "other"],
      projectFilters: ["old-project"],
      labelFilter: { labels: ["urgent"] },
    });
    const { navigation, destinations, focusedHosts } = setup(false);
    navigation.openAgent({ serverId: "remote", agentId: "agent-2", focusHost: true });
    expect(focusedHosts).toEqual(["remote"]);
    expect(destinations).toEqual([{ serverId: "remote", agentId: "agent-2" }]);
    expect(useSidebarViewStore.getState()).toMatchObject({
      groupMode: "status",
      hostFilters: ["remote"],
      projectFilters: [],
      labelFilter: { labels: [] },
    });
  });

  it("creates and focuses a local browser in the selected or explicit host workspace", () => {
    const { navigation, destinations, browsers } = setup();
    navigation.openBrowser!({ url: "https://example.com/one", workspaceId: "one" });
    navigation.openBrowser!({
      url: "https://example.com/two",
      workspaceId: "two",
      serverId: "remote",
    });
    expect(browsers).toEqual(["https://example.com/one", "https://example.com/two"]);
    expect(destinations).toEqual([
      {
        serverId: "selected",
        workspaceId: "one",
        target: { kind: "browser", browserId: "browser-1" },
      },
      {
        serverId: "remote",
        workspaceId: "two",
        target: { kind: "browser", browserId: "browser-2" },
      },
    ]);
  });

  it("can return from a remote workspace to the installation host without toggling it off", () => {
    const { navigation, destinations, focusedHosts } = setup();
    navigation.openWorkspace({ serverId: "remote", workspaceId: "two", focusHost: true });
    navigation.openWorkspace({ workspaceId: "one", focusHost: true });
    navigation.openWorkspace({ workspaceId: "one", focusHost: true });
    expect(focusedHosts).toEqual(["remote", "selected", "selected"]);
    expect(destinations).toEqual([
      { serverId: "remote", workspaceId: "two" },
      { serverId: "selected", workspaceId: "one" },
      { serverId: "selected", workspaceId: "one" },
    ]);
    expect(useSidebarViewStore.getState().hostFilters).toEqual(["selected"]);
  });

  it("focuses the host in the returned route for padded host IDs", () => {
    const { navigation, destinations, focusedHosts } = setup();
    navigation.openAgent({ serverId: " remote ", agentId: "agent-2", focusHost: true });
    navigation.openWorkspace({ serverId: " selected ", workspaceId: "one", focusHost: true });

    expect(destinations).toEqual([
      { serverId: " remote ", agentId: "agent-2" },
      { serverId: " selected ", workspaceId: "one" },
    ]);
    expect(focusedHosts).toEqual(["remote", "selected"]);
    expect(useSidebarViewStore.getState().hostFilters).toEqual(["selected"]);
  });

  it("leaves existing sidebar filters alone unless explicitly requested", () => {
    useSidebarViewStore.setState({
      hostFilters: ["remote"],
      projectFilters: ["pinned-project"],
      labelFilter: { labels: ["urgent"] },
    });
    const { navigation, destinations, focusedHosts } = setup();
    navigation.openAgent({ agentId: "agent-1", serverId: " remote " });
    navigation.openWorkspace({ workspaceId: "one", serverId: " selected ", focusHost: false });
    expect(destinations).toEqual([
      { serverId: " remote ", agentId: "agent-1" },
      { serverId: " selected ", workspaceId: "one" },
    ]);
    expect(focusedHosts).toEqual([]);
    expect(useSidebarViewStore.getState()).toMatchObject({
      hostFilters: ["remote"],
      projectFilters: ["pinned-project"],
      labelFilter: { labels: ["urgent"] },
    });
    expect(navigation.supportsFocusHost).toBe(true);
  });

  it("preserves sidebar filters when the navigation route has no destination", () => {
    const filters = {
      hostFilters: ["selected"],
      projectFilters: ["pinned-project"],
      labelFilter: { labels: ["urgent"] },
    };
    useSidebarViewStore.setState(filters);
    const { navigation } = setup();
    navigation.openAgent({ serverId: "remote", agentId: " ", focusHost: true });
    navigation.openWorkspace({ serverId: "remote", workspaceId: "", focusHost: true });

    expect(useSidebarViewStore.getState()).toMatchObject(filters);
  });

  it("preserves sidebar filters when the destination host has been removed", () => {
    const filters = {
      hostFilters: ["selected"],
      projectFilters: ["pinned-project"],
      labelFilter: { labels: ["urgent"] },
    };
    useSidebarViewStore.setState(filters);
    const { navigation, destinations } = setup();
    navigation.openAgent({ serverId: "removed", agentId: "agent-2", focusHost: true });
    navigation.openWorkspace({ serverId: "removed", workspaceId: "two", focusHost: true });

    expect(useSidebarViewStore.getState()).toMatchObject(filters);
    expect(destinations).toEqual([
      { serverId: "removed", agentId: "agent-2" },
      { serverId: "removed", workspaceId: "two" },
    ]);
  });

  it("does not change the filter when navigation rejects the target", () => {
    const focusedHosts: string[] = [];
    const unavailable = () => {
      throw new Error("Target unavailable");
    };
    const navigation = createPluginHostNavigation("selected", {
      browserAvailable: false,
      isHostRegistered: () => true,
      resolveWorkspace: () => null,
      openAgent: unavailable,
      openWorkspace: unavailable,
      createBrowser: unavailable,
      focusHost: (serverId) => focusedHosts.push(serverId),
      showExplorer: () => undefined,
      isHostOnline: () => true,
      listPlugins: () => [],
      openScreen: unavailable,
    });
    expect(() => navigation.openAgent({ agentId: "missing", focusHost: true })).toThrow(
      "Target unavailable",
    );
    expect(() => navigation.openWorkspace({ workspaceId: "missing", focusHost: true })).toThrow(
      "Target unavailable",
    );
    expect(focusedHosts).toEqual([]);
  });

  it("refuses unknown or removed workspaces before creating browser records", () => {
    const { navigation, destinations, browsers, workspaces } = setup();
    expect(() =>
      navigation.openBrowser!({ url: "https://example.com", workspaceId: "missing" }),
    ).toThrow("Workspace is unavailable");
    expect(() =>
      navigation.openBrowser!({
        url: "https://example.com",
        workspaceId: "one",
        serverId: "unknown",
      }),
    ).toThrow("Workspace is unavailable");
    workspaces.delete("selected:one");
    expect(() =>
      navigation.openBrowser!({ url: "https://example.com", workspaceId: "one" }),
    ).toThrow("Workspace is unavailable");
    expect(destinations).toEqual([]);
    expect(browsers).toEqual([]);
  });

  it("exposes no browser capability outside Electron and creates no tabs", () => {
    const { navigation, destinations, browsers } = setup(false);
    expect(navigation.openBrowser).toBeUndefined();
    expect(destinations).toEqual([]);
    expect(browsers).toEqual([]);
  });

  it.each(["javascript:alert(1)", "file:///tmp/file", "/relative", "invalid"])(
    "rejects %s before creating a browser",
    (url) => {
      const { navigation, browsers, destinations } = setup();
      expect(() => navigation.openBrowser!({ url, workspaceId: "one" })).toThrow("HTTP(S)");
      expect(browsers).toEqual([]);
      expect(destinations).toEqual([]);
    },
  );

  it("rejects an empty workspace before creating a browser", () => {
    const { navigation, browsers } = setup();
    expect(() => navigation.openBrowser!({ url: "https://example.com", workspaceId: "" })).toThrow(
      "workspaceId",
    );
    expect(browsers).toEqual([]);
  });
});
