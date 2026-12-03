import { expect, test } from "vitest";
import { createTestLogger } from "../../../../test-utils/test-logger.js";
import { collectSessionTurnEvents } from "../test-utils/session-stream-adapter.js";
import { ClaudeAgentClient } from "./agent.js";
import type { ClaudeQueryFactory } from "./query.js";

const LIMIT = "You've hit your session limit · resets 5:20pm (Asia/Singapore)";

interface ScriptedTurn {
  // An API error reply as Claude Code writes it: a synthetic assistant message with `error`.
  errorReply?: string;
  // Assistant text the model wrote before or after it.
  before?: string;
  after?: string;
  isError: boolean;
  // A rate_limit_event Claude Code sends before the turn's result.
  rateLimit?: Record<string, unknown> | Record<string, unknown>[];
  subtype?:
    | "error_max_turns"
    | "error_during_execution"
    | "error_max_budget_usd"
    | "error_max_structured_output_retries";
  usage?: {
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    totalCostUsd: number;
  };
}

function* rateLimitEvent(turn: ScriptedTurn, index: number) {
  if (!turn.rateLimit) return;
  const infos = Array.isArray(turn.rateLimit) ? turn.rateLimit : [turn.rateLimit];
  for (const [n, info] of infos.entries())
    yield {
      type: "rate_limit_event",
      session_id: "error-session",
      uuid: `rate-${index}-${n}`,
      rate_limit_info: info,
    };
}

// A query dependency that speaks Claude Code's stream interface, one scripted turn per prompt.
function scriptedQuery(turns: ScriptedTurn[]): ClaudeQueryFactory {
  return ({ prompt }) => {
    let index = 0;
    const assistant = (id: string, text: string, error?: string) => ({
      type: "assistant",
      session_id: "error-session",
      parent_tool_use_id: null,
      uuid: id,
      message: {
        id,
        role: "assistant",
        model: error ? "<synthetic>" : "claude-opus-5-5",
        content: [{ type: "text", text }],
        stop_reason: "stop_sequence",
        usage: { input_tokens: 0, output_tokens: 0 },
      },
      ...(error ? { error } : {}),
    });
    const messages = (async function* () {
      if (typeof prompt === "string") throw new Error("Expected streaming input");
      for await (const _message of prompt) {
        const turn = turns[index];
        index += 1;
        yield {
          type: "system",
          subtype: "init",
          session_id: "error-session",
          permissionMode: "default",
          model: "claude-opus-5-5",
        };
        yield* rateLimitEvent(turn, index);
        if (turn.before) yield assistant(`before-${index}`, turn.before);
        if (turn.errorReply) yield assistant(`error-${index}`, turn.errorReply, "rate_limit");
        if (turn.after) yield assistant(`after-${index}`, turn.after);
        yield {
          type: "result",
          subtype: turn.subtype ?? "success",
          session_id: "error-session",
          duration_ms: 1,
          duration_api_ms: 0,
          is_error: turn.isError,
          ...(turn.subtype ? { errors: ["Reached maximum number of turns (1)"] } : {}),
          num_turns: 1,
          result: turn.isError ? (turn.errorReply ?? "") : (turn.after ?? turn.errorReply ?? ""),
          stop_reason: "stop_sequence",
          total_cost_usd: turn.usage?.totalCostUsd ?? 0,
          usage: {
            input_tokens: turn.usage?.inputTokens ?? 0,
            output_tokens: turn.usage?.outputTokens ?? 0,
            cache_read_input_tokens: turn.usage?.cachedInputTokens ?? 0,
          },
          modelUsage: {},
          permission_denials: [],
          uuid: `result-${index}`,
        };
      }
    })();
    return Object.assign(messages, {
      close: () => {
        void messages.return();
      },
      interrupt: async () => undefined,
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      supportedModels: async () => [],
      supportedCommands: async () => [],
    }) as ReturnType<ClaudeQueryFactory>;
  };
}

async function runTurns(turns: ScriptedTurn[]) {
  const client = new ClaudeAgentClient({
    logger: createTestLogger(),
    queryFactory: scriptedQuery(turns),
    resolveBinary: async () => process.execPath,
  });
  const session = await client.createSession({
    provider: "claude",
    cwd: process.cwd(),
  });
  try {
    const results = [];
    for (const [index] of turns.entries()) {
      results.push(await collectSessionTurnEvents(session, `turn ${index + 1}`));
    }
    return results;
  } finally {
    await session.close();
  }
}

function assistantTexts(events: Awaited<ReturnType<typeof runTurns>>[number]): string[] {
  return events.flatMap((event) =>
    event.type === "timeline" && event.item.type === "assistant_message" ? [event.item.text] : [],
  );
}

function terminal(events: Awaited<ReturnType<typeof runTurns>>[number]) {
  return events.find(
    (event) =>
      event.type === "turn_completed" ||
      event.type === "turn_failed" ||
      event.type === "turn_canceled",
  );
}

