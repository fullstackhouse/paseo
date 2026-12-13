import { forwardRef, useCallback, useEffect, useRef, useState, type ElementRef } from "react";
import { useTranslation } from "react-i18next";

import { SheetAwareTextInput } from "@/components/ui/text-input/sheet-aware";
import { useOptionalToast } from "@/contexts/toast-api-context";
import { collectImageFilesFromClipboardData } from "@/utils/image-attachments-from-files";
import { encodePluginImages } from "./images";
import type { PluginTextInputProps } from "./text-input-props";

type Input = ElementRef<typeof SheetAwareTextInput>;

/** Web (native lives in text-input.native.tsx): a paste holding images hands them over and keeps the paste's text out of the field. */
export const TextInput = forwardRef<Input, PluginTextInputProps>(function TextInput(
  { onPasteImages, ...props },
  ref,
) {
  const { t } = useTranslation();
  const toast = useOptionalToast();
  const [element, setElement] = useState<HTMLElement | null>(null);
  const onPasteImagesRef = useRef(onPasteImages);
  onPasteImagesRef.current = onPasteImages;
  const hasPasteHandler = onPasteImages !== undefined;

  const setRef = useCallback(
    (input: Input | null) => {
      if (typeof ref === "function") ref(input);
      else if (ref) ref.current = input;
      setElement(input instanceof HTMLElement ? input : null);
    },
    [ref],
  );

  useEffect(() => {
    if (!element || !hasPasteHandler) return;
    let disposed = false;
    const handlePaste = (event: ClipboardEvent) => {
      const files = collectImageFilesFromClipboardData(event.clipboardData);
      if (files.length === 0) return;
      event.preventDefault();
      encodePluginImages(
        files.map(({ file, mimeType }) => ({
          source: { kind: "blob" as const, blob: file },
          mimeType,
          fileName: file.name,
        })),
      )
        .then((images) => {
          if (!disposed && images.length > 0) onPasteImagesRef.current?.(images);
          return undefined;
        })
        .catch((error) => {
          console.error("[plugins] Failed to read pasted images:", error);
          toast?.error(t("composer.errors.pasteImageFailed"));
        });
    };
    element.addEventListener("paste", handlePaste);
    return () => {
      disposed = true;
      element.removeEventListener("paste", handlePaste);
    };
  }, [element, hasPasteHandler, t, toast]);

  return <SheetAwareTextInput {...props} ref={setRef} />;
});
