import { QueryClientProvider } from "@tanstack/react-query";
import { useImperativeHandle, type Ref } from "react";
import { StyleSheet } from "react-native";

import { AutocompletePopover } from "@/components/ui/autocomplete-popover";
import { queryClient } from "@/data/query-client";
import { useAgentAutocomplete } from "@/hooks/use-agent-autocomplete";

type Autocomplete = ReturnType<typeof useAgentAutocomplete>;

export interface AutocompleteMenuHandle {
  /** Whether the open list used the key. */
  onKeyPress: Autocomplete["onKeyPress"];
}

export interface AutocompleteMenuProps {
  serverId: string;
  agentId: string;
  text: string;
  cursorIndex: number;
  /** Whether the user is in the field; the list closes when they leave it. */
  active: boolean;
  onChangeText(text: string): void;
  focusField(): void;
  ref: Ref<AutocompleteMenuHandle>;
}

/** The chat composer's suggestions for a plugin's own field, over the field's parent view. */
export function AutocompleteMenu(props: AutocompleteMenuProps) {
  // Plugin surfaces have their own query cache; the composer's queries live in the host's.
  return (
    <QueryClientProvider client={queryClient}>
      <Menu {...props} />
    </QueryClientProvider>
  );
}

function Menu({
  serverId,
  agentId,
  text,
  cursorIndex,
  active,
  onChangeText,
  focusField,
  ref,
}: AutocompleteMenuProps) {
  const { isVisible, options, selectedIndex, status, onSelectOption, onKeyPress } =
    useAgentAutocomplete({
      userInput: text,
      cursorIndex: Math.min(cursorIndex, text.length),
      setUserInput: onChangeText,
      serverId,
      agentId,
      quoted: true,
      onAutocompleteApplied: focusField,
    });
  const visible = active && isVisible;
  useImperativeHandle(ref, () => ({ onKeyPress: (event) => visible && onKeyPress(event) }), [
    onKeyPress,
    visible,
  ]);
  return (
    <AutocompletePopover
      visible={visible}
      anchorStyle={styles.anchor}
      options={options}
      selectedIndex={selectedIndex}
      onSelect={onSelectOption}
      status={status}
    >
      {null}
    </AutocompletePopover>
  );
}

const styles = StyleSheet.create({
  // Fills the field's parent instead of wrapping the field, whose layout belongs to the plugin.
  anchor: { ...StyleSheet.absoluteFill, pointerEvents: "none" },
});
