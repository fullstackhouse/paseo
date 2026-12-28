import { useSyncExternalStore } from "react";
import type { PluginStatusRequestHandler } from "@getpaseo/plugin/client";

interface Entry {
  serverId: string;
  handler: PluginStatusRequestHandler;
}

/** Who asks a host's agents for a status when the human presses Ask for status or Refresh. */
export class StatusRequestStore {
  private entries: readonly Entry[] = [];
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The newest handler wins, so a plugin that reloads takes over from its old copy. */
  forHost(serverId: string): PluginStatusRequestHandler | null {
    return this.entries.findLast((entry) => entry.serverId === serverId)?.handler ?? null;
  }

  add(serverId: string, handler: PluginStatusRequestHandler): () => void {
    const entry: Entry = { serverId, handler };
    this.replace([...this.entries, entry]);
    return () => this.replace(this.entries.filter((candidate) => candidate !== entry));
  }

  private replace(entries: readonly Entry[]): void {
    this.entries = entries;
    for (const listener of this.listeners) listener();
  }
}

export const statusRequestStore = new StatusRequestStore();

/** Null when no plugin on this host can ask agents for a status. */
export function useStatusRequestHandler(serverId: string): PluginStatusRequestHandler | null {
  return useSyncExternalStore(
    statusRequestStore.subscribe,
    () => statusRequestStore.forHost(serverId),
    () => null,
  );
}
