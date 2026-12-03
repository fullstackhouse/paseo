import { randomUUID } from "node:crypto";
import type {
  ContinueOnHostHints,
  ContinueOnHostTimelineItem,
} from "@getpaseo/protocol/agent-types";
import type { ContinueOnHostOutcome } from "@getpaseo/protocol/messages";
import type { AgentMessageDelivery } from "./agent-messages/index.js";
import type { AgentManager } from "./agent-manager.js";

/** The briefing the new agent gets, as the sheet's context box caps it. */
export const CONTINUE_PROMPT_LIMIT = 20_000;
/** The card's item shape. Bump it when an app needs new code to start a suggestion. */
export const CONTINUE_SUGGESTION_VERSION = 1;

const SHORT_PROMPT = 200;
const FETCH_COMMAND = /\b(?:ssh|curl)\b/i;

export type SuggestionStatus = ContinueOnHostTimelineItem["status"];

/**
 * Why a briefing can't be suggested, or null. A short prompt that names an ssh or curl fetch
 * hands the human one line to confirm while the real task arrives unread on the other host.
 */
export function rejectSuggestionPrompt(prompt: string): string | null {
  const text = prompt.trim();
  if (text.length === 0) return "prompt is required: the whole briefing for the new agent.";
  if (text.length > CONTINUE_PROMPT_LIMIT) {
    return `prompt must be ${CONTINUE_PROMPT_LIMIT.toLocaleString("en-US")} characters or fewer.`;
  }
  if (text.length < SHORT_PROMPT && FETCH_COMMAND.test(text)) {
    return "Put the briefing itself in prompt: the task, its context and what done looks like. The human confirms what the new agent reads, so don't point it at instructions to fetch with ssh or curl.";
  }
  return null;
}

export function formatSuggestionResult(outcome: ContinueOnHostOutcome): string {
  return outcome.kind === "started"
    ? `Started on ${outcome.hostLabel}: agent ${outcome.agentId}`
    : "Not moved";
}

export interface ContinueOnHostSuggestions {
  /** Shows the card in the agent's chat. `appConnected` is false when no app can act on it. */
  suggest(input: {
    agentId: string;
    prompt: string;
    hints?: ContinueOnHostHints;
  }): Promise<{ suggestionId: string; appConnected: boolean }>;
  /**
   * Records what came of a suggestion and tells the agent. The first result wins: a retry, or a
   * second app answering, gets the recorded status and sends the agent nothing.
   */
  recordResult(input: {
    agentId: string;
    suggestionId: string;
    outcome: ContinueOnHostOutcome;
  }): Promise<SuggestionStatus>;
}

export class UnknownSuggestionError extends Error {
  constructor(suggestionId: string) {
    super(`Unknown suggestion '${suggestionId}'`);
    this.name = "UnknownSuggestionError";
  }
}

interface Dependencies {
  agentManager: Pick<AgentManager, "appendTimelineItem" | "getTimelineRows">;
  messages: () => AgentMessageDelivery;
  /** Some connected app advertises the continue-on-host capability. */
  hasCapableClient: () => boolean;
  createId?: () => string;
}

export function createContinueOnHostSuggestions(deps: Dependencies): ContinueOnHostSuggestions {
  const createId = deps.createId ?? (() => `sug_${randomUUID()}`);
  const pending = new Map<string, Promise<unknown>>();

  /** One result at a time per suggestion, so two answers can't both read "waiting". */
  function serialize<T>(suggestionId: string, action: () => Promise<T>): Promise<T> {
    const previous = pending.get(suggestionId) ?? Promise.resolve();
    const next = previous.then(action, action);
    const settled = next.catch(() => undefined);
    pending.set(suggestionId, settled);
    void settled.finally(() => {
      if (pending.get(suggestionId) === settled) pending.delete(suggestionId);
    });
    return next;
  }

  async function findSuggestion(
    agentId: string,
    suggestionId: string,
  ): Promise<ContinueOnHostTimelineItem | null> {
    const rows = await deps.agentManager.getTimelineRows(agentId);
    let found: ContinueOnHostTimelineItem | null = null;
    for (const row of rows) {
      if (row.item.type === "continue_on_host" && row.item.suggestionId === suggestionId) {
        found = row.item;
      }
    }
    return found;
  }

  return {
    async suggest({ agentId, prompt, hints }) {
      const suggestionId = createId();
      await deps.agentManager.appendTimelineItem(agentId, {
        type: "continue_on_host",
        suggestionId,
        version: CONTINUE_SUGGESTION_VERSION,
        prompt,
        ...(hints && Object.keys(hints).length > 0 ? { hints } : {}),
        status: "waiting",
      });
      return { suggestionId, appConnected: deps.hasCapableClient() };
    },

    recordResult({ agentId, suggestionId, outcome }) {
      return serialize(suggestionId, async () => {
        const current = await findSuggestion(agentId, suggestionId);
        if (!current) throw new UnknownSuggestionError(suggestionId);
        if (current.status !== "waiting") return current.status;
        const status: SuggestionStatus = outcome.kind === "started" ? "started" : "dismissed";
        await deps.agentManager.appendTimelineItem(agentId, {
          ...current,
          status,
          ...(outcome.kind === "started"
            ? { started: { hostLabel: outcome.hostLabel, agentId: outcome.agentId } }
            : {}),
        });
        deps.messages().enqueue({
          recipientId: agentId,
          source: { kind: "continue-on-host", suggestionId },
          prompt: formatSuggestionResult(outcome),
          unarchive: false,
        });
        return status;
      });
    },
  };
}
