import type { PaseoApi } from "@getpaseo/client";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type {
  PluginHostErrorCode,
  PluginHostSummary,
  PluginRpcClient,
} from "@getpaseo/plugin/client";
import { subscribePluginRpc } from "@getpaseo/plugin/client/host";
import {
  createHostServerChannel,
  createServerPaseoApi,
  createServerPluginInvoke,
} from "../server-channel";
import { createPluginSubscribe } from "../subscriptions";

export interface PluginHostsSource {
  getHosts(): readonly { serverId: string; label: string }[];
  getSnapshot(serverId: string): {
    connectionStatus: PluginHostSummary["status"];
    client: DaemonClient | null;
  } | null;
  subscribeAll(listener: () => void): () => void;
  subscribeHostList(listener: () => void): () => void;
}

/** Plugins read `code` and `serverId`; they cannot import this class, which older apps lack. */
export class PluginHostError extends Error {
  constructor(
    readonly code: PluginHostErrorCode,
    readonly serverId: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "PluginHostError";
  }
}

/** The installation that owns these host APIs. */
export interface PluginHostsOwner {
  pluginId: string;
  /** Whether the host's loaded catalog has this plugin running; null while the catalog is not loaded. */
  isRunningOnHost(serverId: string): boolean | null;
}

const NO_OWNER: PluginHostsOwner = { pluginId: "", isRunningOnHost: () => null };

/** Each evaluated installation owns its borrowed server-anchored APIs and registry subscriptions. */
export function createPluginHosts(
  source: PluginHostsSource,
  signal: AbortSignal,
  owner: PluginHostsOwner = NO_OWNER,
) {
  const clients = new Map<string, { api: PaseoApi; lifetime: AbortController }>();
  // FSH: this plugin's RPCs on a named host. The channel follows the host across connection swaps,
  // so a handle stays valid until the host is removed or the plugin stops.
  const rpcClients = new Map<string, { rpc: PluginRpcClient; lifetime: AbortController }>();
  const listeners = new Set<() => void>();
  let snapshot: readonly PluginHostSummary[] = [];

  function readHosts(): readonly PluginHostSummary[] {
    return source.getHosts().map(({ serverId, label }) => ({
      serverId,
      label,
      status: source.getSnapshot(serverId)?.connectionStatus ?? "offline",
    }));
  }

  function assertOnlineHost(serverId: string): void {
    if (signal.aborted) throw new PluginHostError("plugin_stopped", serverId, "Plugin has stopped");
    if (!source.getHosts().some((host) => host.serverId === serverId)) {
      throw new PluginHostError("host_unknown", serverId, `Unknown Paseo host: ${serverId}`);
    }
    const host = source.getSnapshot(serverId);
    if (host?.connectionStatus !== "online" || !host.client) {
      throw new PluginHostError(
        "host_disconnected",
        serverId,
        `Paseo host is disconnected: ${serverId}`,
      );
    }
  }

  function refresh() {
    const currentIds = new Set(source.getHosts().map((host) => host.serverId));
    for (const [serverId, entry] of clients) {
      if (!currentIds.has(serverId)) {
        clients.delete(serverId);
        entry.lifetime.abort();
      }
    }
    for (const [serverId, entry] of rpcClients) {
      if (!currentIds.has(serverId)) {
        rpcClients.delete(serverId);
        // The reason reaches open subscriptions' onClosed; an unloading plugin aborts without one.
        entry.lifetime.abort(
          new PluginHostError("host_unknown", serverId, `Unknown Paseo host: ${serverId}`),
        );
      }
    }
    const next = readHosts();
    if (JSON.stringify(snapshot) === JSON.stringify(next)) return;
    snapshot = next;
    for (const listener of listeners) listener();
  }

  snapshot = readHosts();
  const unsubscribeRuntime = source.subscribeAll(refresh);
  const unsubscribeHosts = source.subscribeHostList(refresh);

  function stop() {
    unsubscribeRuntime();
    unsubscribeHosts();
    listeners.clear();
    for (const entry of clients.values()) entry.lifetime.abort();
    clients.clear();
    for (const entry of rpcClients.values()) entry.lifetime.abort();
    rpcClients.clear();
  }

  function createRpcClient(serverId: string, lifetime: AbortSignal): PluginRpcClient {
    const channel = createHostServerChannel(source, serverId);
    const invoke = createServerPluginInvoke({ channel, pluginId: owner.pluginId, lifetime });
    const subscribe = createPluginSubscribe({
      channel,
      pluginId: owner.pluginId,
      lifetime,
      closedBy: (reason) => (reason instanceof PluginHostError ? reason : null),
    });
    // Checked on every call: a retained handle never reaches a removed host or a stopped plugin.
    function requireTarget(): void {
      if (lifetime.aborted) {
        const reason: unknown = lifetime.reason;
        throw reason instanceof PluginHostError
          ? reason
          : new PluginHostError("plugin_stopped", serverId, "Plugin has stopped");
      }
      assertOnlineHost(serverId);
      if (owner.isRunningOnHost(serverId) === false) {
        throw new PluginHostError(
          "plugin_unavailable",
          serverId,
          `Plugin ${owner.pluginId} is not running on Paseo host ${serverId}`,
        );
      }
    }
    function invalidResponse(kind: string, name: string, cause: unknown): PluginHostError {
      return new PluginHostError(
        "invalid_response",
        serverId,
        `Plugin ${kind} ${name} on Paseo host ${serverId} returned a value that does not match its contract`,
        { cause },
      );
    }
    const rpcClient: PluginRpcClient = {
      serverId,
      async rpc(contract, input) {
        requireTarget();
        const output = await invoke(contract.name, input);
        const parsed = await contract.output.safeParseAsync(output);
        if (!parsed.success) throw invalidResponse("RPC", contract.name, parsed.error);
        return parsed.data;
      },
      subscribe(contract, input, onEvent, options) {
        requireTarget();
        return subscribePluginRpc(contract, subscribe, input, onEvent, options, (cause) =>
          invalidResponse("subscription", contract.name, cause),
        );
      },
    };
    return Object.freeze(rpcClient);
  }

  if (signal.aborted) stop();
  else signal.addEventListener("abort", stop, { once: true });

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      if (signal.aborted) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** This plugin's RPCs on the named host; nothing is retried or sent to another host. */
    getPluginRpc(serverId: string): PluginRpcClient {
      assertOnlineHost(serverId);
      const existing = rpcClients.get(serverId);
      if (existing) return existing.rpc;
      const lifetime = new AbortController();
      const rpc = createRpcClient(serverId, lifetime.signal);
      rpcClients.set(serverId, { rpc, lifetime });
      return rpc;
    },
    getPaseoClient(serverId: string): PaseoApi {
      assertOnlineHost(serverId);
      const existing = clients.get(serverId);
      if (existing) return existing.api;
      const lifetime = new AbortController();
      const channel = createHostServerChannel(source, serverId);
      const api = createServerPaseoApi({
        channel,
        signal: lifetime.signal,
        requireOnline: true,
        onDispose: () => {
          if (clients.get(serverId)?.api === api) clients.delete(serverId);
        },
      });
      clients.set(serverId, { api, lifetime });
      return api;
    },
  };
}
