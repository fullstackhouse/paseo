import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ElementRef,
  type Ref,
} from "react";

import { AUTOCOMPLETE_LIST_SELECTOR } from "@/components/ui/autocomplete";
import { isWeb } from "@/constants/platform";
import { isImeComposingKeyboardEvent } from "@/utils/keyboard-ime";
import { usePluginInstallationServerId } from "../installation-provider";
import { AutocompleteMenu, type AutocompleteMenuHandle } from "./autocomplete-menu";
import { TextInput as PasteTextInput } from "./text-input";
import type { PluginTextInputProps } from "./text-input-props";

type Input = ElementRef<typeof PasteTextInput>;
type InputProps = ComponentProps<typeof PasteTextInput>;
type EventOf<Name extends "onKeyPress" | "onSelectionChange" | "onFocus" | "onBlur"> = Parameters<
  NonNullable<InputProps[Name]>
>[0];

function webField(input: Input | null): HTMLTextAreaElement | HTMLInputElement | null {
  if (!isWeb) return null;
  const element: unknown = input;
  return element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement
    ? element
    : null;
}

/** On web, pressing a suggestion moves focus to it; the user has not left the field. */
function movesToSuggestions(event: EventOf<"onBlur">): boolean {
  if (!isWeb) return false;
  const { relatedTarget } = event.nativeEvent as unknown as FocusEvent;
  return (
    relatedTarget instanceof Element && relatedTarget.closest(AUTOCOMPLETE_LIST_SELECTOR) !== null
  );
}

/**
 * The plugin SDK's `TextInput`: the paste-aware field plus the chat composer's suggestions. A
 * function declaration, not `forwardRef`: the plugin runtime reads this export while the import
 * cycle through the installation provider is still loading.
 */
export function TextInput({
  autocompleteAgent,
  ref,
  ...props
}: PluginTextInputProps & { ref?: Ref<Input> }) {
  const { value, onChangeText, onKeyPress, onSelectionChange, onFocus, onBlur } = props;
  const installationServerId = usePluginInstallationServerId();
  const serverId = autocompleteAgent?.hostId ?? installationServerId;
  const fieldRef = useRef<Input | null>(null);
  const menuRef = useRef<AutocompleteMenuHandle>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [active, setActive] = useState(false);
  const text = value ?? "";

  const setRef = useCallback(
    (input: Input | null) => {
      fieldRef.current = input;
      if (typeof ref === "function") ref(input);
      else if (ref) ref.current = input;
    },
    [ref],
  );
  const focusField = useCallback(() => fieldRef.current?.focus(), []);

  const applySuggestion = useCallback(
    (next: string) => {
      // What follows the cursor is unchanged, so it stays that far from the end.
      const position = Math.max(0, next.length - Math.max(0, text.length - cursorIndex));
      pendingCursorRef.current = position;
      setCursorIndex(position);
      onChangeText?.(next);
    },
    [cursorIndex, onChangeText, text.length],
  );
  // A browser moves the cursor to the end when the value is set; native fields keep it in place.
  useLayoutEffect(() => {
    const position = pendingCursorRef.current;
    pendingCursorRef.current = null;
    if (position !== null) webField(fieldRef.current)?.setSelectionRange(position, position);
  }, [text]);

  const handleKeyPress = useCallback(
    (event: EventOf<"onKeyPress">) => {
      const field = webField(fieldRef.current);
      const handled =
        field !== null &&
        !isImeComposingKeyboardEvent(event.nativeEvent as unknown as KeyboardEvent) &&
        menuRef.current?.onKeyPress({
          key: event.nativeEvent.key,
          preventDefault: () => event.preventDefault(),
          input: {
            text: field.value,
            selection: {
              start: field.selectionStart ?? field.value.length,
              end: field.selectionEnd ?? field.value.length,
            },
          },
        });
      if (!handled) onKeyPress?.(event);
    },
    [onKeyPress],
  );
  const handleSelectionChange = useCallback(
    (event: EventOf<"onSelectionChange">) => {
      setCursorIndex(event.nativeEvent.selection.start);
      onSelectionChange?.(event);
    },
    [onSelectionChange],
  );
  const handleFocus = useCallback(
    (event: EventOf<"onFocus">) => {
      setActive(true);
      onFocus?.(event);
    },
    [onFocus],
  );
  const handleBlur = useCallback(
    (event: EventOf<"onBlur">) => {
      if (!movesToSuggestions(event)) setActive(false);
      onBlur?.(event);
    },
    [onBlur],
  );

  // One tree either way: a field that gains or loses its agent keeps its focus.
  return (
    <>
      {autocompleteAgent && serverId ? (
        <AutocompleteMenu
          ref={menuRef}
          serverId={serverId}
          agentId={autocompleteAgent.agentId}
          text={text}
          cursorIndex={cursorIndex}
          active={active}
          onChangeText={applySuggestion}
          focusField={focusField}
        />
      ) : null}
      <PasteTextInput
        {...props}
        ref={setRef}
        onKeyPress={handleKeyPress}
        onSelectionChange={handleSelectionChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
      />
    </>
  );
}
