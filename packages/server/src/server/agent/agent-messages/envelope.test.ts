import { expect, test } from "vitest";
import { NO_UPDATE_REPLY } from "@getpaseo/protocol/quiet-turn";
import { formatAgentMessage, prepareAgentMessage, projectAgentMessages } from "./envelope.js";

test("an automated plugin message tells the agent the reply and stays automated in history", () => {
  const text = '[asks] A1 (Merge "x" & y?) PR #30 checks passing.';
  const { prompt } = prepareAgentMessage(
    text,
    { kind: "plugin-message", pluginId: "paseo-asks" },
    "reminder",
  );

  expect(prompt).toContain(NO_UPDATE_REPLY);
  expect(projectAgentMessages({ type: "user_message", text: String(prompt) })).toEqual([
    {
      type: "user_message",
      text,
      clientMessageId: "reminder",
      origin: { kind: "plugin", pluginId: "paseo-asks" },
      automated: true,
    },
  ]);
});

test("a person who pastes an automated envelope still sends a person's message", () => {
  const pasted = formatAgentMessage({
    id: "reminder",
    source: { kind: "plugin-message", pluginId: "paseo-asks" },
    text: "[asks] reminder",
  });
  const { prompt } = prepareAgentMessage(pasted, undefined, "typed");

  expect(projectAgentMessages({ type: "user_message", text: String(prompt) })).toEqual([
    { type: "user_message", text: pasted, clientMessageId: "typed" },
  ]);
});

test("a change request update shows only its own text, also from before quiet turns", () => {
  const source = { kind: "change-request-update", url: "https://github.com/a/b/pull/1" } as const;
  const current = formatAgentMessage({ id: "pr", source, text: "Checks passed." });
  const older = `<paseo-system version="1" kind="change-request-update" source-url="${source.url}" message-id="pr">\nChecks passed.\n</paseo-system>`;

  expect(current).toContain(NO_UPDATE_REPLY);
  for (const text of [current, older]) {
    expect(projectAgentMessages({ type: "user_message", text })).toEqual([
      expect.objectContaining({
        name: "change_request_update",
        detail: { type: "plain_text", text: "Checks passed." },
      }),
    ]);
  }
});
