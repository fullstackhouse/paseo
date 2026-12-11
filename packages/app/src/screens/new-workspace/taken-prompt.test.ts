import { beforeEach, describe, expect, it } from "vitest";
import { collectRetainedAttachmentIds } from "@/attachments/gc-retention";
import type { UserComposerAttachment } from "@/attachments/types";
import { buildNewWorkspaceDraftKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { takeWorkspacePrompt } from "./taken-prompt";

const DRAFT_KEY = "new-workspace";

const IMAGE: UserComposerAttachment = {
  kind: "image",
  metadata: {
    id: "image-1",
    mimeType: "image/png",
    storageType: "web-indexeddb",
    storageKey: "image-1",
    createdAt: 1,
  },
};

function draftInput() {
  return useDraftStore.getState().getDraftInput(DRAFT_KEY);
}

function take(text = "fix the login bug") {
  return takeWorkspacePrompt({
    draftKey: DRAFT_KEY,
    text,
    clearDraft: (lifecycle) => {
      useDraftStore.getState().clearDraftInput({ draftKey: DRAFT_KEY, lifecycle });
      useDraftStore.getState().clearDraftMetadata({ draftKey: DRAFT_KEY });
    },
  });
}

beforeEach(() => {
  useDraftStore.setState({
    drafts: {},
    metadataByDraftKey: {},
    textReplacementRequestByDraftKey: {},
  });
  useDraftStore.getState().saveDraftInput({
    draftKey: DRAFT_KEY,
    draft: { text: "fix the login bug", attachments: [IMAGE] },
  });
  useDraftStore.getState().patchDraftMetadata({ draftKey: DRAFT_KEY, patch: { ticket: "T-1" } });
});

describe("takeWorkspacePrompt", () => {
  it("leaves the shared draft empty, so another New workspace screen cannot submit the prompt", () => {
    const taken = take();

    expect(taken.text).toBe("fix the login bug");
    expect(taken.attachments).toEqual([IMAGE]);
    expect(draftInput()).toBeUndefined();
    expect(useDraftStore.getState().metadataByDraftKey[DRAFT_KEY]).toBeUndefined();
    taken.release();
  });

  it("puts a failed prompt back and asks mounted inputs to show it", () => {
    const taken = take();
    const requestsBefore =
      useDraftStore.getState().textReplacementRequestByDraftKey[DRAFT_KEY] ?? 0;

    expect(taken.giveBack()).toBeNull();

    expect(draftInput()).toEqual({ text: "fix the login bug", attachments: [IMAGE] });
    expect(useDraftStore.getState().metadataByDraftKey[DRAFT_KEY]).toEqual({ ticket: "T-1" });
    expect(useDraftStore.getState().textReplacementRequestByDraftKey[DRAFT_KEY]).toBe(
      requestsBefore + 1,
    );
    taken.release();
  });

  it("moves a failed prompt to a draft of its own when another screen typed a newer one", () => {
    const taken = take();
    useDraftStore.getState().editDraftText({ draftKey: DRAFT_KEY, text: "write the docs" });
    useDraftStore.getState().patchDraftMetadata({ draftKey: DRAFT_KEY, patch: { ticket: "T-2" } });

    const ownDraftId = taken.giveBack();

    expect(draftInput()).toEqual({ text: "write the docs", attachments: [] });
    expect(useDraftStore.getState().metadataByDraftKey[DRAFT_KEY]).toEqual({ ticket: "T-2" });
    expect(ownDraftId).not.toBeNull();
    const ownDraftKey = buildNewWorkspaceDraftKey(ownDraftId ?? undefined);
    expect(useDraftStore.getState().getDraftInput(ownDraftKey)).toEqual({
      text: "fix the login bug",
      attachments: [IMAGE],
    });
    expect(useDraftStore.getState().metadataByDraftKey[ownDraftKey]).toEqual({ ticket: "T-1" });
    taken.release();
  });

  it("keeps the prompt's images from attachment GC until the creation settles", () => {
    const taken = take();

    expect(collectRetainedAttachmentIds().has("image-1")).toBe(true);
    taken.release();
    expect(collectRetainedAttachmentIds().has("image-1")).toBe(false);
  });
});
