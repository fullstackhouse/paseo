import type { ContinueOnHostTimelineItem } from "@getpaseo/protocol/agent-types";

/** The newest suggestion shape this app can start. Newer ones ask you to update Paseo. */
export const SUPPORTED_SUGGESTION_VERSION = 1;

const PREVIEW_LINES = 3;
/** Past this many characters three lines likely wrap, so the card offers Show all. */
const PREVIEW_CHARS = 240;

export interface LocalSuggestionStart {
  hostLabel: string;
  destinationServerId: string;
  agentId: string;
}

export type SuggestionCardState =
  | { kind: "waiting"; suggestedHost: string | null }
  /** This app can't start this suggestion's shape (C2-s5). */
  | { kind: "outdated"; suggestedHost: string | null }
  /** No host other than the agent's own in the app (C2-s6). */
  | { kind: "noHost" }
  /**
   * Started. `reported` is false while the agent's host hasn't recorded it yet: the app keeps
   * the card started and retries telling the agent when the host is back.
   */
  | { kind: "started"; hostLabel: string; agentId: string; reported: boolean }
  | { kind: "dismissed" };

export function resolveSuggestionCardState(input: {
  item: Pick<ContinueOnHostTimelineItem, "status" | "version" | "hints" | "started">;
  localStart: LocalSuggestionStart | null;
  otherHostCount: number;
}): SuggestionCardState {
  const { item, localStart } = input;
  if (item.status === "started") {
    return {
      kind: "started",
      hostLabel: item.started?.hostLabel ?? localStart?.hostLabel ?? "",
      agentId: item.started?.agentId ?? localStart?.agentId ?? "",
      reported: true,
    };
  }
  if (item.status === "dismissed") return { kind: "dismissed" };
  if (localStart) {
    return {
      kind: "started",
      hostLabel: localStart.hostLabel,
      agentId: localStart.agentId,
      reported: false,
    };
  }
  const suggestedHost = item.hints?.host?.trim() || null;
  if (item.version > SUPPORTED_SUGGESTION_VERSION) return { kind: "outdated", suggestedHost };
  if (input.otherHostCount === 0) return { kind: "noHost" };
  return { kind: "waiting", suggestedHost };
}

/** The briefing is longer than the card's three lines, so it offers Show all. */
export function needsShowAll(prompt: string): boolean {
  const text = prompt.trim();
  return text.split("\n").length > PREVIEW_LINES || text.length > PREVIEW_CHARS;
}

export const SUGGESTION_PREVIEW_LINES = PREVIEW_LINES;

/**
 * The host an agent on another host lives on, for Open. The source learns only a label, so match
 * it to the app's hosts, preferring the one the app knows the agent on.
 */
export function resolveStartedHost(input: {
  hostLabel: string;
  agentId: string;
  hosts: readonly { serverId: string; label: string }[];
  hasAgent: (serverId: string, agentId: string) => boolean;
  rememberedServerId: string | null;
}): string | null {
  if (input.rememberedServerId) return input.rememberedServerId;
  const matches = input.hosts.filter((host) => host.label === input.hostLabel);
  return (
    matches.find((host) => input.hasAgent(host.serverId, input.agentId))?.serverId ??
    matches[0]?.serverId ??
    null
  );
}
