import { useEffect, useMemo, useRef } from "react";
import type { PluginStatusHistory, PluginStatusUpdate } from "@getpaseo/plugin/client";
import { useFetchInfiniteQuery } from "@/data/query";
import { useStatusHistoryHandler } from "@/plugins/workspace-summary/status-handlers";
import { cleanHistory } from "./clean-history";

export interface StatusHistoryState {
  /** Undefined while it loads or when it couldn't be loaded. */
  history: PluginStatusHistory | undefined;
  /** What was loaded so far, newest first. */
  updates: readonly PluginStatusUpdate[];
  /** How many updates there are in all. */
  updateCount: number;
  failed: boolean;
  retry: () => void;
  /** Loads the next page of older updates; null at the first one. */
  loadOlder: (() => void) | null;
  loadingOlder: boolean;
  /** The last page asked for didn't come. */
  olderFailed: boolean;
}

/** How a workspace's job got where it is. `updatedAt` is the card's, so a new update reloads it. */
export function useStatusHistory(input: {
  serverId: string;
  workspaceId: string;
  agentId: string | null;
  updatedAt: number;
}): StatusHistoryState {
  const { serverId, workspaceId, agentId, updatedAt } = input;
  const handler = useStatusHistoryHandler(serverId);
  const query = useFetchInfiniteQuery({
    queryKey: ["status-history", serverId, workspaceId, agentId] as const,
    enabled: handler !== null,
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => {
      if (!handler) throw new Error("No plugin keeps a status history on this host");
      return cleanHistory(
        await handler({
          workspaceId,
          ...(agentId ? { agentId } : {}),
          ...(pageParam === null ? {} : { before: pageParam }),
        }),
      );
    },
    getNextPageParam: (page) => page.before,
    staleTimeMs: 30_000,
    // The human has Try again.
    retry: false,
    // Another job's history may not stand in.
    keepPreviousWhen: () => false,
  });
  const {
    data,
    isError,
    isFetchNextPageError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = query;
  // Not in the key: a refetch reloads every page the human opened, a new key only the first.
  const loadedFor = useRef(updatedAt);
  useEffect(() => {
    if (loadedFor.current === updatedAt) return;
    loadedFor.current = updatedAt;
    void refetch();
  }, [refetch, updatedAt]);
  return useMemo(() => {
    const first = data?.pages[0];
    return {
      history: first,
      updates: data?.pages.flatMap((page) => page.updates) ?? [],
      updateCount: first ? first.updates.length + (first.before ?? 0) : 0,
      failed: isError && !first,
      retry: () => void refetch(),
      loadOlder: hasNextPage ? () => void fetchNextPage() : null,
      loadingOlder: isFetchingNextPage,
      olderFailed: isFetchNextPageError,
    };
  }, [
    data,
    fetchNextPage,
    hasNextPage,
    isError,
    isFetchNextPageError,
    isFetchingNextPage,
    refetch,
  ]);
}