// FSH: the error stays a plain reply; the agent manager skips its copy.
test("a turn Claude Code ends on an API error fails and keeps the error as its reply", async () => {
  const [limited, overloaded, next] = await runTurns([
    { errorReply: LIMIT, isError: true },
    {
      before: "Checking the deploy doc.",
      errorReply: "API Error: 529 Overloaded",
      isError: true,
    },
    { after: "Done.", isError: false },
  ]);

  expect(terminal(limited)).toMatchObject({
    type: "turn_failed",
    error: LIMIT,
  });
  expect(assistantTexts(limited)).toEqual([LIMIT]);

  expect(terminal(overloaded)).toMatchObject({
    type: "turn_failed",
    error: "API Error: 529 Overloaded",
  });
  expect(assistantTexts(overloaded)).toEqual([
    "Checking the deploy doc.",
    "API Error: 529 Overloaded",
  ]);

  // The session keeps working after a failed turn.
  expect(terminal(next)).toMatchObject({ type: "turn_completed" });
  expect(assistantTexts(next)).toEqual(["Done."]);
});

test("a failed turn retains its final token counts and cost", async () => {
  const usage = {
    inputTokens: 120,
    cachedInputTokens: 80,
    outputTokens: 30,
    totalCostUsd: 0.012,
  };
  const [failed] = await runTurns([
    { before: "Checking the deploy doc.", errorReply: LIMIT, isError: true, usage },
  ]);

  expect(failed).toContainEqual(
    expect.objectContaining({ type: "usage_updated", usage: expect.objectContaining(usage) }),
  );
  expect(terminal(failed)).toMatchObject({ type: "turn_failed", error: LIMIT });
  expect(assistantTexts(failed)).toEqual(["Checking the deploy doc.", LIMIT]);
});

test("an error reply the turn moves past is still shown", async () => {
  const [recovered, completed] = await runTurns([
    {
      errorReply: "API Error: 529 Overloaded",
      after: "Recovered.",
      isError: false,
    },
    { errorReply: LIMIT, isError: false },
  ]);

  expect(terminal(recovered)).toMatchObject({ type: "turn_completed" });
  expect(assistantTexts(recovered)).toEqual(["API Error: 529 Overloaded", "Recovered."]);

  expect(terminal(completed)).toMatchObject({ type: "turn_completed" });
  expect(assistantTexts(completed)).toEqual([LIMIT]);
});

test.each([
  "error_max_turns",
  "error_during_execution",
  "error_max_budget_usd",
  "error_max_structured_output_retries",
] as const)("a %s result publishes final usage before failure", async (subtype) => {
  const usage = {
    inputTokens: 2,
    cachedInputTokens: 12577,
    outputTokens: 110,
    totalCostUsd: 0.00365537,
  };
  const [failed, next] = await runTurns([
    { before: "Running the command.", isError: true, subtype, usage },
    { after: "Done.", isError: false },
  ]);

  // Collection ends at the terminal event, so this also checks ordering.
  expect(failed).toContainEqual(
    expect.objectContaining({ type: "usage_updated", usage: expect.objectContaining(usage) }),
  );
  expect(terminal(failed)).toMatchObject({
    type: "turn_failed",
    error: "Reached maximum number of turns (1)",
  });
  expect(assistantTexts(failed)).toEqual(["Running the command."]);
  expect(terminal(next)).toMatchObject({ type: "turn_completed" });
  expect(assistantTexts(next)).toEqual(["Done."]);
});

// FSH: limit-resume waits for the reset Claude reported when it refused the request.
test("a turn refused by a usage limit carries the reset time Claude reported", async () => {
  const resetsAt = 1796900000;
  const [refused, spend, overageOnly, later, mixed] = await runTurns([
    {
      rateLimit: { status: "rejected", rateLimitType: "five_hour", resetsAt },
      errorReply: LIMIT,
      isError: true,
    },
    {
      // Past a spend cap: the plan window is refused, and overage too.
      rateLimit: {
        status: "rejected",
        resetsAt: resetsAt + 60,
        overageStatus: "rejected",
        overageResetsAt: resetsAt + 9_999,
      },
      errorReply: LIMIT,
      isError: true,
    },
    {
      // Overage refused while the plan window still allows: nothing is being refused.
      rateLimit: { status: "allowed", overageStatus: "rejected", overageResetsAt: resetsAt + 60 },
      errorReply: "API Error: 429 rate_limit_error",
      isError: true,
    },
    { rateLimit: { status: "allowed", resetsAt }, errorReply: LIMIT, isError: true },
    {
      // A refusal followed by an event for another window in the same query keeps the refusal.
      rateLimit: [
        { status: "rejected", rateLimitType: "seven_day", resetsAt: resetsAt + 120 },
        { status: "allowed", rateLimitType: "five_hour", resetsAt },
      ],
      errorReply: LIMIT,
      isError: true,
    },
  ]);
  expect(terminal(refused)).toMatchObject({
    type: "turn_failed",
    limitResetsAt: new Date(resetsAt * 1000).toISOString(),
  });
  expect(terminal(spend)).toMatchObject({
    type: "turn_failed",
    limitResetsAt: new Date((resetsAt + 60) * 1000).toISOString(),
  });
  expect(terminal(overageOnly)).not.toHaveProperty("limitResetsAt");
  expect(terminal(later)).not.toHaveProperty("limitResetsAt");
  expect(terminal(mixed)).toMatchObject({
    type: "turn_failed",
    limitResetsAt: new Date((resetsAt + 120) * 1000).toISOString(),
  });
});
