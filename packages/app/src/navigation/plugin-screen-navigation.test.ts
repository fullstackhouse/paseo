import { describe, expect, it, vi } from "vitest";
import { openPluginScreenRoute } from "./plugin-screen-navigation";

const PLUGIN_ROUTE = "plugin/[pluginId]/[contributionKind]/[contributionId]";

function pluginScreen(
  contributionId: string,
  options: { pluginId?: string; params?: Record<string, string> } = {},
) {
  const pluginId = options.pluginId ?? "paseo-inbox";
  return {
    key: `${pluginId}-${contributionId}`,
    name: PLUGIN_ROUTE,
    params: {
      serverId: "host-1",
      pluginId,
      contributionKind: "surface",
      contributionId,
      ...options.params,
    },
  };
}

function rootState(hostRoutes: object[], serverId = "host-1") {
  return {
    key: "root",
    index: 0,
    routes: [
      {
        name: "h/[serverId]",
        params: { serverId },
        state: { key: "host-stack", index: hostRoutes.length - 1, routes: hostRoutes },
      },
    ],
  };
}

function open(state: unknown, route: string) {
  const deps = { getRootState: () => state, dispatch: vi.fn(), push: vi.fn() };
  openPluginScreenRoute(route, deps);
  return deps;
}

const INBOX_CARDS = "/h/host-1/plugin/paseo-inbox/surface/inbox?param.view=cards";
const REVIEW_B = "/h/host-1/plugin/paseo-inbox/surface/review?param.runId=b";

describe("openPluginScreenRoute", () => {
  it("returns to the Inbox below a review, with the new params, instead of stacking another", () => {
    const deps = open(
      rootState([
        { key: "home", name: "index" },
        pluginScreen("inbox", { params: { "param.view": "list" } }),
        pluginScreen("review", { params: { "param.runId": "a" } }),
      ]),
      INBOX_CARDS,
    );

    expect(deps.push).not.toHaveBeenCalled();
    expect(deps.dispatch).toHaveBeenCalledWith({
      type: "POP_TO",
      target: "host-stack",
      source: "paseo-inbox-inbox",
      payload: {
        name: PLUGIN_ROUTE,
        params: {
          serverId: "host-1",
          pluginId: "paseo-inbox",
          contributionKind: "surface",
          contributionId: "inbox",
          "param.view": "cards",
        },
      },
    });
  });

  it("returns past another plugin's screen to the exact entry", () => {
    const deps = open(
      rootState([
        pluginScreen("inbox"),
        pluginScreen("review"),
        pluginScreen("board", { pluginId: "other-plugin" }),
      ]),
      INBOX_CARDS,
    );

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ source: "paseo-inbox-inbox" }),
    );
  });

  it("pushes new params for the screen on top, so back returns to the old ones", () => {
    const deps = open(rootState([pluginScreen("inbox"), pluginScreen("review")]), REVIEW_B);

    expect(deps.push).toHaveBeenCalledWith(REVIEW_B);
    expect(deps.dispatch).not.toHaveBeenCalled();
  });

  it("pushes a screen the stack doesn't hold yet", () => {
    const deps = open(rootState([{ key: "home", name: "index" }, pluginScreen("inbox")]), REVIEW_B);

    expect(deps.push).toHaveBeenCalledWith(REVIEW_B);
  });

  it("pushes when only another plugin's screen of that id is open", () => {
    const deps = open(
      rootState([pluginScreen("review", { pluginId: "other-plugin" }), pluginScreen("inbox")]),
      REVIEW_B,
    );

    expect(deps.push).toHaveBeenCalledWith(REVIEW_B);
  });

  it("pushes when the screen belongs to a host that isn't focused", () => {
    const deps = open(
      rootState([pluginScreen("inbox"), pluginScreen("review")], "host-2"),
      INBOX_CARDS,
    );

    expect(deps.push).toHaveBeenCalledWith(INBOX_CARDS);
  });

  it("ignores routes above the focused one", () => {
    const state = rootState([pluginScreen("review"), pluginScreen("inbox")]);
    state.routes[0].state.index = 0;
    const deps = open(state, INBOX_CARDS);

    expect(deps.push).toHaveBeenCalledWith(INBOX_CARDS);
  });

  it("pushes before navigation is ready", () => {
    expect(open(null, INBOX_CARDS).push).toHaveBeenCalledWith(INBOX_CARDS);
  });
});
