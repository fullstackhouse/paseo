import { useMemo } from "react";
import { skipToken } from "@tanstack/react-query";
import type { HostResourceUsage } from "@getpaseo/protocol/messages";
import { useFetchQuery } from "@/data/query";
import { i18n } from "@/i18n/i18next";
import { useAppVisible } from "@/hooks/use-app-visible";
import { useHostFeature, useHostFeatureMap } from "@/runtime/host-features";
import {
  getHostRuntimeStore,
  useHostRuntimeConnectionStatuses,
  useHostRuntimeIsConnected,
  useHosts,
} from "@/runtime/host-runtime";
import {
  useActiveWorkspaceSelection,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { resolveHostLoadHostId, type HostLoadHost } from "./model";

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
 * app is in the foreground. Callers of one host share a single query.
 */
export function useHostLoad(serverId: string | null, enabled = true): HostLoad {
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
    refetchInterval: active && isAppVisible ? POLL_INTERVAL_MS : false,
  });
  return {
    isConnected,
    supported,
    // A sample kept while the caller is paused still shows; a host that went away shows nothing.
    usage: isConnected && supported ? query.data : undefined,
    error: isConnected && supported ? query.error : null,
  };
}

/** Every host with whether it is connected and reports load, in host order. */
export function useHostLoadHosts(): HostLoadHost[] {
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  const statuses = useHostRuntimeConnectionStatuses(serverIds);
  const supported = useHostFeatureMap(serverIds, "hostResourceUsage");
  return useMemo(
    () =>
      serverIds.map((serverId) => ({
        serverId,
        isConnected: statuses.get(serverId) === "online",
        supportsHostLoad: supported.get(serverId) === true,
      })),
    [serverIds, statuses, supported],
  );
}

/** The host the sidebar item reads, or null when none reports load. */
export function useHostLoadHostId(): string | null {
  const active = useActiveWorkspaceSelection();
  const last = useLastWorkspaceSelection();
  const hosts = useHostLoadHosts();
  return resolveHostLoadHostId({
    activeServerId: active?.serverId ?? last?.serverId ?? null,
    hosts,
  });
}
