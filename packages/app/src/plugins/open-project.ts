import type { PluginProjectOpenOptions } from "@getpaseo/plugin/client";
import type { ProjectRef } from "@getpaseo/plugin/client";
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
 * The New workspace route for a plugin's `openProject`. With a prompt or a provider it opens a
 * fresh draft holding them, the way forking into a new workspace does; without, the screen's own.
 */
export function buildPluginProjectRoute(input: {
  ref: ProjectRef;
  project: { rootPath: string; displayName: string };
  options?: PluginProjectOpenOptions;
}): string {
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
          model: options?.model?.trim() || null,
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
