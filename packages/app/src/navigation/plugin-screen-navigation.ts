import { router, type Href } from "expo-router";
import { parsePluginSurfaceRoute } from "@/plugins/routes";
import { getRootNavigationState } from "./workspace-route-navigation";

const HOST_ROUTE_NAME = "h/[serverId]";
const PLUGIN_SCREEN_ROUTE_NAME = "plugin/[pluginId]/[contributionKind]/[contributionId]";

interface NavigationStateLike {
  index?: number;
  routes?: { name?: string; params?: Record<string, unknown>; state?: unknown }[];
}

interface PluginScreenRouteDeps {
  getRootState(): unknown;
  push(route: string): void;
  dismissTo(route: string): void;
}

const defaultDeps: PluginScreenRouteDeps = {
  getRootState: getRootNavigationState,
  push: (route) => router.push(route as Href),
  dismissTo: (route) => router.dismissTo(route as Href),
};

function focusedHostStack(rootState: unknown, serverId: string): NavigationStateLike | null {
  let state = rootState as NavigationStateLike | undefined;
  while (state && Array.isArray(state.routes)) {
    const focused = state.routes[state.index ?? state.routes.length - 1];
    if (!focused) return null;
    if (focused.name === HOST_ROUTE_NAME) {
      return focused.params?.serverId === serverId
        ? ((focused.state as NavigationStateLike | undefined) ?? null)
        : null;
    }
    state = focused.state as NavigationStateLike | undefined;
  }
  return null;
}

/** Whether the focused host's stack already holds this plugin screen, at or below the top. */
export function isPluginScreenInFocusedHostStack(rootState: unknown, route: string): boolean {
  const target = parsePluginSurfaceRoute(route.split("?")[0]);
  if (!target) return false;
  const stack = focusedHostStack(rootState, target.serverId);
  const routes = stack?.routes;
  if (!routes) return false;
  const top = stack.index ?? routes.length - 1;
  return routes
    .slice(0, top + 1)
    .some(
      (candidate) =>
        candidate.name === PLUGIN_SCREEN_ROUTE_NAME &&
        candidate.params?.pluginId === target.pluginId &&
        candidate.params?.contributionKind === target.identity.kind &&
        candidate.params?.contributionId === target.identity.id,
    );
}

/**
 * Opens a plugin screen route. A screen already in the host's stack is returned to with the new
 * params, dropping what was opened above it, so moving between a plugin's screens (the Inbox and
 * a review, one review and the next) leaves one history entry per screen instead of one per hop.
 * Back then leaves the plugin instead of replaying every review you looked at.
 * The host stack marks the route `dangerouslySingular`, which is what lets POP_TO find it by screen.
 */
export function openPluginScreenRoute(
  route: string,
  deps: PluginScreenRouteDeps = defaultDeps,
): void {
  if (isPluginScreenInFocusedHostStack(deps.getRootState(), route)) {
    deps.dismissTo(route);
  } else {
    deps.push(route);
  }
}
