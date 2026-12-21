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

/** "started 2026-12-21 17:05 UTC", so the resumed agent knows how far the work could have got. */
function started(timestamp: string | null | undefined): string {
  const time = timestamp ? new Date(timestamp) : null;
  if (!time || Number.isNaN(time.getTime())) return "";
  return `, started ${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** What the subagent was asked to do, then its name or type ("general-purpose"). */
function subagentLabel(subagent: ProviderSubagentDescriptor): string {
  const { title, description } = subagent;
  if (description && title && description !== title) return `${description} (${title})`;
  return description ?? title ?? subagent.id;
}

/**
 * FSH fork: one label per piece of work that dies with the agent's provider process: its running
 * top-level subagents (a nested child stops with its parent) and its background shells and
 * monitors, each with what it was doing and when it started. Labels identify the work in the saved
 * record, so they hold nothing that changes while it runs. Daemon-owned items (heartbeats) survive
 * a restart, so they are not listed. Empty for an agent that isn't loaded, and for a private one.
 */
export function describeLiveWork(source: LiveWorkSource, agentId: string): string[] {
  const agent = source.getAgent(agentId);
  if (!agent || agent.internal) return [];
  const subagents = source
    .listLiveProviderSubagents(agentId)
    .filter((subagent) => subagent.status === "running" && subagent.parentSubagentId === null)
    .map(
      (subagent) =>
        `Subagent: ${subagentLabel(subagent)}${started(subagent.runStartedAt ?? subagent.createdAt)}`,
    );
  const background = source
    .listAgentBackgroundWork(agentId)
    .filter((item) => !isDaemonBackgroundWorkItem(item))
    .map(
      (item) =>
        `${BACKGROUND_KIND_LABELS[item.kind] ?? "Background job"}: ${item.description ?? item.id}${started(item.startedAt)}`,
    );
  return [...subagents, ...background];
}
