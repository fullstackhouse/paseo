import { watchAgentAttention } from "./internal/attention-watch";
import { revokeSubscription, startSubscription } from "./internal/subscriptions";
import type { RevokePushNotificationsInput, StartPushNotificationsInput } from "./internal/types";

export function startPushNotifications(input: StartPushNotificationsInput): () => void {
  const stopSubscription = startSubscription(input);
  const stopWatch = watchAgentAttention(input.serverId);
  return () => {
    stopSubscription();
    stopWatch();
  };
}

export function revokePushNotifications(input: RevokePushNotificationsInput): Promise<void> {
  return revokeSubscription(input).catch((error) => {
    console.warn("[PushNotifications] Failed to remove local push subscription", error);
  });
}
