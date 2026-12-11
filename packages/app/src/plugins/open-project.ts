import type { PluginProjectOpenOptions } from "@getpaseo/plugin/client";
import type { ProjectRef } from "@getpaseo/plugin/client";
import { buildNewWorkspaceDraftKey, generateDraftId } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { useWorkspaceDraftSubmissionStore } from "@/stores/workspace-draft-submission-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";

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
  if (prompt.length > 0 || provider) {
    draftId = generateDraftId();
    if (prompt.length > 0) {
      const draftKey = buildNewWorkspaceDraftKey(draftId);
      const store = useDraftStore.getState();
      store.saveDraftInput({ draftKey, draft: { text: prompt, attachments: [] } });
      store.replaceDraftText({ draftKey, text: prompt });
    }
    if (provider) {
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
