import { describe, expect, it } from "vitest";
import type { AgentMessageDelivery } from "./agent-messages/index.js";
import type { AgentTimelineItem, AgentTimelineRow } from "./agent-sdk-types.js";
import { createContinueOnHostSuggestions, rejectSuggestionPrompt } from "./continue-on-host.js";

function createHarness(hasCapableClient = true) {
  const rows: AgentTimelineRow[] = [];
  const sent: Array<{ recipientId: string; prompt: unknown; source: unknown }> = [];
  const suggestions = createContinueOnHostSuggestions({
    agentManager: {
      appendTimelineItem: async (_agentId: string, item: AgentTimelineItem) => {
        // Let concurrent results interleave between the read and the write.
        await new Promise((resolve) => setTimeout(resolve, 5));
        rows.push({ seq: rows.length + 1, timestamp: new Date().toISOString(), item });
        return { seq: rows.length, epoch: "e" };
      },
      getTimelineRows: async () => [...rows],
    },
    messages: () =>
      ({
        enqueue: (message: { recipientId: string; prompt: unknown; source: unknown }) => {
          sent.push(message);
          return { status: "queued", messageId: "m", dispatched: Promise.resolve("queued") };
        },
      }) as unknown as AgentMessageDelivery,
    hasCapableClient: () => hasCapableClient,
    createId: () => "sug_1",
  });
  return { rows, sent, suggestions };
}

describe("rejectSuggestionPrompt", () => {
  it("accepts a briefing that mentions ssh as part of the task", () => {
    const briefing = `Reproduce the nightly sync stall on the GPU box. ${"Context. ".repeat(30)} Use ssh to reach the staging database only if the local replay fails.`;
    expect(rejectSuggestionPrompt(briefing)).toBeNull();
  });

  it("refuses an empty prompt, one over the cap, and a short fetch", () => {
    expect(rejectSuggestionPrompt("   ")).toContain("prompt is required");
    expect(rejectSuggestionPrompt("x".repeat(20_001))).toContain("20,000");
    expect(rejectSuggestionPrompt("ssh box 'cat brief.md'")).toContain(
      "Put the briefing itself in prompt",
    );
  });
});

describe("continue-on-host suggestions", () => {
  it("reports whether any app can show the card", async () => {
    const { suggestions, rows } = createHarness(false);
    await expect(
      suggestions.suggest({ agentId: "a1", prompt: "Brief", hints: {} }),
    ).resolves.toEqual({ suggestionId: "sug_1", appConnected: false });
    expect(rows[0]?.item).toEqual({
      type: "continue_on_host",
      suggestionId: "sug_1",
      version: 1,
      prompt: "Brief",
      status: "waiting",
    });
  });

  it("records the first of two concurrent results and tells the agent once", async () => {
    const { suggestions, sent } = createHarness();
    await suggestions.suggest({ agentId: "a1", prompt: "Brief" });
    const [first, second] = await Promise.all([
      suggestions.recordResult({
        agentId: "a1",
        suggestionId: "sug_1",
        outcome: { kind: "dismissed" },
      }),
      suggestions.recordResult({
        agentId: "a1",
        suggestionId: "sug_1",
        outcome: { kind: "started", hostLabel: "MacBook", agentId: "b1" },
      }),
    ]);
    expect([first, second]).toEqual(["dismissed", "dismissed"]);
    expect(sent).toEqual([
      {
        recipientId: "a1",
        source: { kind: "continue-on-host", suggestionId: "sug_1" },
        prompt: "Not moved",
        unarchive: false,
      },
    ]);
  });
});
