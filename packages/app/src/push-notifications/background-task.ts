import type { AgentNotificationTarget } from "./attention-cleared";

// Push notifications are native-only.
export async function dismissAgentNotifications(_target: AgentNotificationTarget): Promise<void> {}
