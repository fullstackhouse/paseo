import { createPaseoApi, type PaseoApi } from "@getpaseo/client";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type {
  PluginHostErrorCode,
  PluginHostSummary,
  PluginRpcClient,
} from "@getpaseo/plugin/client";
import { subscribePluginRpc } from "@getpaseo/plugin/client/host";
import { createPluginSubscribe } from "../subscriptions";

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

export interface PluginHostsSource {
  getHosts(): readonly { serverId: string; label: string }[];
  getSnapshot(serverId: string): {
    connectionStatus: PluginHostSummary["status"];
    client: DaemonClient | null;
  } | null;
  subscribeAll(listener: () => void): () => void;
  subscribeHostList(listener: () => void): () => void;
}

/** Each evaluated installation owns its borrowed APIs and registry subscriptions. */
export function createPluginHosts(
  source: PluginHostsSource,
  signal: AbortSignal,
  owner: PluginHostsOwner,
) {
  const clients = new Map<
    string,
    { client: DaemonClient; api: PaseoApi; lifetime: AbortController }
  >();
  const rpcClients = new Map<
    string,
    { client: DaemonClient; rpc: PluginRpcClient; lifetime: AbortController }
  >();
  const listeners = new Set<() => void>();
  let snapshot: readonly PluginHostSummary[] = [];
  function readHosts(): readonly PluginHostSummary[] {
    return source.getHosts().map(({ serverId, label }) => ({
      serverId,
      label,
      status: source.getSnapshot(serverId)?.connectionStatus ?? "offline",
    }));
  }
  function resolve(serverId: string): DaemonClient {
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
    return host.client;
  }
  function connectionChanged(serverId: string): PluginHostError {
    return new PluginHostError(
      "connection_changed",
      serverId,
      `Paseo connection changed; call getPluginRpc again: ${serverId}`,
    );
  }
  function isCurrent(serverId: string, client: DaemonClient): boolean {
    return (
      source.getHosts().some((host) => host.serverId === serverId) &&
      source.getSnapshot(serverId)?.client === client
    );
  }
  function refresh() {
    for (const [serverId, entry] of clients) {
      if (!isCurrent(serverId, entry.client)) {
        entry.lifetime.abort();
        clients.delete(serverId);
      }
    }
    for (const [serverId, entry] of rpcClients) {
      if (!isCurrent(serverId, entry.client)) {
        // The reason reaches open subscriptions' onClosed; an unloading plugin aborts without one.
        entry.lifetime.abort(connectionChanged(serverId));
        rpcClients.delete(serverId);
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
  function createRpcClient(serverId: string, client: DaemonClient, lifetime: AbortSignal) {
    const subscribe = createPluginSubscribe({
      client,
      pluginId: owner.pluginId,
      lifetime,
      closedBy: (reason) => (reason instanceof PluginHostError ? reason : null),
    });
    // Checked on every call: a retained handle never reaches another host or a replaced connection.
    function requireTarget(): void {
      if (resolve(serverId) !== client || lifetime.aborted) throw connectionChanged(serverId);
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
        const output = await client.invokePluginRpc(owner.pluginId, contract.name, input);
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
      const client = resolve(serverId);
      const existing = rpcClients.get(serverId);
      if (existing?.client === client) return existing.rpc;
      existing?.lifetime.abort(connectionChanged(serverId));
      const lifetime = new AbortController();
      const rpc = createRpcClient(serverId, client, lifetime.signal);
      rpcClients.set(serverId, { client, rpc, lifetime });
      return rpc;
    },
    getPaseoClient(serverId: string): PaseoApi {
      const client = resolve(serverId);
      const existing = clients.get(serverId);
      if (existing?.client === client) return existing.api;
      existing?.lifetime.abort();
      const lifetime = new AbortController();
      // Guard even retained SDK handles against unload, offline calls, and replaced connections.
      // Methods keep the real receiver because DaemonClient owns private state.
      const borrowed = new Proxy(client, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target);
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            if (lifetime.signal.aborted) throw new Error(`Paseo client is released: ${serverId}`);
            if (resolve(serverId) !== client) {
              throw new Error(`Paseo connection changed; call getPaseoClient again: ${serverId}`);
            }
            return Reflect.apply(value, target, args);
          };
        },
      });
      const api = createPaseoApi(borrowed, { signal: lifetime.signal });
      const dispose = api.dispose;
      api.dispose = () => {
        if (clients.get(serverId)?.api === api) clients.delete(serverId);
        lifetime.abort();
        return dispose();
      };
      clients.set(serverId, { client, api, lifetime });
      return api;
    },
  };
}
