// COMPAT(pluginNotificationsApi): FSH plugins call paseo.notifications.send; remove once they use server.notifications
import type { PaseoApi } from "@getpaseo/client";
import type {
  PluginNotificationSendInput,
  PluginNotificationSendResult,
  PluginNotifications,
} from "@getpaseo/plugin/server";

/** The input FSH's removed `PaseoApi.notifications.send` took. */
export interface LegacyPluginNotificationInput {
  title: string;
  body: string;
  open?: { screen: string; params?: Record<string, string> } | { agentId: string };
  key?: string;
}

export interface LegacyPluginNotificationResult {
  delivered: boolean;
  dropped?: string;
}

export interface LegacyPluginNotifications {
  send(input: LegacyPluginNotificationInput): Promise<LegacyPluginNotificationResult>;
}

export function toPluginNotificationInput(
  input: LegacyPluginNotificationInput,
): PluginNotificationSendInput {
  const { open, ...rest } = input;
  if (!open) return rest;
  if ("agentId" in open) return { ...rest, open: { type: "agent", agentId: open.agentId } };
  return {
    ...rest,
    open: {
      type: "screen",
      screenId: open.screen,
      ...(open.params ? { params: open.params } : {}),
    },
  };
}

function toLegacyResult(result: PluginNotificationSendResult): LegacyPluginNotificationResult {
  switch (result.status) {
    case "sent":
      return { delivered: true };
    case "suppressed":
      return { delivered: false, dropped: result.reason };
    case "deduplicated":
      return { delivered: false, dropped: "duplicate" };
    case "rate_limited":
      return { delivered: false, dropped: "rate_limited" };
  }
}

/** Gives the plugin's Paseo API FSH's `notifications.send`, sent through `server.notifications`. */
export function withLegacyPluginNotifications(
  api: PaseoApi,
  notifications: PluginNotifications,
): PaseoApi & { readonly notifications: LegacyPluginNotifications } {
  return {
    ...api,
    notifications: {
      send: async (input) =>
        toLegacyResult(await notifications.send(toPluginNotificationInput(input))),
    },
  };
}
