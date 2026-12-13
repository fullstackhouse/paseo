import { describe, expect, expectTypeOf, it } from "vitest";
import type { ComponentProps } from "react";
import type {
  StreamedText,
  StreamedTextProps,
  Modal,
  ModalProps,
  SettingsSection,
  SettingsSectionProps,
} from "./ui.js";
import { z } from "zod";
import {
  defineAttachmentSource,
  defineRpc,
  defineSubscription,
  type RpcInput,
  type RpcOutput,
} from "../index.js";
import { callPluginRpc, searchPluginAttachments } from "./host.js";
import type * as pluginClient from "./index.js";

const contract = defineRpc({
  name: "increment",
  input: z.unknown().pipe(z.object({ value: z.number() })),
  output: z.object({ value: z.number() }),
});

describe("plugin RPC contracts", () => {
  it("derives handler input and output types from a contract", () => {
    expectTypeOf<RpcInput<typeof contract>>().toEqualTypeOf<{ value: number }>();
    expectTypeOf<RpcOutput<typeof contract>>().toEqualTypeOf<{ value: number }>();
  });

  it("sends input unchanged for the plugin to parse", async () => {
    let parses = 0;
    const transformed = defineRpc({
      name: "transformed",
      input: z.string().transform((text) => {
        parses += 1;
        return Number(text);
      }),
      output: z.number(),
    });
    const invoke = async (_method: string, input: unknown) => {
      expect(input).toBe("2");
      expect(parses).toBe(0);
      return transformed.input.parseAsync(input);
    };
    await expect(callPluginRpc(transformed, invoke, "2")).resolves.toBe(2);
    expect(parses).toBe(1);
  });

  it("validates output before resolving", async () => {
    const invoke = async () => ({ value: "wrong" });

    await expect(callPluginRpc(contract, invoke, { value: 1 })).rejects.toBeInstanceOf(z.ZodError);
  });

  it("returns parsed output for a valid invocation", async () => {
    const invoke = async (method: string, input: unknown) => ({
      value: method === "increment" && typeof input === "object" ? 2 : 0,
    });

    await expect(callPluginRpc(contract, invoke, { value: 1 })).resolves.toEqual({ value: 2 });
  });
});

describe("plugin attachment sources", () => {
  const search = defineRpc({
    name: "issues.search",
    input: z.object({ query: z.string() }),
    output: z.object({
      items: z.array(
        z.object({
          id: z.string(),
          identifier: z.string(),
          title: z.string(),
          subtitle: z.string().optional(),
          url: z.string(),
          text: z.string(),
          resourceType: z.string(),
        }),
      ),
    }),
  });

  it("searches through the declared RPC and validates the standard result", async () => {
    const source = defineAttachmentSource({
      id: "issues",
      title: "Issue",
      icon: "CircleDot",
      pickerTitle: "Attach issue",
      searchPlaceholder: "Search",
      search,
    });

    const payload = await searchPluginAttachments(
      source,
      async (method, input) => ({
        items: [
          {
            id: "issue-1",
            identifier: `${method}:${String(Reflect.get(input as object, "query"))}`,
            title: "Plugin attachments",
            url: "https://example.com/issues/1",
            text: "Issue snapshot",
            resourceType: "issue",
          },
        ],
      }),
      "ENG-123",
    );

    expect(payload.items[0]?.identifier).toBe("issues.search:ENG-123");
  });

  it("rejects a malformed standard search result", async () => {
    const source = defineAttachmentSource({
      id: "issues",
      title: "Issue",
      icon: "CircleDot",
      pickerTitle: "Attach issue",
      searchPlaceholder: "Search",
      search,
    });

    await expect(
      searchPluginAttachments(source, async () => ({ items: [{ id: "issue-1" }] }), "issue"),
    ).rejects.toBeInstanceOf(z.ZodError);
  });
});

describe("plugin UI contracts", () => {
  it("exposes presentation capabilities from the UI entry", () => {
    expectTypeOf<ComponentProps<typeof StreamedText>>().toEqualTypeOf<StreamedTextProps>();
    expectTypeOf<ComponentProps<typeof Modal>>().toEqualTypeOf<ModalProps>();
    expectTypeOf<ComponentProps<typeof SettingsSection>>().toEqualTypeOf<SettingsSectionProps>();
    expectTypeOf<StreamedTextProps["phase"]>().toEqualTypeOf<"streaming" | "complete">();
  });
});

describe("forking an agent from a plugin", () => {
  type Fork = typeof pluginClient.forkAgentInNewWorkspace;

  it("is undefined on apps without it, so callers check before calling", () => {
    expectTypeOf<undefined>().toExtend<Fork>();
    expectTypeOf<NonNullable<Fork>>().parameters.toEqualTypeOf<
      [input: pluginClient.PluginAgentForkInput]
    >();
    expectTypeOf<NonNullable<Fork>>().returns.toEqualTypeOf<Promise<void>>();
  });

  it("names the agent by host, defaulting to the plugin's own, and reports where it started", () => {
    expectTypeOf<pluginClient.PluginAgentForkInput["serverId"]>().toEqualTypeOf<
      string | undefined
    >();
    type Started = Parameters<NonNullable<pluginClient.PluginAgentForkInput["onStarted"]>>[0];
    expectTypeOf<Started>().toEqualTypeOf<{
      serverId: string;
      workspaceId: string;
      agentId: string;
    }>();
  });
});

describe("host-targeted plugin RPC types", () => {
  type GetPluginRpc = typeof pluginClient.getPluginRpc;
  const watch = defineSubscription({
    name: "watch",
    input: z.object({ workspaceId: z.string() }),
    event: z.object({ count: z.number() }),
  });

  it("is undefined on apps without it, so callers check before calling", () => {
    expectTypeOf<undefined>().toExtend<GetPluginRpc>();
    expectTypeOf<NonNullable<GetPluginRpc>>().parameters.toEqualTypeOf<[serverId: string]>();
  });

  it("types calls from the caller's contract and takes no plugin ID", () => {
    type Client = pluginClient.PluginRpcClient;
    expectTypeOf<Client["serverId"]>().toEqualTypeOf<string>();
    expectTypeOf<ReturnType<Client["rpc"]>>().toEqualTypeOf<Promise<unknown>>();
    const client = {} as Client;
    const call = () => client.rpc(contract, { value: 1 });
    expectTypeOf(call).returns.toEqualTypeOf<Promise<{ value: number }>>();
    expectTypeOf(client.subscribe<typeof watch.input, typeof watch.event>)
      .parameter(2)
      .toEqualTypeOf<(event: { count: number }) => void>();
    expectTypeOf(client.subscribe).returns.toEqualTypeOf<pluginClient.PluginSubscriptionHandle>();
    // @ts-expect-error the plugin ID is fixed to the caller's own; there is no parameter for one
    void (() => client.rpc("other-plugin", contract, { value: 1 }));
  });

  it("lists the error codes callers branch on", () => {
    expectTypeOf<pluginClient.PluginHostErrorCode>().toEqualTypeOf<
      | "host_unknown"
      | "host_disconnected"
      | "connection_changed"
      | "plugin_stopped"
      | "plugin_unavailable"
      | "invalid_response"
    >();
  });
});
