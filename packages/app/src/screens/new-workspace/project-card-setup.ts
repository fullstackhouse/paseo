import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import {
  resolveRememberedModelId,
  resolveThinkingOptionId,
} from "@/provider-selection/resolve-agent-form";
import type { RecentAgentSetup } from "@/stores/session-store-hooks";

/**
 * The setup a project card shows and applies. It keeps the provider the project's last agent ran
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
