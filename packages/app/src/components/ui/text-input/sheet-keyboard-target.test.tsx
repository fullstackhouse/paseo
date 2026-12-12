// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface KeyboardState {
  target?: number;
}

const sheet = vi.hoisted(() => {
  let state: KeyboardState = {};
  return {
    reset: () => {
      state = {};
    },
    context: {
      animatedKeyboardState: {
        get: () => state,
        set: (update: (previous: KeyboardState) => KeyboardState) => {
          state = update(state);
        },
      },
      textInputNodesRef: { current: new Set<number>() },
    },
    focused: { current: null as { node: number } | null },
    pasteProps: { current: null as Record<string, (event: unknown) => void> | null },
  };
});

const PASTE_NODE = 7;

vi.mock("@gorhom/bottom-sheet", () => ({ useBottomSheetInternal: () => sheet.context }));

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  // Like React Native, it throws on anything that is not a native view.
  findNodeHandle: (input: { node?: number } | null) => {
    if (input && input.node === undefined)
      throw new Error("Argument appears to not be a ReactComponent");
    return input?.node ?? null;
  },
  TextInput: { State: { currentlyFocusedInput: () => sheet.focused.current } },
}));

// Stands in for the paste-capable input, which is not BottomSheetTextInput.
function PasteField({ onFocus }: { onFocus: () => void }) {
  const target = useSheetKeyboardTarget(onFocus);
  sheet.pasteProps.current = { onFocus: target.onFocus, onBlur: target.onBlur } as never;
  return <RegisteredField register={target.register} />;
}

function RegisteredField({ register }: { register: (input: unknown) => void }) {
  React.useLayoutEffect(() => {
    // The paste input hands its ref over as an imperative handle around the native view.
    register({ focus() {}, getNativeRef: () => ({ node: PASTE_NODE }) });
    return () => register(null);
  }, [register]);
  return null;
}

const { useSheetKeyboardTarget } = await import("./sheet-keyboard-target");

beforeEach(() => vi.stubGlobal("React", React));

let mounted: { root: Root; container: HTMLDivElement } | null = null;

afterEach(() => {
  if (mounted) {
    const { root, container } = mounted;
    act(() => root.unmount());
    container.remove();
    mounted = null;
  }
  sheet.reset();
  sheet.context.textInputNodesRef.current.clear();
  sheet.focused.current = null;
});

function mountPasteField(onFocus = vi.fn()) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<PasteField onFocus={onFocus} />));
  mounted = { root, container };
  const props = sheet.pasteProps.current;
  if (!props) throw new Error("paste input did not render");
  return props;
}

const focusEvent = { nativeEvent: { target: PASTE_NODE } };

describe("useSheetKeyboardTarget in a bottom sheet", () => {
  it("names itself the sheet's keyboard target on focus, so the sheet rises above the keyboard", () => {
    const onFocus = vi.fn();
    const field = mountPasteField(onFocus);

    expect(sheet.context.textInputNodesRef.current.has(PASTE_NODE)).toBe(true);
    act(() => field.onFocus(focusEvent));

    expect(sheet.context.animatedKeyboardState.get().target).toBe(PASTE_NODE);
    expect(onFocus).toHaveBeenCalledWith(focusEvent);
  });

  it("clears the target on blur and unmount", () => {
    const field = mountPasteField();
    act(() => field.onFocus(focusEvent));
    act(() => field.onBlur(focusEvent));
    expect(sheet.context.animatedKeyboardState.get().target).toBeUndefined();

    act(() => field.onFocus(focusEvent));
    act(() => mounted?.root.unmount());
    mounted?.container.remove();
    mounted = null;
    expect(sheet.context.animatedKeyboardState.get().target).toBeUndefined();
    expect(sheet.context.textInputNodesRef.current.has(PASTE_NODE)).toBe(false);
  });
});
