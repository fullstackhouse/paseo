import type { PluginClientContext } from "@getpaseo/plugin/client";
import { isHttpUrl } from "@/utils/http-url";
import {
  isOsNotificationSupported,
  sendOsNotification,
  type OsNotificationPayload,
} from "@/utils/os-notifications";
import { parsePluginOpenScreenInput } from "./surface-contribution";
import type { InstalledPlugin } from "./types";

/** `client.notify`, or undefined where this client cannot raise OS notifications. */
export function createPluginNotify(plugin: InstalledPlugin): PluginClientContext["notify"] {
  if (!isOsNotificationSupported()) return undefined;
  return async (input) => {
    if (plugin.lifetime.signal.aborted) return false;
    return await sendOsNotification(buildPluginNotificationPayload(plugin, input));
  };
}

/** Validates a plugin's `notify` input and encodes its click target for `notification-open`. */
export function buildPluginNotificationPayload(
  plugin: Pick<InstalledPlugin, "id" | "serverId" | "surfaces">,
  input: unknown,
): OsNotificationPayload {
  if (typeof input !== "object" || input === null) {
    throw new Error("notify takes { title, body?, open? }");
  }
  const title = Reflect.get(input, "title");
  if (typeof title !== "string" || !title.trim()) {
    throw new Error("Plugin notification needs a non-empty title");
  }
  const body: unknown = Reflect.get(input, "body");
  if (body !== undefined && typeof body !== "string") {
    throw new Error("Plugin notification body must be a string");
  }
  const open: unknown = Reflect.get(input, "open");
  return {
    title,
    ...(body ? { body } : {}),
    ...(open === undefined ? {} : { data: encodeOpenTarget(plugin, open) }),
  };
}

function encodeOpenTarget(
  plugin: Pick<InstalledPlugin, "id" | "serverId" | "surfaces">,
  open: unknown,
): Record<string, unknown> {
  if (typeof open === "object" && open !== null && "url" in open) {
    const { url } = open;
    if (typeof url !== "string" || !isHttpUrl(url)) {
      throw new Error("Plugin notification URL must be an absolute HTTP(S) URL");
    }
    return { openUrl: url };
  }
  const { screenId, params } = parsePluginOpenScreenInput(plugin, open);
  return {
    serverId: plugin.serverId,
    pluginId: plugin.id,
    pluginScreenId: screenId,
    pluginScreenParams: params,
  };
}
