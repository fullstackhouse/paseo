import { useCallback, useRef } from "react";
import type { NativeSyntheticEvent, TextInputKeyPressEventData } from "react-native";
import type { PluginSendKeys, PluginSendShortcut } from "@getpaseo/plugin/client";
import { resolveMessageInputEnterAction } from "@/composer/input/state";
import { isWeb } from "@/constants/platform";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAppSettings } from "@/hooks/use-settings";
import { isImeComposingKeyboardEvent } from "@/utils/keyboard-ime";

type WebKeyPressEvent = NativeSyntheticEvent<
  TextInputKeyPressEventData & {
    metaKey?: boolean;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
  }
>;

/**
 * Whether a key press in a plugin text box sends, by the same rule as the agent composer with no
 * turn running: Shift+Enter and IME composition never send, and with `mod-enter` plain Enter
 * stays a newline.
 */
export function isPluginSendKeyPress(
  shortcut: PluginSendShortcut | null,
  key: WebKeyPressEvent["nativeEvent"],
): boolean {
  if (shortcut === null || key.key !== "Enter" || isImeComposingKeyboardEvent(key)) return false;
  const action = resolveMessageInputEnterAction({
    submitOnEnter: true,
    sendShortcut: shortcut,
    shiftKey: key.shiftKey ?? false,
    metaKey: key.metaKey ?? false,
    ctrlKey: key.ctrlKey ?? false,
    isAgentRunning: false,
    onQueue: undefined,
  });
  return action !== null;
}

export function usePluginSendKeys(
  onSend: () => void,
  options?: { disabled?: boolean },
): PluginSendKeys {
  const { settings } = useAppSettings();
  const isCompact = useIsCompactFormFactor();
  const shortcut: PluginSendShortcut | null = isWeb && !isCompact ? settings.sendShortcut : null;
  const disabled = options?.disabled ?? false;
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const onKeyPress = useCallback(
    (event: WebKeyPressEvent) => {
      if (disabled || !isPluginSendKeyPress(shortcut, event.nativeEvent)) return;
      event.preventDefault();
      onSendRef.current();
    },
    [disabled, shortcut],
  );
  return { shortcut, onKeyPress };
}
