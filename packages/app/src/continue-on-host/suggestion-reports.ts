import { create } from "zustand";
import type { ContinueOnHostOutcome } from "@getpaseo/protocol/messages";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import type { LocalSuggestionStart } from "./suggestion-card-state";

/** A start the agent's host hasn't recorded yet, kept for this app session. */
export interface PendingSuggestionReport extends LocalSuggestionStart {
  sourceServerId: string;
  sourceAgentId: string;
  suggestionId: string;
}

interface SuggestionReportsState {
  /** Starts by `<sourceServerId>:<suggestionId>`, reported or not. */
  starts: Record<string, PendingSuggestionReport & { reported: boolean }>;
  recordStart: (start: PendingSuggestionReport) => void;
  markReported: (key: string) => void;
}

export function suggestionKey(sourceServerId: string, suggestionId: string): string {
  return `${sourceServerId}:${suggestionId}`;
}

export const useSuggestionReportsStore = create<SuggestionReportsState>()((set) => ({
  starts: {},
  recordStart: (start) =>
    set((state) => ({
      starts: {
        ...state.starts,
        [suggestionKey(start.sourceServerId, start.suggestionId)]: { ...start, reported: false },
      },
    })),
  markReported: (key) =>
    set((state) => {
      const start = state.starts[key];
      return start ? { starts: { ...state.starts, [key]: { ...start, reported: true } } } : {};
    }),
}));

/** Tells the agent's host what came of its suggestion. Throws when the host can't be reached. */
export async function reportSuggestionOutcome(input: {
  sourceServerId: string;
  sourceAgentId: string;
  suggestionId: string;
  outcome: ContinueOnHostOutcome;
}): Promise<void> {
  const client = getHostRuntimeStore().getSnapshot(input.sourceServerId)?.client;
  if (!client) throw new Error("The agent's host is not connected");
  await client.reportContinueOnHostResult({
    agentId: input.sourceAgentId,
    suggestionId: input.suggestionId,
    outcome: input.outcome,
  });
}

const inFlight = new Set<string>();

/** Reports a start, keeping it pending on failure so a later flush retries it. */
export async function flushSuggestionStart(key: string): Promise<void> {
  const start = useSuggestionReportsStore.getState().starts[key];
  if (!start || start.reported || inFlight.has(key)) return;
  inFlight.add(key);
  try {
    await reportSuggestionOutcome({
      sourceServerId: start.sourceServerId,
      sourceAgentId: start.sourceAgentId,
      suggestionId: start.suggestionId,
      outcome: { kind: "started", hostLabel: start.hostLabel, agentId: start.agentId },
    });
    useSuggestionReportsStore.getState().markReported(key);
  } catch {
    // Stays pending; the card reads "Started on" and the next reconnect retries.
  } finally {
    inFlight.delete(key);
  }
}
