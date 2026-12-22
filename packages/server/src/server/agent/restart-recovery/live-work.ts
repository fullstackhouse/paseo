import {
  isDaemonBackgroundWorkItem,
  type AgentBackgroundWorkItem,
} from "../background-work/index.js";
import type { ProviderSubagentDescriptor } from "../provider-subagents/store.js";

interface LiveWorkSource {
  getAgent(agentId: string): { internal?: boolean } | null;
  listLiveProviderSubagents(agentId: string): ProviderSubagentDescriptor[];
  listAgentBackgroundWork(agentId: string): AgentBackgroundWorkItem[];
}

const BACKGROUND_KIND_LABELS: Record<string, string> = {
  shell: "Background shell",
  monitor: "Monitor",
};

/**
 * FSH fork: the longest command a label carries. Longer ones are cut, and the resumed agent finds
 * the full command in its own earlier tool call.
 */
export const LIVE_WORK_COMMAND_LIMIT = 2_000;

function describeCommand(command: string | undefined): string {
  const trimmed = command?.trim();
  if (!trimmed) return "";
  if (trimmed.length > LIVE_WORK_COMMAND_LIMIT)
    return `\n  Command (cut; the full one is in your earlier call): ${JSON.stringify(trimmed.slice(0, LIVE_WORK_COMMAND_LIMIT))}`;
  // A multi-line command as one exact JSON string, so it stays inside its item in the resume
  // prompt's list and runs again unchanged.
  if (trimmed.includes("\n")) return `\n  Command (JSON string): ${JSON.stringify(trimmed)}`;
  return `\n  Command: ${trimmed}`;
}

/**
 * FSH fork: one label per piece of work that dies with the agent's provider process: its running
 * top-level subagents (a nested child stops with its parent) and its background shells and
 * monitors. Daemon-owned items (heartbeats) survive a restart, so they are not listed. Empty for an
 * agent that isn't loaded, and for a private one. A shell or monitor label carries its command, so
 * the resumed agent can run it again.
 */
export function describeLiveWork(source: LiveWorkSource, agentId: string): string[] {
  const agent = source.getAgent(agentId);
  if (!agent || agent.internal) return [];
  const subagents = source
    .listLiveProviderSubagents(agentId)
    .filter((subagent) => subagent.status === "running" && subagent.parentSubagentId === null)
    .map((subagent) => `Subagent: ${subagent.title ?? subagent.description ?? subagent.id}`);
  const background = source
    .listAgentBackgroundWork(agentId)
    .filter((item) => !isDaemonBackgroundWorkItem(item))
    .map(
      (item) =>
        `${BACKGROUND_KIND_LABELS[item.kind] ?? "Background job"}: ${item.description ?? item.id}${describeCommand(item.command)}`,
    );
  return [...subagents, ...background];
}
