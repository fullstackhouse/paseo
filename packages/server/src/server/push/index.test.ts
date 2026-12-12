import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type pino from "pino";
import { afterEach, describe, expect, test } from "vitest";

import { createPushNotifications } from "./index.js";
import { toExpoPushMessage } from "./push-service.js";

function createLogger(): pino.Logger {
  const logger = {
    child: () => logger,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  return logger as unknown as pino.Logger;
}

describe("push notifications", () => {
  const homes: string[] = [];

  afterEach(() => {
    for (const home of homes.splice(0)) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("an offline device stops receiving notifications after 48 hours", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "paseo-push-notifications-"));
    homes.push(home);
    const filePath = path.join(home, "push-tokens.json");
    let now = Date.parse("2026-08-10T00:00:00.000Z");
    const deliveries: string[][] = [];
    const pushNotifications = createPushNotifications({
      logger: createLogger(),
      filePath,
      now: () => now,
      deliver: async (tokens) => deliveries.push(tokens),
    });

    pushNotifications.renew("ExponentPushToken[offline-device]");
    now += 48 * 60 * 60 * 1000;
    await pushNotifications.send({ title: "Agent finished", body: "Done" });

    expect(deliveries).toEqual([]);
    expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({ subscriptions: [] });
  });

  test("online revocation stops notifications immediately", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "paseo-push-notifications-"));
    homes.push(home);
    const deliveries: string[][] = [];
    const pushNotifications = createPushNotifications({
      logger: createLogger(),
      filePath: path.join(home, "push-tokens.json"),
      now: () => Date.parse("2026-08-10T00:00:00.000Z"),
      deliver: async (tokens) => deliveries.push(tokens),
    });

    pushNotifications.renew("ExponentPushToken[online-device]");
    pushNotifications.revoke("ExponentPushToken[online-device]");
    await pushNotifications.send({ title: "Agent finished", body: "Done" });

    expect(deliveries).toEqual([]);
  });

  test("silent pushes reach only app builds that registered for them", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "paseo-push-notifications-"));
    homes.push(home);
    const filePath = path.join(home, "push-tokens.json");
    const deliveries: string[][] = [];
    const options = {
      logger: createLogger(),
      filePath,
      now: () => Date.parse("2026-08-10T00:00:00.000Z"),
      deliver: async (tokens: string[]) => void deliveries.push(tokens),
    };
    const pushNotifications = createPushNotifications(options);

    pushNotifications.renew("ExponentPushToken[old-app]");
    pushNotifications.renew("ExponentPushToken[new-app]", true);
    // An activity heartbeat renews without the flag and keeps it.
    pushNotifications.renew("ExponentPushToken[new-app]");
    await pushNotifications.send({ silent: true, data: { kind: "x" } });
    await pushNotifications.send({ title: "Agent finished", body: "Done" });

    expect(deliveries).toEqual([
      ["ExponentPushToken[new-app]"],
      ["ExponentPushToken[old-app]", "ExponentPushToken[new-app]"],
    ]);

    const reloaded: string[][] = [];
    await createPushNotifications({
      ...options,
      deliver: async (tokens) => void reloaded.push(tokens),
    }).send({ silent: true, data: { kind: "x" } });
    expect(reloaded).toEqual([["ExponentPushToken[new-app]"]]);
  });
});

describe("Expo push messages", () => {
  test("an alert plays a sound and carries its tag", () => {
    expect(
      toExpoPushMessage("t", { title: "Agent finished", body: "Done", data: { a: 1 }, tag: "x" }),
    ).toEqual({
      to: "t",
      title: "Agent finished",
      body: "Done",
      data: { a: 1 },
      sound: "default",
      tag: "x",
    });
  });

  test("a silent push has no text or sound and normal priority", () => {
    expect(toExpoPushMessage("t", { silent: true, data: { a: 1 } })).toEqual({
      to: "t",
      data: { a: 1 },
      priority: "normal",
      contentAvailable: true,
    });
  });
});
