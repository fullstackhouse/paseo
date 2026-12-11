import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import type { UserComposerAttachment } from "@/attachments/types";
import { useDraftStore } from "@/stores/draft-store";

export interface TakenWorkspacePrompt {
  readonly text: string;
  readonly attachments: UserComposerAttachment[];
  /** The creation failed: put the prompt back, unless the draft already holds a newer one. */
  giveBack: () => void;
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
      const current = useDraftStore.getState();
      if (current.getDraftInput(draftKey)) return;
      if (text.length > 0 || attachments.length > 0) {
        current.saveDraftInput({ draftKey, draft: { text, attachments } });
        current.replaceDraftText({ draftKey, text });
      }
      if (metadata && !current.metadataByDraftKey[draftKey]) {
        current.patchDraftMetadata({ draftKey, patch: { ...metadata } });
      }
    },
    release: () => {
      for (const release of releases) release();
    },
  };
}
