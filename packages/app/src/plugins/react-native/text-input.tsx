import { forwardRef, useCallback, type ElementRef } from "react";
import type { TextInputProps } from "react-native";
import { useTranslation } from "react-i18next";
import type { PastedFile } from "@mattermost/react-native-paste-input";

import type { SheetAwareTextInput } from "@/components/ui/text-input/sheet-aware";
import type * as SheetKeyboardTarget from "@/components/ui/text-input/sheet-keyboard-target";
import { useOptionalToast } from "@/contexts/toast-api-context";
import { normalizeNativePastedImages } from "@/composer/native-pasted-image";
import { encodePluginImages, type PluginImage } from "./images";

export interface PluginTextInputProps extends TextInputProps {
  onPasteImages?: (images: PluginImage[]) => void;
}

/** Native: images arrive from the OS paste menu, which only the paste-capable input offers. */
export const TextInput = forwardRef<ElementRef<typeof SheetAwareTextInput>, PluginTextInputProps>(
  function TextInput({ onPasteImages, ...props }, ref) {
    const { t } = useTranslation();
    const toast = useOptionalToast();
    const fail = useCallback(
      (cause: unknown) => {
        console.error("[plugins] Failed to read pasted images:", cause);
        toast?.error(t("composer.errors.pasteImageFailed"));
      },
      [t, toast],
    );
    const receive = useCallback(
      (files: readonly PastedFile[]) => {
        if (files.length === 0 || !onPasteImages) return;
        void Promise.resolve()
          .then(() => encodePluginImages(normalizeNativePastedImages(files)))
          .then((images) => {
            if (images.length > 0) onPasteImages(images);
            return undefined;
          })
          .catch(fail);
      },
      [fail, onPasteImages],
    );
    const handlePaste = useCallback(
      (message: string | null | undefined, files: PastedFile[]) =>
        message ? fail(message) : receive(files),
      [fail, receive],
    );

    // The paste input is not BottomSheetTextInput, so in a sheet it names itself the keyboard target.
    const { useSheetKeyboardTarget } =
      require("../../components/ui/text-input/sheet-keyboard-target") as typeof SheetKeyboardTarget;
    const sheetTarget = useSheetKeyboardTarget(props.onFocus, props.onBlur);
    const { register } = sheetTarget;
    const setPasteRef = useCallback(
      (input: ElementRef<typeof SheetAwareTextInput> | null) => {
        register(input);
        if (typeof ref === "function") ref(input);
        else if (ref) ref.current = input;
      },
      [ref, register],
    );

    if (onPasteImages) {
      const PasteInput = (
        require("@mattermost/react-native-paste-input") as typeof import("@mattermost/react-native-paste-input")
      ).default;
      return (
        <PasteInput
          {...props}
          ref={setPasteRef as never}
          onFocus={sheetTarget.onFocus}
          onBlur={sheetTarget.onBlur}
          onPaste={handlePaste}
        />
      );
    }
    const { SheetAwareTextInput } =
      require("../../components/ui/text-input/sheet-aware") as typeof import("../../components/ui/text-input/sheet-aware");
    return <SheetAwareTextInput {...props} ref={ref} />;
  },
);
