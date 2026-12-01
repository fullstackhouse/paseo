import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { PluginSubscribe } from "@getpaseo/plugin/client/host";
import {
  createMutableServerChannel,
  observeOnServerChannel,
  type ServerChannel,
} from "./server-channel";

type PluginSubscribeSource =
  | {
      channel: Pick<ServerChannel, "getClient" | "subscribe">;
      client?: never;
      pluginId: string;
      lifetime: AbortSignal;
    }
  | {
      channel?: never;
      client: Pick<DaemonClient, "observePluginRpc">;
      pluginId: string;
      lifetime: AbortSignal;
    };

/**
 * Plugin subscriptions anchored to the installation's server channel.
 * Active subscriptions detach silently across `DaemonClient` swaps (`C1 -> null -> C2`, `C1 -> C2`)
 * and re-subscribe on the new client while the installation's lifetime stays active.
 */
export function createPluginSubscribe(
  input: PluginSubscribeSource & {
    /** The error open subscriptions close with when the lifetime ends; null ends them silently. */
    closedBy?: (reason: unknown) => Error | null;
  },
): PluginSubscribe {
  const { pluginId, lifetime, closedBy } = input;
  const channel: Pick<ServerChannel, "getClient" | "subscribe"> =
    input.channel ?? createMutableServerChannel(pluginId, input.client as unknown as DaemonClient);

  return (method, subscriptionInput, observer) => {
    const controller = new AbortController();
    const abort = () => {
      const error = closedBy?.(lifetime.reason);
      if (error) observer.closed(error);
      controller.abort();
    };
    lifetime.addEventListener("abort", abort, { once: true });
    controller.signal.addEventListener(
      "abort",
      () => lifetime.removeEventListener("abort", abort),
      { once: true },
    );
    if (lifetime.aborted) controller.abort();

    const subscription = observeOnServerChannel(
      channel,
      (client, attachmentSignal) =>
        client.observePluginRpc(pluginId, method, subscriptionInput, {
          signal: attachmentSignal,
        }),
      { signal: controller.signal },
    );

    if (!controller.signal.aborted) {
      subscription.subscribe({
        snapshot: () => undefined,
        update: (message) => {
          if (message.type === "plugin.rpc.event") observer.event(message.payload.event);
          else if (message.type === "plugin.rpc.closed") {
            controller.abort();
            const error = message.payload.error;
            observer.closed(error === undefined ? undefined : new Error(error));
          }
        },
        binary: (payload) => observer.event(payload),
        error: (error) => {
          controller.abort();
          observer.closed(error instanceof Error ? error : new Error(String(error)));
        },
      });
    }

    const release = () => {
      controller.abort();
      return subscription.release();
    };
    return Object.assign(() => void release().catch(() => undefined), {
      ready: subscription.ready.then(() => undefined),
      release,
    });
  };
}
