import { buildHostRootRoute } from "@/utils/host-routes";
import { isHttpUrl } from "@/utils/http-url";
import type { NotificationOpenSource, NotificationTap } from "./source";

export const WEB_NOTIFICATION_CLICK_EVENT = "paseo:web-notification-click";

export type NotificationOpenTarget =
  | { kind: "agent"; serverId: string; agentId: string }
  | { kind: "terminal"; serverId: string; workspaceId: string; terminalId: string }
  | {
      kind: "plugin-screen";
      serverId: string;
      pluginId: string;
      screenId: string;
      params: Record<string, string>;
    }
  | { kind: "url"; url: string }
  | { kind: "host"; serverId: string };

function readId(data: object, key: string): string {
  const value: unknown = Reflect.get(data, key);
  return typeof value === "string" ? value.trim() : "";
}

function readStringRecord(data: object, key: string): Record<string, string> {
  const value: unknown = Reflect.get(data, key);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const record: Record<string, string> = {};
  for (const [entryKey, entry] of Object.entries(value)) {
    if (typeof entry === "string") record[entryKey] = entry;
  }
  return record;
}

export function parseNotificationOpenTarget(data: unknown): NotificationOpenTarget | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const url = readId(data, "openUrl");
  if (url && isHttpUrl(url)) return { kind: "url", url };
  const serverId = readId(data, "serverId");
  if (!serverId) return null;
  const pluginId = readId(data, "pluginId");
  const screenId = readId(data, "pluginScreenId");
  if (pluginId && screenId) {
    const params = readStringRecord(data, "pluginScreenParams");
    return { kind: "plugin-screen", serverId, pluginId, screenId, params };
  }
  const workspaceId = readId(data, "workspaceId");
  const terminalId = readId(data, "terminalId");
  if (workspaceId && terminalId) return { kind: "terminal", serverId, workspaceId, terminalId };
  const agentId = readId(data, "agentId");
  if (agentId) return { kind: "agent", serverId, agentId };
  return { kind: "host", serverId };
}

interface NotificationOpenRouterDeps {
  source: NotificationOpenSource;
  openAgent: (target: { serverId: string; agentId: string }) => void;
  openRoute: (route: string) => void;
  openTerminal: (target: Extract<NotificationOpenTarget, { kind: "terminal" }>) => void;
  openPluginScreen: (target: Extract<NotificationOpenTarget, { kind: "plugin-screen" }>) => void;
  openUrl: (url: string) => void;
  whenReadyToNavigate: () => Promise<void>;
}

export function createNotificationOpenRouter(deps: NotificationOpenRouterDeps) {
  const handledIds = new Set<string>();
  let launchTaken = false;
  async function receive(tap: NotificationTap) {
    if (handledIds.has(tap.id)) return;
    handledIds.add(tap.id);
    await deps.whenReadyToNavigate();
    const target = parseNotificationOpenTarget(tap.data);
    if (target?.kind === "agent") {
      deps.openAgent({ serverId: target.serverId, agentId: target.agentId });
    } else if (target?.kind === "terminal") {
      deps.openTerminal(target);
    } else if (target?.kind === "plugin-screen") {
      deps.openPluginScreen(target);
    } else if (target?.kind === "url") {
      deps.openUrl(target.url);
    } else if (target?.kind === "host") {
      deps.openRoute(buildHostRootRoute(target.serverId));
    }
    deps.source.acknowledge(tap);
  }
  return {
    start() {
      const unsubscribe = deps.source.subscribe((tap) => {
        void receive(tap);
      });
      if (!launchTaken) {
        launchTaken = true;
        void deps.source.takeLaunchTap().then((tap) => {
          return tap ? receive(tap) : undefined;
        });
      }
      return unsubscribe;
    },
  };
}
