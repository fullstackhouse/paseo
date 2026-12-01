import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { DaemonClient, DaemonConnectionError } from "@getpaseo/client/internal/daemon-client";
import { createPluginHosts, type PluginHostsSource } from "./index";

function registry() {
  const hosts = [
    { serverId: "a", label: "Alpha", password: "secret" },
    { serverId: "b", label: "Beta", password: "secret" },
  ];
  const snapshots = new Map<string, NonNullable<ReturnType<PluginHostsSource["getSnapshot"]>>>();
  const listeners = new Set<() => void>();
  const source: PluginHostsSource = {
    getHosts: () => hosts,
    getSnapshot: (id) => snapshots.get(id) ?? null,
    subscribeAll(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeHostList(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const lifetime = new AbortController();
  const runtime = createPluginHosts(source, lifetime.signal, {
    pluginId: "example",
    isRunningOnHost: () => true,
  });
  return {
    hosts,
    snapshots,
    listeners,
    lifetime,
    runtime,
    source,
    publish() {
      for (const listener of listeners) listener();
    },
  };
}
function ignoreUpdate() {}

function connection(id: string) {
  const client = new DaemonClient({
    url: `ws://${id}`,
    clientId: "test",
    reconnect: { enabled: false },
  });
  let openObservations = 0;
  const observers = new Set<(message: unknown) => void>();
  let openTimelines = 0;
  const timelineObservers = new Set<(message: unknown) => void>();
  Object.assign(client, {
    async getDaemonConfig() {
      return { requestId: `cfg-${id}`, config: { pluginsEnabled: true } };
    },
    observeTimeline(agentIds: string[]) {
      openTimelines += 1;
      const snapshot = {
        requestId: `tl-req-${id}`,
        subscriptionId: `tl-sub-${id}-${openTimelines}`,
        agentIds,
      };
      const local = new Set<(message: unknown) => void>();
      let released = false;
      return {
        subscriptionId: snapshot.subscriptionId,
        ready: Promise.resolve(snapshot),
        subscribe(observer: { snapshot: (s: unknown) => void; update: (m: unknown) => void }) {
          local.add(observer.update);
          timelineObservers.add(observer.update);
          observer.snapshot(snapshot);
          return () => {
            local.delete(observer.update);
            timelineObservers.delete(observer.update);
          };
        },
        async release() {
          if (released) return;
          released = true;
          openTimelines -= 1;
          for (const fn of local) timelineObservers.delete(fn);
          local.clear();
        },
      };
    },
    observeEvents() {
      openObservations += 1;
      const snapshot = { requestId: `req-${id}`, subscriptionId: `sub-${id}-${openObservations}` };
      const local = new Set<(message: unknown) => void>();
      let released = false;
      return {
        subscriptionId: snapshot.subscriptionId,
        ready: Promise.resolve(snapshot),
        subscribe(observer: { snapshot: (s: unknown) => void; update: (m: unknown) => void }) {
          local.add(observer.update);
          observers.add(observer.update);
          observer.snapshot(snapshot);
          return () => {
            local.delete(observer.update);
            observers.delete(observer.update);
          };
        },
        async release() {
          if (released) return;
          released = true;
          openObservations -= 1;
          for (const fn of local) observers.delete(fn);
          local.clear();
        },
      };
    },
  });
  return Object.assign(client, {
    activeObservations: () => openObservations,
    emitEvent: (message: unknown) => {
      for (const fn of observers) fn(message);
    },
    activeTimelines: () => openTimelines,
    emitTimeline: (message: unknown) => {
      for (const fn of timelineObservers) fn(message);
    },
  });
}

describe("plugin host access", () => {
  it("publishes credential-free configured hosts and only changes snapshots when summaries change", () => {
    const h = registry();
    expect(h.runtime.getSnapshot()).toEqual([
      { serverId: "a", label: "Alpha", status: "offline" },
      { serverId: "b", label: "Beta", status: "offline" },
    ]);
    const before = h.runtime.getSnapshot();
    h.publish();
    expect(h.runtime.getSnapshot()).toBe(before);
    let updates = 0;
    h.runtime.subscribe(() => updates++);
    h.snapshots.set("b", { connectionStatus: "connecting", client: null });
    h.publish();
    expect(updates).toBe(1);
    expect(h.runtime.getSnapshot()[1].status).toBe("connecting");
    h.hosts[1].label = "Renamed";
    h.publish();
    expect(h.runtime.getSnapshot()[1].label).toBe("Renamed");
    h.lifetime.abort();
    expect(h.listeners.size).toBe(0);
  });

  it("rejects unknown and disconnected targets without falling through to another host", () => {
    const h = registry();
    h.snapshots.set("a", { connectionStatus: "online", client: connection("a") });
    expect(() => h.runtime.getPaseoClient("missing")).toThrow("Unknown Paseo host: missing");
    expect(() => h.runtime.getPaseoClient("b")).toThrow("Paseo host is disconnected: b");
    h.lifetime.abort();
  });

  it("isolates installation lifetimes, survives C1 -> null -> C2 and C1 -> C2 swaps, and disposes on host removal", async () => {
    const h = registry();
    const firstClient = connection("b-1");
    h.snapshots.set("b", { connectionStatus: "online", client: firstClient });
    h.publish();
    const otherLifetime = new AbortController();
    const other = createPluginHosts(h.source, otherLifetime.signal, {
      pluginId: "example",
      isRunningOnHost: () => true,
    });
    const api = h.runtime.getPaseoClient("b");
    expect(api).toBe(h.runtime.getPaseoClient("b"));
    expect(api).not.toBe(other.getPaseoClient("b"));
    expect(api).not.toHaveProperty("connect");
    expect(api).not.toHaveProperty("close");

    // Subscriptions opened on the borrowed API survive client swaps.
    const received: unknown[] = [];
    const sub = api.observeEvents(["project.update"]);
    sub.subscribe({ snapshot: () => {}, update: (message) => received.push(message) });
    expect(firstClient.activeObservations()).toBe(1);
    api.agents.subscribe(ignoreUpdate);
    await expect(api.config.get()).resolves.toMatchObject({ requestId: "cfg-b-1" });

    // Transient disconnect (offline with null client) rejects calls without disposing api.
    h.snapshots.set("b", { connectionStatus: "offline", client: null });
    h.publish();
    expect(() => h.runtime.getPaseoClient("b")).toThrow("disconnected");
    expect(() => api.config.get()).toThrow("Paseo host is disconnected: b");
    await expect.poll(() => firstClient.activeObservations()).toBe(0);

    // Reconnect with a new DaemonClient C2 preserves the same API and routes calls & subscriptions to C2.
    const secondClient = connection("b-2");
    h.snapshots.set("b", { connectionStatus: "online", client: secondClient });
    h.publish();
    expect(h.runtime.getPaseoClient("b")).toBe(api);
    await expect(api.config.get()).resolves.toMatchObject({ requestId: "cfg-b-2" });
    expect(secondClient.activeObservations()).toBe(1);
    secondClient.emitEvent({
      type: "project.update",
      payload: { kind: "remove", projectId: "p1" },
    });
    expect(received).toHaveLength(1);

    // Make-before-break C2 -> C3 directly also preserves the same API without throwing "Paseo connection changed".
    const thirdClient = connection("b-3");
    h.snapshots.set("b", { connectionStatus: "online", client: thirdClient });
    h.publish();
    expect(h.runtime.getPaseoClient("b")).toBe(api);
    await expect(api.config.get()).resolves.toMatchObject({ requestId: "cfg-b-3" });
    await expect.poll(() => secondClient.activeObservations()).toBe(0);
    expect(thirdClient.activeObservations()).toBe(1);

    // Genuine host removal disposes the API and releases its active observations.
    h.hosts.splice(1, 1);
    h.snapshots.delete("b");
    h.publish();
    expect(() => api.agents.subscribe(ignoreUpdate)).toThrow("disposed");
    expect(() => api.config.get()).toThrow("Paseo client is released: b");
    await expect.poll(() => thirdClient.activeObservations()).toBe(0);
    expect(() => h.runtime.getPaseoClient("b")).toThrow("Unknown Paseo host: b");

    h.lifetime.abort();
    expect(() => h.runtime.getPaseoClient("a")).toThrow("Plugin has stopped");
    otherLifetime.abort();
  });
});

it("reacquires a fresh API after explicit disposal without affecting a later borrower", async () => {
  const h = registry();
  h.snapshots.set("b", { connectionStatus: "online", client: connection("b") });
  const first = h.runtime.getPaseoClient("b");
  await first.dispose();
  const second = h.runtime.getPaseoClient("b");
  expect(second).not.toBe(first);
  expect(() => second.agents.subscribe(ignoreUpdate)).not.toThrow();
  expect(() => first.config.get()).toThrow("Paseo client is released: b");
  await first.dispose();
  expect(h.runtime.getPaseoClient("b")).toBe(second);
  h.lifetime.abort();
  expect(() => second.agents.subscribe(ignoreUpdate)).toThrow("disposed");
});

it("emits subscription_restored on timeline subscriptions before delivering updates from a replacement client", async () => {
  const h = registry();
  const c1 = connection("b-1");
  const c2 = connection("b-2");
  h.snapshots.set("b", { connectionStatus: "online", client: c1 });
  h.publish();

  const api = h.runtime.getPaseoClient("b");
  const events: Array<{ type: string; subscriptionId?: string }> = [];
  const sub = api.agents.ref("agent-1").timeline.subscribe((event) => {
    events.push({
      type: event.event.type,
      ...("subscriptionId" in event ? { subscriptionId: event.subscriptionId } : {}),
    });
  });
  await sub.ready;
  expect(c1.activeTimelines()).toBe(1);
  // First snapshot on C1 establishes the subscription without firing subscription_restored.
  expect(events).toEqual([]);

  // Failover C1 -> null -> C2 emits subscription_restored before C2's live updates.
  h.snapshots.set("b", { connectionStatus: "offline", client: null });
  h.publish();
  await expect.poll(() => c1.activeTimelines()).toBe(0);
  expect(events).toEqual([]);

  h.snapshots.set("b", { connectionStatus: "online", client: c2 });
  h.publish();
  expect(c2.activeTimelines()).toBe(1);
  c2.emitTimeline({
    type: "agent.timeline.replacement",
    payload: { agentId: "agent-1", epoch: "epoch-2" },
  });
  expect(events).toEqual([
    { type: "subscription_restored", subscriptionId: "tl-sub-b-2-1" },
    { type: "replacement" },
  ]);

  await sub.release();
  expect(c2.activeTimelines()).toBe(0);
  h.lifetime.abort();
});

interface FakeRequest {
  type: string;
  requestId: string;
  pluginId?: string;
  method?: string;
  input?: unknown;
  subscriptionId?: string;
}

/** A daemon behind a real DaemonClient: answers plugin RPCs and subscriptions with this host's handler. */
async function fakeHost(
  serverId: string,
  answer: (request: FakeRequest) => { output: unknown } | { error: string } | "hang",
) {
  let receive: (data: unknown, binary: boolean) => void = () => {};
  let opened: () => void = () => {};
  let closed: (event?: unknown) => void = () => {};
  const requests: FakeRequest[] = [];
  const live = new Set<string>();
  const released: string[] = [];
  let nextSubscription = 0;
  const deliver = (message: unknown) =>
    receive(JSON.stringify({ type: "session", message }), false);
  const client = new DaemonClient({
    url: `ws://${serverId}`,
    clientId: `plugin-rpc-${serverId}`,
    reconnect: { enabled: false },
    transportFactory: () => ({
      send(data) {
        if (typeof data !== "string") throw new Error("Expected a JSON request");
        const frame = JSON.parse(data) as { type: string; message?: FakeRequest };
        if (frame.type === "hello")
          deliver({
            type: "status",
            payload: {
              status: "server_info",
              serverId,
              hostname: null,
              version: null,
              features: { ownedSubscriptions: true, pluginSubscriptions: true },
            },
          });
        const request = frame.message;
        if (!request) return;
        requests.push(request);
        if (request.type === "subscription.release.request") {
          live.delete(request.subscriptionId!);
          released.push(request.subscriptionId!);
          deliver({ type: "subscription.release.response", payload: request });
          return;
        }
        if (
          request.type !== "plugin.rpc.invoke.request" &&
          request.type !== "plugin.rpc.subscribe.request"
        )
          return;
        const result = answer(request);
        if (result === "hang") return;
        if ("error" in result) {
          deliver({
            type: "rpc_error",
            payload: {
              requestId: request.requestId,
              requestType: request.type,
              error: result.error,
              code: "handler_error",
            },
          });
          return;
        }
        if (request.type === "plugin.rpc.invoke.request") {
          deliver({
            type: "plugin.rpc.invoke.response",
            payload: { requestId: request.requestId, output: result.output },
          });
          return;
        }
        const subscriptionId = `${serverId}-sub-${++nextSubscription}`;
        live.add(subscriptionId);
        deliver({
          type: "plugin.rpc.subscribe.response",
          payload: { requestId: request.requestId, subscriptionId },
        });
      },
      close() {},
      onMessage(handler) {
        receive = handler;
        return () => {};
      },
      onOpen(handler) {
        opened = handler;
        return () => {};
      },
      onClose(handler) {
        closed = handler;
        return () => {};
      },
      onError() {
        return () => {};
      },
    }),
  });
  const connecting = client.connect();
  opened();
  await connecting;
  return {
    client,
    requests,
    live,
    released,
    sentOf: (type: string) => requests.filter((request) => request.type === type),
    push(subscriptionId: string, event: unknown) {
      deliver({ type: "plugin.rpc.event", payload: { subscriptionId, event } });
    },
    drop() {
      closed({ code: 1001, reason: "network lost" });
    },
  };
}

const itemRpc = defineRpc({
  name: "items.get",
  input: z.object({ workspaceId: z.string(), itemId: z.string() }),
  output: z.object({ host: z.string(), title: z.string() }),
});
const itemWatch = defineSubscription({
  name: "items.watch",
  input: z.object({ workspaceId: z.string() }),
  event: z.object({ host: z.string(), count: z.number() }),
});

/** Two online hosts, both running plugin "asks", each answering with its own name. */
async function twoHosts(
  options: {
    running?: Record<string, boolean | null>;
    answer?: Parameters<typeof fakeHost>[1];
  } = {},
) {
  const answerFor =
    (serverId: string): Parameters<typeof fakeHost>[1] =>
    (request) =>
      options.answer?.(request) ?? {
        output:
          request.type === "plugin.rpc.invoke.request"
            ? { host: serverId, title: `${serverId}:${JSON.stringify(request.input)}` }
            : null,
      };
  const a = await fakeHost("a", answerFor("a"));
  const b = await fakeHost("b", answerFor("b"));
  const hosts = [
    { serverId: "a", label: "Alpha" },
    { serverId: "b", label: "Beta" },
  ];
  const snapshots = new Map<string, NonNullable<ReturnType<PluginHostsSource["getSnapshot"]>>>([
    ["a", { connectionStatus: "online", client: a.client }],
    ["b", { connectionStatus: "online", client: b.client }],
  ]);
  const listeners = new Set<() => void>();
  const source: PluginHostsSource = {
    getHosts: () => hosts,
    getSnapshot: (id) => snapshots.get(id) ?? null,
    subscribeAll(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeHostList(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const lifetime = new AbortController();
  const runtime = createPluginHosts(source, lifetime.signal, {
    pluginId: "asks",
    isRunningOnHost: (serverId) => options.running?.[serverId] ?? true,
  });
  return {
    a,
    b,
    hosts,
    snapshots,
    lifetime,
    runtime,
    publish() {
      for (const listener of listeners) listener();
    },
    async close() {
      lifetime.abort();
      await Promise.all([a.client.close(), b.client.close()]);
    },
  };
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("Expected a failure");
    },
    (error: unknown) => error,
  );
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("Expected a throw");
}

describe("plugin RPC on a named host", () => {
  it("sends each call to the named host under the caller's own plugin ID", async () => {
    const h = await twoHosts();
    // The same workspace and item IDs exist on both hosts; the host name decides the answer.
    const input = { workspaceId: "wks_1", itemId: "ask_1" };
    const [fromA, fromB] = await Promise.all([
      h.runtime.getPluginRpc("a").rpc(itemRpc, input),
      h.runtime.getPluginRpc("b").rpc(itemRpc, input),
    ]);
    expect(fromA.host).toBe("a");
    expect(fromB.host).toBe("b");
    for (const host of [h.a, h.b]) {
      expect(host.sentOf("plugin.rpc.invoke.request")).toMatchObject([
        { pluginId: "asks", method: "items.get", input },
      ]);
    }
    expect(h.runtime.getPluginRpc("a").serverId).toBe("a");
    await h.close();
  });

  it("fails unknown, offline and removed hosts like getPaseoClient and never falls through", async () => {
    const h = await twoHosts();
    expect(thrown(() => h.runtime.getPluginRpc("missing"))).toMatchObject({
      code: "host_unknown",
      serverId: "missing",
      message: "Unknown Paseo host: missing",
    });
    expect(thrown(() => h.runtime.getPaseoClient("missing"))).toMatchObject({
      code: "host_unknown",
    });
    const retained = h.runtime.getPluginRpc("b");
    h.snapshots.set("b", { connectionStatus: "offline", client: h.b.client });
    h.publish();
    expect(thrown(() => h.runtime.getPluginRpc("b"))).toMatchObject({
      code: "host_disconnected",
      message: "Paseo host is disconnected: b",
    });
    expect(await failure(retained.rpc(itemRpc, { workspaceId: "w", itemId: "i" }))).toMatchObject({
      code: "host_disconnected",
      serverId: "b",
    });
    expect(
      thrown(() => retained.subscribe(itemWatch, { workspaceId: "w" }, ignoreUpdate)),
    ).toMatchObject({ code: "host_disconnected" });
    // The same connection coming back keeps the retained handle usable.
    h.snapshots.set("b", { connectionStatus: "online", client: h.b.client });
    h.publish();
    await expect(retained.rpc(itemRpc, { workspaceId: "w", itemId: "i" })).resolves.toMatchObject({
      host: "b",
    });
    h.hosts.splice(1, 1);
    h.snapshots.delete("b");
    h.publish();
    expect(await failure(retained.rpc(itemRpc, { workspaceId: "w", itemId: "i" }))).toMatchObject({
      code: "host_unknown",
      serverId: "b",
    });
    expect(h.a.sentOf("plugin.rpc.invoke.request")).toHaveLength(0);
    expect(h.b.sentOf("plugin.rpc.invoke.request")).toHaveLength(1);
    await h.close();
  });

  it("tells a host without the running plugin apart from an offline one, and sends nothing", async () => {
    const h = await twoHosts({ running: { a: true, b: false } });
    const failed = await failure(
      h.runtime.getPluginRpc("b").rpc(itemRpc, { workspaceId: "w", itemId: "i" }),
    );
    expect(failed).toMatchObject({ code: "plugin_unavailable", serverId: "b" });
    expect((failed as Error).message).toBe("Plugin asks is not running on Paseo host b");
    expect(
      thrown(() =>
        h.runtime.getPluginRpc("b").subscribe(itemWatch, { workspaceId: "w" }, ignoreUpdate),
      ),
    ).toMatchObject({ code: "plugin_unavailable" });
    expect(h.b.sentOf("plugin.rpc.invoke.request")).toHaveLength(0);
    expect(h.b.sentOf("plugin.rpc.subscribe.request")).toHaveLength(0);
    await h.close();
  });

  it("passes the daemon's error through when the host's catalog is not loaded yet", async () => {
    const h = await twoHosts({
      running: { b: null },
      answer: () => ({ error: "Request failed: Plugin is not available: asks" }),
    });
    const failed = await failure(
      h.runtime.getPluginRpc("b").rpc(itemRpc, { workspaceId: "w", itemId: "i" }),
    );
    // The daemon gives a missing plugin and a failing handler the same code.
    expect(failed).toMatchObject({ code: "handler_error", serverId: "b" });
    await h.close();
  });

  it("reports a call lost with its connection as outcome unknown and never resends it", async () => {
    const h = await twoHosts({ answer: () => "hang" });
    const pending = failure(
      h.runtime.getPluginRpc("b").rpc(itemRpc, { workspaceId: "w", itemId: "i" }),
    );
    await vi.waitFor(() => expect(h.b.sentOf("plugin.rpc.invoke.request")).toHaveLength(1));
    h.b.drop();
    const lost = await pending;
    expect(lost).toBeInstanceOf(DaemonConnectionError);
    expect(lost).toMatchObject({
      code: "DAEMON_CONNECTION_LOST",
      outcome: "unknown",
      serverId: "b",
    });
    expect(h.b.sentOf("plugin.rpc.invoke.request")).toHaveLength(1);
    await h.close();
  });

  it("rejects a response that does not match the caller's contract for that host only", async () => {
    const h = await twoHosts();
    const oldVersion = await fakeHost("old", () => ({ output: { title: 1 } }));
    h.hosts.push({ serverId: "old", label: "Old" });
    h.snapshots.set("old", { connectionStatus: "online", client: oldVersion.client });
    h.publish();
    const failed = await failure(
      h.runtime.getPluginRpc("old").rpc(itemRpc, { workspaceId: "w", itemId: "i" }),
    );
    expect(failed).toMatchObject({ code: "invalid_response", serverId: "old" });
    expect((failed as Error).message).toBe(
      "Plugin RPC items.get on Paseo host old returned a value that does not match its contract",
    );
    expect((failed as Error).cause).toBeInstanceOf(z.ZodError);
    await expect(
      h.runtime.getPluginRpc("a").rpc(itemRpc, { workspaceId: "w", itemId: "i" }),
    ).resolves.toMatchObject({ host: "a" });
    await oldVersion.client.close();
    await h.close();
  });

  it("closes a subscription whose events do not match the contract with an error naming the host", async () => {
    const h = await twoHosts();
    const closed = vi.fn();
    const handle = h.runtime
      .getPluginRpc("b")
      .subscribe(itemWatch, { workspaceId: "w" }, ignoreUpdate, {
        onClosed: closed,
      });
    await handle.ready;
    h.b.push([...h.b.live][0]!, { host: "b", count: "many" });
    expect(closed).toHaveBeenCalledWith({
      error: expect.objectContaining({ code: "invalid_response", serverId: "b" }),
    });
    await h.close();
  });

  it("delivers each host's events to its own subscriber and ends them all when the plugin unloads", async () => {
    const h = await twoHosts();
    const events: unknown[] = [];
    const record = (event: unknown) => events.push(event);
    const closed = vi.fn();
    const subscriptions = ["a", "b"].map((serverId) =>
      h.runtime.getPluginRpc(serverId).subscribe(itemWatch, { workspaceId: "wks_1" }, record, {
        onClosed: closed,
      }),
    );
    await Promise.all(subscriptions.map((subscription) => subscription.ready));
    h.a.push([...h.a.live][0]!, { host: "a", count: 1 });
    h.b.push([...h.b.live][0]!, { host: "b", count: 2 });
    expect(events).toEqual([
      { host: "a", count: 1 },
      { host: "b", count: 2 },
    ]);
    expect(h.a.sentOf("plugin.rpc.subscribe.request")).toMatchObject([
      { pluginId: "asks", method: "items.watch" },
    ]);
    h.lifetime.abort();
    await vi.waitFor(() => {
      expect(h.a.live.size).toBe(0);
      expect(h.b.live.size).toBe(0);
    });
    // Unloading is not a failure the stopped plugin's callbacks hear about.
    expect(closed).not.toHaveBeenCalled();
    expect(thrown(() => h.runtime.getPluginRpc("a"))).toMatchObject({ code: "plugin_stopped" });
    await h.close();
  });

  // Upstream's server channel follows a host across connection swaps, so a handle and its
  // subscriptions survive one; only removing the host ends them.
  it("keeps a host's handle across a connection swap and ends its subscriptions when the host is removed", async () => {
    const h = await twoHosts();
    const closedA = vi.fn();
    const closedB = vi.fn();
    const retained = h.runtime.getPluginRpc("b");
    const onA = h.runtime
      .getPluginRpc("a")
      .subscribe(itemWatch, { workspaceId: "w" }, ignoreUpdate, { onClosed: closedA });
    const onB = retained.subscribe(itemWatch, { workspaceId: "w" }, ignoreUpdate, {
      onClosed: closedB,
    });
    await Promise.all([onA.ready, onB.ready]);
    const replacement = await fakeHost("b", () => ({ output: { host: "b2", title: "new" } }));
    h.snapshots.set("b", { connectionStatus: "online", client: replacement.client });
    h.publish();
    await expect(retained.rpc(itemRpc, { workspaceId: "w", itemId: "i" })).resolves.toMatchObject({
      host: "b2",
    });
    expect(closedB).not.toHaveBeenCalled();

    h.hosts.splice(
      h.hosts.findIndex((host) => host.serverId === "b"),
      1,
    );
    h.publish();
    await vi.waitFor(() =>
      expect(closedB).toHaveBeenCalledWith({
        error: expect.objectContaining({ code: "host_unknown", serverId: "b" }),
      }),
    );
    expect(h.a.live.size).toBe(1);
    expect(closedA).not.toHaveBeenCalled();
    expect(await failure(retained.rpc(itemRpc, { workspaceId: "w", itemId: "i" }))).toMatchObject({
      code: "host_unknown",
    });
    await replacement.client.close();
    await h.close();
  });

  it("releases a subscription when the caller releases it or aborts its signal", async () => {
    const h = await twoHosts();
    const controller = new AbortController();
    const released = h.runtime
      .getPluginRpc("a")
      .subscribe(itemWatch, { workspaceId: "1" }, ignoreUpdate);
    const aborted = h.runtime
      .getPluginRpc("a")
      .subscribe(itemWatch, { workspaceId: "2" }, ignoreUpdate, {
        signal: controller.signal,
      });
    await Promise.all([released.ready, aborted.ready]);
    expect(h.a.live.size).toBe(2);
    await released.release();
    controller.abort();
    await vi.waitFor(() => expect(h.a.live.size).toBe(0));
    await h.close();
  });
});
