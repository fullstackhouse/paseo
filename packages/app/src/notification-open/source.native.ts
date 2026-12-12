import * as Notifications from "expo-notifications";
import type { NotificationOpenSource, NotificationTap } from "./source";
import { isAttentionClearedData } from "@/push-notifications/attention-cleared";

function toTap(response: Notifications.NotificationResponse): NotificationTap {
  return {
    id: response.notification.request.identifier,
    data: response.notification.request.content.data,
  };
}

export function createNotificationOpenSource(): NotificationOpenSource {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => ({
      shouldShowAlert: false,
      shouldShowBanner: false,
      // The daemon's silent removal push carries no text to show.
      shouldShowList: !isAttentionClearedData(notification.request.content.data),
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  return {
    subscribe(onTap) {
      const subscription = Notifications.addNotificationResponseReceivedListener((response) =>
        onTap(toTap(response)),
      );
      return () => subscription.remove();
    },
    async takeLaunchTap() {
      const response = await Notifications.getLastNotificationResponseAsync();
      return response ? toTap(response) : null;
    },
    acknowledge() {
      Notifications.clearLastNotificationResponse();
    },
  };
}
