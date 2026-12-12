import { useBottomSheetInternal } from "@gorhom/bottom-sheet";
import { useCallback, useRef } from "react";
import { findNodeHandle, TextInput, type BlurEvent, type FocusEvent } from "react-native";

/**
 * Makes an input that is not `BottomSheetTextInput` (the paste-capable input) move the sheet above
 * the keyboard. The sheet ignores the keyboard until a focused input names itself as its target;
 * this does what `BottomSheetTextInput` does on focus, blur and unmount. Pass `register` to the
 * input's ref: React calls it with null on unmount, which releases the target. Outside a sheet it
 * passes the handlers through.
 */
export function useSheetKeyboardTarget(
  onFocus?: (event: FocusEvent) => void,
  onBlur?: (event: BlurEvent) => void,
) {
  const sheet = useBottomSheetInternal(true);
  const nodeRef = useRef<number | null>(null);

  const register = useCallback(
    (input: unknown) => {
      if (!sheet) return;
      // The paste input's ref is an imperative handle; findNodeHandle throws on it, so use its view.
      const handle = input as { getNativeRef?: () => unknown } | null;
      const host = handle?.getNativeRef ? handle.getNativeRef() : handle;
      const node = host ? findNodeHandle(host as TextInput) : null;
      const previous = nodeRef.current;
      if (previous !== null && previous !== node) {
        sheet.textInputNodesRef.current.delete(previous);
        if (sheet.animatedKeyboardState.get().target === previous) {
          sheet.animatedKeyboardState.set((state) => ({ ...state, target: undefined }));
        }
      }
      nodeRef.current = node;
      if (node !== null) sheet.textInputNodesRef.current.add(node);
    },
    [sheet],
  );

  const handleFocus = useCallback(
    (event: FocusEvent) => {
      const target = event.nativeEvent.target;
      sheet?.animatedKeyboardState.set((state) => ({ ...state, target }));
      onFocus?.(event);
    },
    [sheet, onFocus],
  );

  const handleBlur = useCallback(
    (event: BlurEvent) => {
      if (sheet) {
        const focused = findNodeHandle(
          TextInput.State.currentlyFocusedInput() as unknown as TextInput,
        );
        const movesToSheetInput = focused !== null && sheet.textInputNodesRef.current.has(focused);
        const ownsTarget = sheet.animatedKeyboardState.get().target === event.nativeEvent.target;
        if (ownsTarget && !movesToSheetInput) {
          sheet.animatedKeyboardState.set((state) => ({ ...state, target: undefined }));
        }
      }
      onBlur?.(event);
    },
    [sheet, onBlur],
  );

  return { register, onFocus: handleFocus, onBlur: handleBlur };
}
