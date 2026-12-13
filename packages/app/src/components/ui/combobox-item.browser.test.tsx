import { cleanup, fireEvent, render } from "@testing-library/react";
import { useMemo } from "react";
import { Pressable, Text } from "react-native";
import { afterEach, expect, it, vi } from "vitest";
import { ComboboxItem } from "./combobox";

afterEach(cleanup);

function HostRow({ onRowPress, onActionPress }: { onRowPress(): void; onActionPress(): void }) {
  const settingsButton = useMemo(
    () => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open Host A settings"
        onPress={onActionPress}
      >
        <Text>gear</Text>
      </Pressable>
    ),
    [onActionPress],
  );
  return <ComboboxItem label="Host A" onPress={onRowPress} trailingAction={settingsButton} />;
}

it("puts a trailing action beside the row's button, not inside it", () => {
  const onRowPress = vi.fn();
  const onActionPress = vi.fn();
  const { getByRole, container } = render(
    <HostRow onRowPress={onRowPress} onActionPress={onActionPress} />,
  );

  const row = getByRole("button", { name: "Host A" });
  const action = getByRole("button", { name: "Open Host A settings" });
  expect(row.contains(action)).toBe(false);
  expect(container.querySelector("button button, [role=button] [role=button]")).toBeNull();

  fireEvent.click(action);
  expect(onActionPress).toHaveBeenCalledTimes(1);
  expect(onRowPress).not.toHaveBeenCalled();

  fireEvent.click(row);
  expect(onRowPress).toHaveBeenCalledTimes(1);
});
