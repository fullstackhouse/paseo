import type { PaseoApi } from "@getpaseo/client";
import type {
  PluginNotificationOpenTarget,
  PluginNotifications,
  PluginNotificationSendResult,
} from "@getpaseo/plugin/server";

/** The `paseo.notifications.send` input FSH plugins (Asks, Inbox, Prune) were written against. */
export interface FshPaseoNotificationInput {
  title: string;
  body: string;
  open?: { screen: string; params?: Record<string, string> } | { agentId: string };
  key?: string;
}

export interface FshPaseoNotificationResult {
  delivered: boolean;
  dropped?: string;
}

/**
 * COMPAT(pluginNotifications): FSH plugins call `paseo.notifications.send`, the API FSH shipped
 * before upstream added `server.notifications.send` (getpaseo/paseo#10888). Keep the old name as a
 * thin wrapper over upstream's pipeline until those plugins move to `server.notifications`.
 * Added in fsh v0.18.1, remove after 2027-03-01.
 */
export function withFshPaseoNotifications(
  paseo: PaseoApi,
  notifications: PluginNotifications,
): PaseoApi {
  return Object.assign(paseo, {
    notifications: {
      send: async (input: FshPaseoNotificationInput): Promise<FshPaseoNotificationResult> =>
        describeResult(
          await notifications.send({
            title: input.title,
            body: input.body,
            ...(input.key !== undefined ? { key: input.key } : {}),
            ...(input.open ? { open: toOpenTarget(input.open) } : {}),
          }),
        ),
    },
  });
}

function toOpenTarget(
  open: NonNullable<FshPaseoNotificationInput["open"]>,
): PluginNotificationOpenTarget {
  if ("agentId" in open) return { type: "agent", agentId: open.agentId };
  return {
    type: "screen",
    screenId: open.screen,
    ...(open.params ? { params: open.params } : {}),
  };
}

function describeResult(result: PluginNotificationSendResult): FshPaseoNotificationResult {
  if (result.status === "sent") return { delivered: true };
  return {
    delivered: false,
    dropped: result.status === "deduplicated" ? "duplicate" : result.status,
  };
}
