import { useSessionStore } from "@/stores/session-store";
import { agentsNoLongerNeedingUser } from "../attention-cleared";
import { dismissAgentNotifications } from "../background-task";

/**
 * Removes an agent's notifications once this app sees it read or answered, so a foreground app
 * and one resuming from background clean up without waiting for the daemon's silent push.
 */
export function watchAgentAttention(serverId: string): () => void {
  return useSessionStore.subscribe((state, previous) => {
    const next = state.sessions[serverId]?.agents;
    const before = previous.sessions[serverId]?.agents;
    if (!next || !before || next === before) return;
    for (const agentId of agentsNoLongerNeedingUser(before, next)) {
      dismissAgentNotifications({ serverId, agentId }).catch((error: unknown) =>
        console.warn("[PushNotifications] Failed to remove agent notifications", error),
      );
    }
  });
}
