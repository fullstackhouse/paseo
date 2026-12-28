import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import {
  materializeAgentProfile,
  type AgentProfile,
  type MaterializedAgentProfile,
} from "@/agent-profiles";
import {
  resolveRememberedModelId,
  resolveThinkingOptionId,
} from "@/provider-selection/resolve-agent-form";
import type { RecentAgentSetup } from "@/stores/session-store-hooks";

/**
 * The setup a project card falls back to without an agent profile. It keeps the provider the project's last agent ran
 * on. A model that provider has since superseded gives way to the provider's default, as it does
 * for a remembered model, and thinking falls back to the new model's default if it lacks the saved
 * level.
 */
export function resolveProjectCardSetup(
  setup: RecentAgentSetup,
  entries: readonly ProviderSnapshotEntry[] | undefined,
): RecentAgentSetup {
  const models = entries?.find((entry) => entry.provider === setup.provider)?.models ?? null;
  if (!setup.modelId || !models?.length) return setup;
  const modelId = resolveRememberedModelId(models, setup.modelId);
  const thinkingOptionId =
    setup.thinkingOptionId &&
    resolveThinkingOptionId({
      availableModels: models,
      modelId,
      requestedThinkingOptionId: setup.thinkingOptionId,
    });
  return { ...setup, modelId, thinkingOptionId };
}

export interface ProjectCardSetup {
  /** What choosing the card gives the composer. */
  setup: MaterializedAgentProfile;
  /** The agent profile the card follows; null when the project's last agent matched none. */
  profile: AgentProfile | null;
}

/**
 * The setup a project card shows and applies. A setup saved from an agent profile follows that
 * profile's current values, and what the profile leaves blank stays as the last agent had it. A
 * deleted profile falls back to the saved values.
 */
export function resolveProjectCard(
  saved: RecentAgentSetup,
  entries: readonly ProviderSnapshotEntry[] | undefined,
  profiles: readonly AgentProfile[] | null,
): ProjectCardSetup {
  const profile = saved.profileId
    ? (profiles?.find((candidate) => candidate.id === saved.profileId) ?? null)
    : null;
  if (!profile) {
    const { provider, modelId, modeId, thinkingOptionId, featureValues } = resolveProjectCardSetup(
      saved,
      entries,
    );
    const setup = { provider, modelId, modeId, thinkingOptionId, options: featureValues };
    return { setup: { ...setup, systemPrompt: "" }, profile: null };
  }
  const named = materializeAgentProfile(profile);
  // Modes, thinking levels and options belong to the provider they were saved from.
  if (named.provider !== saved.provider) return { setup: named, profile };
  const modelId = named.modelId || saved.modelId;
  const savedThinking = modelId === saved.modelId ? saved.thinkingOptionId : "";
  return {
    setup: {
      ...named,
      modelId,
      modeId: named.modeId || saved.modeId,
      thinkingOptionId: named.thinkingOptionId || savedThinking,
      options: { ...saved.featureValues, ...named.options },
    },
    profile,
  };
}
