import { useCallback } from "react";
import type { PluginImage } from "@getpaseo/plugin/client/ui";
import {
  deleteAttachments,
  encodeAttachmentsForSend,
  persistAttachmentFromBlob,
  persistAttachmentFromDataUrl,
  persistAttachmentFromFileUri,
} from "@/attachments/service";
import { pickAndPersistImages } from "@/composer/actions";
import type { PickedImageAttachmentInput } from "@/hooks/image-attachment-picker";

export type { PluginImage };

/**
 * Reads picked or pasted images through the composer's attachment store, which already knows every
 * platform's source (blob, file URI, data URL), then deletes the stored copies: plugins keep the bytes.
 */
export async function encodePluginImages(
  picked: readonly PickedImageAttachmentInput[],
): Promise<PluginImage[]> {
  if (picked.length === 0) return [];
  const stored = await pickAndPersistImages({
    pickImages: async () => [...picked],
    persister: {
      persistFromBlob: persistAttachmentFromBlob,
      persistFromDataUrl: persistAttachmentFromDataUrl,
      persistFromFileUri: persistAttachmentFromFileUri,
    },
  });
  try {
    return (await encodeAttachmentsForSend(stored)) ?? [];
  } finally {
    await deleteAttachments(stored);
  }
}

/** Opens the photo library (native) or a file dialog (desktop, web). Resolves `[]` when cancelled. */
export function useImagePicker(): { pickImages(): Promise<PluginImage[]> } {
  // Lazy: expo-image-picker can't load where plugin bundles are evaluated outside the app (tests).
  const { useImageAttachmentPicker } =
    require("@/hooks/use-image-attachment-picker") as typeof import("@/hooks/use-image-attachment-picker");
  const { pickImages: pick } = useImageAttachmentPicker();
  const pickImages = useCallback(async () => encodePluginImages((await pick()) ?? []), [pick]);
  return { pickImages };
}
