# Notifications

Use `notification-open` for OS notification taps. It owns delivery, parsing,
process-local deduplication, startup readiness, and native acknowledgement.
Keep agent and workspace navigation in their existing navigation modules.
Import the pure API from `@/notification-open` and the app-shell component from
`@/notification-open/react`; senders must not load the React routing runtime.

Agent payloads name a host and agent. Ignore their workspace hint when opening:
the agent can move after a notification is sent. Use `navigateToAgent`, which
uses the current store record or the agent route to resolve the workspace from
the host. Terminal payloads name their workspace and use `navigateToWorkspace`.
Plugin payloads carry `kind: "plugin"`, `serverId`, `pluginId`, `notificationId`,
and optional `open` and `data`; `openPluginNotification` in
`packages/app/src/plugins/notification-open.ts` waits up to 8 seconds for the
target host's plugin catalog to settle on cold launch, runs registered
`client.onNotificationOpen` handlers with caught error isolation, and falls back
to declarative `open` (`agent`, `workspace`, `screen`) or the host root route.

See [agent targets and deferred opens](expo-router.md#agent-targets) for route
ownership and workspace recovery. Per-device notification preferences
(`@getpaseo/protocol/notification-preferences`) sync with mobile push tokens via
`register_push_token` (gated on `server_info.features.pushNotificationPreferences`)
so the daemon filters Expo pushes per token, while desktop and web clients filter
in-app OS notifications locally before calling `sendOsNotification`. Notification
generation and presence remain daemon concerns.

`hidePreviews` is one of those preferences. When it is on, the daemon strips
previews and paths from that token's push at `packages/server/src/server/push/`
and keeps only the routing IDs above. Older daemons ignore it, so the app warns
when a connected host lacks `server_info.features.pushNotificationHidePreviews`.

## Native delivery

Keep the router instance at module scope. Android's `singleTask` Activity can
finish on Back while its JS context remains alive. A React ref is lost when the
root remounts; process-local handled IDs must survive that remount.

Clear `lastNotificationResponse` after dispatch. Reading a launch response does
not acknowledge it. Without clearing it, a later Activity launch can reopen the
old agent.

With expo-notifications 57, Android also replays its pending response list to
new native listeners. Clearing the last response does not drain that list.
Deduplication covers listener registration within one JS context. A development
JS reload creates another context and can replay a cold-launch response; do not
add persisted handled IDs to compensate. Recheck this limitation when upgrading
expo-notifications.

iOS drains pending responses when its delegate first handles them. Push data
read by Expo arrives under `userInfo.body`; simulator payloads must match:

```json
{
  "aps": { "alert": { "title": "Agent finished", "body": "Open the agent" }, "sound": "default" },
  "body": {
    "serverId": "host",
    "workspaceId": "workspace",
    "agentId": "agent",
    "reason": "finished"
  }
}
```

An Android FCM launch intent needs `google.message_id` and a JSON `body` extra.
An arbitrary Activity launch with data extras does not exercise Expo's FCM path.

Foreground pushes remain in Notification Center without a banner or sound.
This preserves notifications sent with stale presence information.

Native clients have no DOM events, so presence comes from `@/hooks/native-user-activity`: touches on the root `GestureHandlerRootView` and edits in the native `EditingTextInput` refresh `lastActivityAt`. Touches inside a native `Modal` open a separate window and do not reach the root.

## Removing read notifications

Once the user deals with an agent the daemon pushed about (reads it, answers its
prompt, replies, or removes it) on any client, the daemon sends a silent push
(`buildAgentAttentionClearedPushData`: no title, body or sound). The app's
`expo-task-manager` task, defined at module scope from `index.ts`, removes that
agent's attention notifications. Plugin notifications naming the agent stay, until
their plugin calls `server.notifications.withdraw(notificationId)`, which sends the
same silent push naming the plugin notification instead of the agent. It keeps the
agent push's `kind`, because app builds that don't know a kind show an empty notification.
`isAgentAttentionSettled` decides "dealt with" for the daemon and the app alike.

- A turn's start clears unread state and a quiet turn puts it back, so an unread
  notification waits for the turn to end. An answered prompt removes its
  notification at once.
- When the app is in the background, Firebase draws an Android push itself, and
  Expo reports that notification without its data, as
  `expo-notifications://foreign_notifications?tag=…`. Attention pushes carry a
  per-agent Android `tag` (`agentAttentionNotificationTag`) so the app can still
  find them. It also makes a newer push replace the older one for that agent.
- App builds before the handler show a data-only push as an empty notification.
  Only tokens registered with `acceptsSilentPush` get silent pushes.
- Silent pushes use normal priority. Apple requires it for content-available
  pushes, and still treats them as a hint: throttled to a few per hour, never
  delivered to an app you swiped away. Android holds them until the phone
  leaves Doze. A reliable iOS path needs a Notification Service Extension with
  Apple's filtering entitlement.
- The daemon tracks pushed agents in memory, so a daemon restart forgets them. For
  plugin notifications it remembers the ones no phone got, so one sent before a restart
  can still be withdrawn.
- A running app also removes them when it sees an agent it saw needing you
  settle. An agent it first sees already settled, such as after a cold start,
  stays: that snapshot can't tell an old read from a newer push.
- F-Droid builds have no push: `expo-task-manager` is stubbed and unlinked
  there, like `expo-notifications`.

## Startup and verification

Wait for the root navigator, host registry, remembered selection, and startup
redirects before handing off a tap. A compact agent route must demand the host's
directory itself; its sidebar can be closed for the entire cold launch.

Verify warm and cold taps, stale and missing workspace hints, two distinct taps,
and Android Back followed by launcher reopen or a different notification tap. Check the focused tab and every
workspace's saved layout, since a foreign pinned tab survives navigation.
Use the daemon's payload shape on both iOS and Android; a browser event alone
does not test native replay or acknowledgement.

Existing foreign pins belong to the reconciliation fix in
[#6900](https://github.com/getpaseo/paseo/issues/6900). Desktop main-process window
selection is tracked separately in
[#6875](https://github.com/getpaseo/paseo/issues/6875).
