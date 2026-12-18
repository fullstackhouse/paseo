import { describe, expect, it, vi } from "vitest";
import { openPluginScreenRoute } from "./plugin-screen-navigation";

const PLUGIN_ROUTE = "plugin/[pluginId]/[contributionKind]/[contributionId]";

function pluginScreen(contributionId: string, pluginId = "paseo-inbox") {
  return {
    name: PLUGIN_ROUTE,
    params: { serverId: "host-1", pluginId, contributionKind: "surface", contributionId },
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
  const deps = { getRootState: () => state, push: vi.fn(), dismissTo: vi.fn() };
  openPluginScreenRoute(route, deps);
  return deps;
}

const INBOX_CARDS = "/h/host-1/plugin/paseo-inbox/surface/inbox?param.view=cards";
const REVIEW_B = "/h/host-1/plugin/paseo-inbox/surface/review?param.runId=b";

describe("openPluginScreenRoute", () => {
  it("returns to the Inbox below a review instead of stacking another Inbox", () => {
    const deps = open(
      rootState([{ name: "index" }, pluginScreen("inbox"), pluginScreen("review")]),
      INBOX_CARDS,
    );

    expect(deps.dismissTo).toHaveBeenCalledWith(INBOX_CARDS);
    expect(deps.push).not.toHaveBeenCalled();
  });

  it("swaps the review on top for the next one", () => {
    const deps = open(rootState([pluginScreen("inbox"), pluginScreen("review")]), REVIEW_B);

    expect(deps.dismissTo).toHaveBeenCalledWith(REVIEW_B);
  });

  it("pushes a screen the stack doesn't hold yet", () => {
    const deps = open(rootState([{ name: "index" }, pluginScreen("inbox")]), REVIEW_B);

    expect(deps.push).toHaveBeenCalledWith(REVIEW_B);
    expect(deps.dismissTo).not.toHaveBeenCalled();
  });

  it("pushes when only another plugin's screen of that id is open", () => {
    const deps = open(rootState([pluginScreen("review", "other-plugin")]), REVIEW_B);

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
