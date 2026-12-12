import { useSessionStore } from "@/stores/session-store";
import { createAttentionTracker } from "../attention-cleared";
import { dismissAgentNotifications } from "../background-task";

/**
 * Removes an agent's notifications once this app sees the user dealt with it, so a foreground app
 * and one resuming from background clean up without waiting for the daemon's silent push.
 */
export function watchAgentAttention(serverId: string): () => void {
  const tracker = createAttentionTracker();
  function check(agents: Parameters<typeof tracker.update>[0] | undefined): void {
    if (!agents) return;
    for (const agentId of tracker.update(agents)) {
      dismissAgentNotifications({ serverId, agentId }).catch((error: unknown) =>
        console.warn("[PushNotifications] Failed to remove agent notifications", error),
      );
    }
  }
  check(useSessionStore.getState().sessions[serverId]?.agents);
  return useSessionStore.subscribe((state, previous) => {
    const agents = state.sessions[serverId]?.agents;
    if (agents !== previous.sessions[serverId]?.agents) check(agents);
  });
}
