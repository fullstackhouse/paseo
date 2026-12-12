import type { PluginProjectOpenOptions } from "@getpaseo/plugin/client";
import type { ProjectRef } from "@getpaseo/plugin/client";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import { providersSnapshotQueryKey } from "@/data/providers-snapshot";
import { queryClient } from "@/data/query-client";
import { findModelByReference } from "@/provider-selection/model-catalog";
import { buildNewWorkspaceDraftKey, generateDraftId } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { isListedDraftRecord } from "@/stores/new-workspace-drafts-store";
import { useWorkspaceDraftSubmissionStore } from "@/stores/workspace-draft-submission-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";

/**
 * Drafts these opens made that may still hold a setup. A draft with no text is never listed under
 * Drafts, so Discard can't reach its setup; each open clears the setups of those left empty.
 */
const openedDraftIds = new Set<string>();

function clearAbandonedSetups(): void {
  const drafts = useDraftStore.getState().drafts;
  for (const draftId of openedDraftIds) {
    if (isListedDraftRecord(drafts[buildNewWorkspaceDraftKey(draftId)])) continue;
    useWorkspaceDraftSubmissionStore.getState().clearDraftSetup({ draftId });
    openedDraftIds.delete(draftId);
  }
}

/**
 * The model a plugin asked for, or null when the provider's cached catalogue doesn't list it, so
 * the composer falls back to the provider's default. The composer keeps an unknown model it was
 * given on purpose (a remembered pick may simply not be loaded yet), but a plugin can't know what a
 * host offers. Without a cached catalogue the model is kept and the composer decides.
 */
function knownModel(input: {
  serverId: string;
  cwd: string;
  provider: string;
  model: string | null;
}): string | null {
  if (!input.model) return null;
  const catalogue = [
    providersSnapshotQueryKey(input.serverId, input.cwd),
    providersSnapshotQueryKey(input.serverId),
  ]
    .map((key) => queryClient.getQueryData<{ entries?: ProviderSnapshotEntry[] }>(key))
    .map((snapshot) => snapshot?.entries?.find((entry) => entry.provider === input.provider))
    .find((entry) => entry?.status === "ready" && entry.models && entry.models.length > 0);
  if (!catalogue?.models) return input.model;
  return findModelByReference(catalogue.models, input.model) ? input.model : null;
}

/**
 * The New workspace route for a plugin's `openProject`. With a prompt or a provider it opens a
 * fresh draft holding them, the way forking into a new workspace does; without, the screen's own.
 */
export function buildPluginProjectRoute(input: {
  ref: ProjectRef;
  project: { rootPath: string; displayName: string };
  options?: PluginProjectOpenOptions;
}): ReturnType<typeof buildNewWorkspaceRoute> {
  const { ref, project, options } = input;
  const prompt = options?.prompt ?? "";
  const provider = options?.provider?.trim() || null;
  let draftId: string | undefined;
  clearAbandonedSetups();
  if (prompt.length > 0 || provider) {
    draftId = generateDraftId();
    if (prompt.length > 0) {
      const draftKey = buildNewWorkspaceDraftKey(draftId);
      const store = useDraftStore.getState();
      store.saveDraftInput({
        draftKey,
        draft: { text: prompt, attachments: [] },
      });
      store.replaceDraftText({ draftKey, text: prompt });
    }
    if (provider) {
      openedDraftIds.add(draftId);
      useWorkspaceDraftSubmissionStore.getState().setDraftSetup({
        draftId,
        sourceDirectory: project.rootPath,
        setup: {
          provider,
          cwd: project.rootPath,
          model: knownModel({
            serverId: ref.hostId,
            cwd: project.rootPath,
            provider,
            model: options?.model?.trim() || null,
          }),
          modeId: options?.mode?.trim() || null,
          thinkingOptionId: null,
          providerOptions: {},
        },
      });
    }
  }
  return buildNewWorkspaceRoute({
    serverId: ref.hostId,
    projectId: ref.id,
    sourceDirectory: project.rootPath,
    displayName: project.displayName,
    draftId,
  });
}
