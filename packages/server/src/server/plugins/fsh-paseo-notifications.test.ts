import { expect, test } from "vitest";
import type { PaseoApi } from "@getpaseo/client";
import type { PluginNotificationSendInput, PluginNotifications } from "@getpaseo/plugin/server";
import { withFshPaseoNotifications } from "./fsh-paseo-notifications.js";

function setup(status: "sent" | "deduplicated" | "rate_limited") {
  const sent: PluginNotificationSendInput[] = [];
  const notifications: PluginNotifications = {
    send: async (input) => {
      sent.push(input);
      return status === "sent" ? { status, notificationId: "n-1" } : { status };
    },
  };
  const paseo = withFshPaseoNotifications({} as PaseoApi, notifications) as PaseoApi & {
    notifications: {
      send(input: unknown): Promise<{ delivered: boolean; dropped?: string }>;
    };
  };
  return { paseo, sent };
}

test("paseo.notifications.send forwards a screen open to server.notifications.send", async () => {
  const { paseo, sent } = setup("sent");
  await expect(
    paseo.notifications.send({
      title: "Asks",
      body: "Waiting on you",
      key: "ask-1",
      open: { screen: "asks", params: { id: "1" } },
    }),
  ).resolves.toEqual({ delivered: true });
  expect(sent).toEqual([
    {
      title: "Asks",
      body: "Waiting on you",
      key: "ask-1",
      open: { type: "screen", screenId: "asks", params: { id: "1" } },
    },
  ]);
});

test("paseo.notifications.send maps an agent open and the dropped reasons", async () => {
  const duplicate = setup("deduplicated");
  await expect(
    duplicate.paseo.notifications.send({ title: "t", body: "b", open: { agentId: "a-1" } }),
  ).resolves.toEqual({ delivered: false, dropped: "duplicate" });
  expect(duplicate.sent[0]?.open).toEqual({ type: "agent", agentId: "a-1" });

  const limited = setup("rate_limited");
  await expect(limited.paseo.notifications.send({ title: "t", body: "b" })).resolves.toEqual({
    delivered: false,
    dropped: "rate_limited",
  });
});
