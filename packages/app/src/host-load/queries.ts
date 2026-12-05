import { skipToken } from "@tanstack/react-query";
import type { HostResourceHistory, HostResourceUsage } from "@getpaseo/protocol/messages";
import { useFetchQuery } from "@/data/query";
import { i18n } from "@/i18n/i18next";
import { useAppVisible } from "@/hooks/use-app-visible";
import { useHostFeature } from "@/runtime/host-features";
import { getHostRuntimeStore, useHostRuntimeIsConnected } from "@/runtime/host-runtime";

// The daemon caches a sample for a second and coalesces concurrent calls, so polling is cheap.
const POLL_INTERVAL_MS = 3000;

function hostLoadQueryKey(serverId: string) {
  return ["host-load", serverId] as const;
}

async function readHostLoad(serverId: string): Promise<HostResourceUsage> {
  const client = getHostRuntimeStore().getClient(serverId);
  if (!client) throw new Error(i18n.t("hostLoad.offline"));
  const { usage, error } = await client.getResourceUsage();
  if (error) throw new Error(error);
  if (!usage) throw new Error(i18n.t("hostLoad.errorTitle"));
  return usage;
}

export interface HostLoad {
  isConnected: boolean;
  supported: boolean;
  usage: HostResourceUsage | undefined;
  error: Error | null;
}

/**
 * A host's live load, polled every few seconds while the caller is mounted, `enabled`, and the
 * app is in the foreground. Callers of one host share a single query, polled at the fastest
 * caller's interval.
 */
export function useHostLoad(
  serverId: string | null,
  enabled = true,
  pollIntervalMs = POLL_INTERVAL_MS,
): HostLoad {
  const id = serverId ?? "";
  const isConnected = useHostRuntimeIsConnected(id);
  const supported = useHostFeature(serverId, "hostResourceUsage");
  const isAppVisible = useAppVisible();
  const active = serverId !== null && isConnected && supported && enabled;
  const query = useFetchQuery({
    queryKey: hostLoadQueryKey(id),
    queryFn: active ? () => readHostLoad(id) : skipToken,
    // One host's sample never stands in for another's.
    dataShape: "value",
    staleTimeMs: 1000,
    refetchInterval: active && isAppVisible ? pollIntervalMs : false,
  });
  return {
    isConnected,
    supported,
    // A sample kept while the caller is paused still shows; a host that went away shows nothing.
    usage: isConnected && supported ? query.data : undefined,
    error: isConnected && supported ? query.error : null,
  };
}

// The daemon records a reading every 10 s, so polling faster only resends the same points.
const HISTORY_POLL_INTERVAL_MS = 10_000;

async function readHostLoadHistory(serverId: string): Promise<HostResourceHistory> {
  const client = getHostRuntimeStore().getClient(serverId);
  if (!client) throw new Error(i18n.t("hostLoad.offline"));
  const { history, error } = await client.getResourceHistory();
  if (error) throw new Error(error);
  if (!history) throw new Error(i18n.t("hostLoad.errorTitle"));
  return history;
}

/**
 * A host's CPU and memory over the last hour, refreshed while the caller is mounted and the app
 * is in the foreground. Undefined on a host too old to keep history.
 */
export function useHostLoadHistory(serverId: string): HostResourceHistory | undefined {
  const isConnected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeature(serverId, "hostResourceHistory");
  const isAppVisible = useAppVisible();
  const active = isConnected && supported;
  const query = useFetchQuery({
    queryKey: ["host-load-history", serverId] as const,
    queryFn: active ? () => readHostLoadHistory(serverId) : skipToken,
    dataShape: "value",
    staleTimeMs: 5000,
    refetchInterval: active && isAppVisible ? HISTORY_POLL_INTERVAL_MS : false,
  });
  return active ? query.data : undefined;
}
