import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import {
  ATTENTION_CLEARED_TASK,
  isRemovedBy,
  parseAttentionClearedPush,
  type RemovalTarget,
} from "./attention-cleared";

/** Removes the notifications this device shows for one agent, or one plugin notification. */
export async function dismissNotifications(target: RemovalTarget): Promise<void> {
  const presented = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(
    presented
      .filter((notification) =>
        isRemovedBy(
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
      await dismissNotifications(target);
      return Notifications.BackgroundNotificationTaskResult.NewData;
    } catch (error) {
      console.warn("[PushNotifications] Failed to remove notifications", error);
      return Notifications.BackgroundNotificationTaskResult.Failed;
    }
  },
);

Notifications.registerTaskAsync(ATTENTION_CLEARED_TASK).catch((error: unknown) => {
  console.warn("[PushNotifications] Failed to register the notification removal task", error);
});
