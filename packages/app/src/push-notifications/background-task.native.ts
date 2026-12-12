import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import {
  ATTENTION_CLEARED_TASK,
  type AgentNotificationTarget,
  isAgentAttentionNotification,
  parseAttentionClearedPush,
} from "./attention-cleared";

/** Removes the attention notifications this device shows for one agent. */
export async function dismissAgentNotifications(target: AgentNotificationTarget): Promise<void> {
  const presented = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(
    presented
      .filter((notification) =>
        isAgentAttentionNotification(
          { identifier: notification.request.identifier, data: notification.request.content.data },
          target,
        ),
      )
      .map((notification) =>
        Notifications.dismissNotificationAsync(notification.request.identifier),
      ),
  );
}

// Defined at module scope from the app entry: expo-task-manager loads the bundle headless to run
// it when the app is backgrounded or killed.
TaskManager.defineTask<Notifications.NotificationTaskPayload>(
  ATTENTION_CLEARED_TASK,
  async ({ data }) => {
    const target = parseAttentionClearedPush(data);
    if (!target) return Notifications.BackgroundNotificationTaskResult.NoData;
    try {
      await dismissAgentNotifications(target);
      return Notifications.BackgroundNotificationTaskResult.NewData;
    } catch (error) {
      console.warn("[PushNotifications] Failed to remove agent notifications", error);
      return Notifications.BackgroundNotificationTaskResult.Failed;
    }
  },
);

Notifications.registerTaskAsync(ATTENTION_CLEARED_TASK).catch((error: unknown) => {
  console.warn("[PushNotifications] Failed to register the notification removal task", error);
});
