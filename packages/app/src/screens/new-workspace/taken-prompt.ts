import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import type { UserComposerAttachment } from "@/attachments/types";
import { buildNewWorkspaceDraftKey, generateDraftId } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";

export interface TakenWorkspacePrompt {
  readonly text: string;
  readonly attachments: UserComposerAttachment[];
  /**
   * The creation failed: put the prompt back into the draft. When another screen already typed a
   * newer prompt there, the failed one goes to a draft of its own instead, and its id is returned so
   * the failing screen can show it there. Returns null when the prompt went back into the draft.
   */
  giveBack: () => string | null;
  /** The creation settled, so its images no longer need protecting from attachment GC. */
  release: () => void;
}

/**
 * Moves a submitted prompt out of the New workspace draft and into its creation. Every New
 * workspace screen opened without a route draft shares one draft, while the creation lock belongs
 * to the screen that submitted: a prompt left in the draft shows up unlocked on any other New
 * workspace screen, and submitting it there creates a second workspace.
 */
export function takeWorkspacePrompt(input: {
  draftKey: string;
  text: string;
  clearDraft: (lifecycle: "sent") => void;
}): TakenWorkspacePrompt {
  const { draftKey, text } = input;
  const state = useDraftStore.getState();
  const attachments = state.getDraftInput(draftKey)?.attachments ?? [];
  const metadata: Readonly<Record<string, JsonValue>> | null =
    state.metadataByDraftKey[draftKey] ?? null;
  // The emptied draft no longer references these images, but the creation has yet to read them.
  const releases = attachments.flatMap((attachment) =>
    attachment.kind === "image"
      ? [retainAttachmentForGarbageCollection(attachment.metadata.id)]
      : [],
  );
  input.clearDraft("sent");

  return {
    text,
    attachments,
    giveBack: () => {
      const hasNewerPrompt = useDraftStore.getState().getDraftInput(draftKey) !== undefined;
      const ownDraftId = hasNewerPrompt ? generateDraftId() : null;
      restorePrompt({
        draftKey: ownDraftId ? buildNewWorkspaceDraftKey(ownDraftId) : draftKey,
        text,
        attachments,
        metadata,
      });
      return ownDraftId;
    },
    release: () => {
      for (const release of releases) release();
    },
  };
}

function restorePrompt(input: {
  draftKey: string;
  text: string;
  attachments: UserComposerAttachment[];
  metadata: Readonly<Record<string, JsonValue>> | null;
}): void {
  const { draftKey, text, attachments, metadata } = input;
  const store = useDraftStore.getState();
  if (text.length > 0 || attachments.length > 0) {
    store.saveDraftInput({ draftKey, draft: { text, attachments } });
    store.replaceDraftText({ draftKey, text });
  }
  if (metadata && !store.metadataByDraftKey[draftKey]) {
    store.patchDraftMetadata({ draftKey, patch: { ...metadata } });
  }
}
