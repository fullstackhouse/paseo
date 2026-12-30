import type { RemovalTarget } from "./attention-cleared";

// Push notifications are native-only.
export async function dismissNotifications(_target: RemovalTarget): Promise<void> {}
