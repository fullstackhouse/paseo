import { useSyncExternalStore } from "react";
import type {
  PluginStatusHistoryHandler,
  PluginStatusRequestHandler,
} from "@getpaseo/plugin/client";

/** One handler per host for something Overview asks a status plugin. */
export class HostHandlerStore<Handler> {
  private entries: readonly { serverId: string; handler: Handler }[] = [];
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The newest handler wins, so a plugin that reloads takes over from its old copy. */
  forHost(serverId: string): Handler | null {
    return this.entries.findLast((entry) => entry.serverId === serverId)?.handler ?? null;
  }

  add(serverId: string, handler: Handler): () => void {
    const entry = { serverId, handler };
    this.replace([...this.entries, entry]);
    return () => this.replace(this.entries.filter((candidate) => candidate !== entry));
  }

  private replace(entries: readonly { serverId: string; handler: Handler }[]): void {
    this.entries = entries;
    for (const listener of this.listeners) listener();
  }
}

/** Who asks a host's agents for a status when the human presses Ask for status or Refresh. */
export const statusRequestStore = new HostHandlerStore<PluginStatusRequestHandler>();
/** Who tells how a job got where it is. */
export const statusHistoryStore = new HostHandlerStore<PluginStatusHistoryHandler>();

function useHostHandler<Handler>(
  store: HostHandlerStore<Handler>,
  serverId: string,
): Handler | null {
  return useSyncExternalStore(
    store.subscribe,
    () => store.forHost(serverId),
    () => null,
  );
}

/** Null when no plugin on this host can ask agents for a status. */
export function useStatusRequestHandler(serverId: string): PluginStatusRequestHandler | null {
  return useHostHandler(statusRequestStore, serverId);
}

/** Null when no plugin on this host keeps a history. */
export function useStatusHistoryHandler(serverId: string): PluginStatusHistoryHandler | null {
  return useHostHandler(statusHistoryStore, serverId);
}
