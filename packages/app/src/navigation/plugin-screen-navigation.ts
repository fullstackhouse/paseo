import { router, type Href } from "expo-router";
import type { NavigationAction } from "expo-router/react-navigation";
import { parsePluginSurfaceRoute } from "@/plugins/routes";
import { dispatchRootNavigation, getRootNavigationState } from "./workspace-route-navigation";

const HOST_ROUTE_NAME = "h/[serverId]";
const PLUGIN_SCREEN_ROUTE_NAME = "plugin/[pluginId]/[contributionKind]/[contributionId]";
const SCREEN_PARAM_PREFIX = "param.";

interface RouteLike {
  key?: string;
  name?: string;
  params?: Record<string, unknown>;
  state?: unknown;
}

interface StackLike {
  key?: string;
  index?: number;
  routes?: RouteLike[];
}

interface PluginScreenRouteDeps {
  getRootState(): unknown;
  dispatch(action: NavigationAction): void;
  push(route: string): void;
}

const defaultDeps: PluginScreenRouteDeps = {
  getRootState: getRootNavigationState,
  dispatch: dispatchRootNavigation,
  push: (route) => router.push(route as Href),
};

function focusedHostStack(rootState: unknown, serverId: string): StackLike | null {
  let state = rootState as StackLike | undefined;
  while (state && Array.isArray(state.routes)) {
    const focused = state.routes[state.index ?? state.routes.length - 1];
    if (!focused) return null;
    if (focused.name === HOST_ROUTE_NAME) {
      return focused.params?.serverId === serverId
        ? ((focused.state as StackLike | undefined) ?? null)
        : null;
    }
    state = focused.state as StackLike | undefined;
  }
  return null;
}

type PluginSurfaceTarget = NonNullable<ReturnType<typeof parsePluginSurfaceRoute>>;

function isTargetScreen(route: RouteLike, target: PluginSurfaceTarget): boolean {
  const params = route.params;
  return (
    route.name === PLUGIN_SCREEN_ROUTE_NAME &&
    params?.pluginId === target.pluginId &&
    params?.contributionKind === target.identity.kind &&
    params?.contributionId === target.identity.id
  );
}

/** The route's own segment params with the screen params replaced by the query's. */
function paramsWithQuery(route: RouteLike, query: string): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(route.params ?? {})) {
    if (!key.startsWith(SCREEN_PARAM_PREFIX)) params[key] = value;
  }
  for (const [key, value] of new URLSearchParams(query)) params[key] = value;
  return params;
}

/**
 * The action that returns to this plugin screen when it sits below the top of the focused host's
 * stack, with the route's params in place of the ones it had. Null when the screen isn't there or
 * is the top itself: a new param on the screen on top is a new place, and back returns to the old one.
 */
export function returnToPluginScreenAction(
  rootState: unknown,
  route: string,
): NavigationAction | null {
  const [pathname, query = ""] = route.split("?");
  const target = parsePluginSurfaceRoute(pathname);
  if (!target) return null;
  const stack = focusedHostStack(rootState, target.serverId);
  const routes = stack?.routes;
  if (!stack?.key || !routes) return null;
  const top = stack.index ?? routes.length - 1;
  const match = routes.slice(0, top).findLast((candidate) => isTargetScreen(candidate, target));
  if (!match?.key) return null;
  // POP_TO from `source` resolves to the source route itself, so this returns to that exact entry
  // even when other plugins' screens (the same route name) sit between it and the top.
  return {
    type: "POP_TO",
    target: stack.key,
    source: match.key,
    payload: { name: PLUGIN_SCREEN_ROUTE_NAME, params: paramsWithQuery(match, query) },
  };
}

/**
 * Opens a plugin screen route. A screen already below the top of the host's stack is returned to
 * instead of stacked again, so going back and forth between a plugin's screens (the Inbox and a
 * review, then the Inbox and the next review) leaves one entry per screen, and Back leaves the
 * plugin instead of replaying every review.
 */
export function openPluginScreenRoute(
  route: string,
  deps: PluginScreenRouteDeps = defaultDeps,
): void {
  const action = returnToPluginScreenAction(deps.getRootState(), route);
  if (action) deps.dispatch(action);
  else deps.push(route);
}
