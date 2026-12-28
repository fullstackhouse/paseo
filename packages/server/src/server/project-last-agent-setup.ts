import { isDeepStrictEqual } from "node:util";
import type { Logger } from "pino";
import { PARENT_AGENT_ID_LABEL } from "@getpaseo/protocol/agent-labels";
import { featuresFromControls } from "@getpaseo/protocol/option-controls";
import type { AgentProfile, ProjectLastAgentSetup } from "@getpaseo/protocol/messages";
import type { AgentManager, ManagedAgent } from "./agent/agent-manager.js";
import type { FileBackedProjectRegistry, WorkspaceRegistry } from "./workspace-registry.js";
import type { ProjectUpdate } from "./workspace-reconciliation-service.js";

export interface ProjectLastAgentSetupRecorderOptions {
  agentManager: Pick<AgentManager, "subscribe">;
  workspaceRegistry: Pick<WorkspaceRegistry, "get">;
  projectRegistry: Pick<FileBackedProjectRegistry, "recordLastAgentSetup">;
  getAgentProfiles: () => readonly AgentProfile[];
  logger: Logger;
  onProjectUpdate: (update: ProjectUpdate) => void;
}

export interface ProjectLastAgentSetupRecorder {
  close: () => void;
  /** Settles once every prompt seen so far is written. */
  flush: () => Promise<void>;
}

/**
 * The agent profile whose values an agent runs with, however it was started. Every value the
 * profile names must match, and among several the one naming the most wins, then the first listed.
 * A profile without a model describes no setup, so it never matches.
 */
export function matchAgentProfile(
  agent: Pick<ManagedAgent, "provider" | "config" | "currentModeId" | "effectiveOptions">,
  profiles: readonly AgentProfile[],
): AgentProfile | null {
  let best: { profile: AgentProfile; named: number } | null = null;
  for (const profile of profiles) {
    const named = countMatchingValues(agent, profile);
    if (named !== null && named > (best?.named ?? -1)) best = { profile, named };
  }
  return best?.profile ?? null;
}

/** How many values the profile names beyond its model, or null when one differs. */
function countMatchingValues(
  agent: Parameters<typeof matchAgentProfile>[0],
  profile: AgentProfile,
): number | null {
  const model = profile.model?.trim();
  if (!model || profile.provider.trim() !== agent.provider || model !== agent.config.model) {
    return null;
  }
  if ((profile.systemPrompt?.trim() ?? "") !== (agent.config.systemPrompt?.trim() ?? "")) {
    return null;
  }
  const values: Array<[named: unknown, actual: unknown]> = [
    [profile.modeId?.trim() || undefined, agent.currentModeId],
    [profile.thinkingOptionId?.trim() || undefined, agent.config.thinkingOptionId],
    ...Object.entries(profile.options ?? {}).map(([key, value]): [unknown, unknown] => [
      value,
      agent.effectiveOptions?.[key],
    ]),
  ];
  const named = values.filter(([value]) => value !== undefined);
  return named.every(([value, actual]) => isDeepStrictEqual(value, actual)) ? named.length : null;
}

export function toProjectLastAgentSetup(
  agent: ManagedAgent,
  profiles: readonly AgentProfile[],
): ProjectLastAgentSetup | null {
  if (!agent.lastUserMessageAt) return null;
  const featureValues: ProjectLastAgentSetup["featureValues"] = {};
  const features = featuresFromControls({
    controls: agent.controls,
    options: agent.effectiveOptions,
  });
  for (const feature of features ?? []) featureValues[feature.id] = feature.value;
  const profile = matchAgentProfile(agent, profiles);
  return {
    provider: agent.provider,
    model: agent.config.model ?? null,
    modeId: agent.currentModeId ?? null,
    thinkingOptionId: agent.config.thinkingOptionId ?? null,
    featureValues,
    promptedAt: agent.lastUserMessageAt.toISOString(),
    agentId: agent.id,
    ...(profile ? { profileId: profile.id } : {}),
  };
}

/**
 * Saves the setup of each project's most recently prompted top-level agent on the project record,
 * so "Recent projects" can offer it after the agent and its workspace are archived.
 */
export function setupProjectLastAgentSetupRecorder(
  options: ProjectLastAgentSetupRecorderOptions,
): ProjectLastAgentSetupRecorder {
  const { workspaceRegistry, projectRegistry, logger } = options;
  const recordedPromptMsByAgentId = new Map<string, number>();
  let queue: Promise<void> = Promise.resolve();

  async function record(workspaceId: string, setup: ProjectLastAgentSetup): Promise<void> {
    const workspace = await workspaceRegistry.get(workspaceId);
    // Background workspaces (heartbeats, workers) are hidden from Recent projects.
    // A workspace with no project has no project to remember the setup on.
    if (!workspace || workspace.background || workspace.projectId === null) return;
    const project = await projectRegistry.recordLastAgentSetup(workspace.projectId, setup);
    if (project) options.onProjectUpdate({ kind: "upsert", project });
  }

  const unsubscribe = options.agentManager.subscribe(
    (event) => {
      if (event.type === "agent_removed") {
        recordedPromptMsByAgentId.delete(event.agentId);
        return;
      }
      if (event.type !== "agent_state") return;
      const { agent } = event;
      if (agent.internal || agent.labels[PARENT_AGENT_ID_LABEL] || !agent.workspaceId) return;
      const promptMs = agent.lastUserMessageAt?.getTime();
      if (promptMs === undefined) return;
      if (promptMs <= (recordedPromptMsByAgentId.get(agent.id) ?? -1)) return;
      recordedPromptMsByAgentId.set(agent.id, promptMs);
      const setup = toProjectLastAgentSetup(agent, options.getAgentProfiles());
      if (!setup) return;
      const workspaceId = agent.workspaceId;
      queue = queue
        .then(() => record(workspaceId, setup))
        .catch((error: unknown) => {
          logger.warn({ err: error, agentId: agent.id }, "Failed to record project agent setup");
        });
    },
    { replayState: false },
  );

  return {
    close: unsubscribe,
    flush: () => queue,
  };
}
