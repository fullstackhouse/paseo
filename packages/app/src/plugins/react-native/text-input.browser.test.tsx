import { PortalProvider } from "@gorhom/portal";
import React, { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { sessionAgentCommandsQueryKey } from "@/agent-commands/cache";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { FloatingPanelPortalHost } from "@/components/ui/floating-panel-portal";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { queryClient } from "@/data/query-client";
import { KeyboardRoot } from "@/keyboard";
import { KeyboardShiftProvider } from "@/keyboard/shift";
import { ViewportProvider } from "@/shell-layout/viewport-provider";
import { TextInput as SdkTextInput } from "./autocomplete-text-input";
import type { PluginImage } from "./images";
import { TextInput } from "./text-input";

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => vi.stubGlobal("React", React));

let mounted: { root: Root; container: HTMLDivElement } | null = null;

afterEach(() => {
  if (!mounted) return;
  const { root, container } = mounted;
  act(() => root.unmount());
  container.remove();
  mounted = null;
});

function mountField(onPasteImages?: (images: PluginImage[]) => void): HTMLTextAreaElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<TextInput multiline testID="field" onPasteImages={onPasteImages} />));
  mounted = { root, container };
  const field = container.querySelector("textarea");
  if (!field) throw new Error("field did not render");
  return field;
}

function paste(field: HTMLElement, items: { file?: File; text?: string }): ClipboardEvent {
  const data = new DataTransfer();
  if (items.file) data.items.add(items.file);
  if (items.text) data.setData("text/plain", items.text);
  const event = new ClipboardEvent("paste", {
    clipboardData: data,
    cancelable: true,
    bubbles: true,
  });
  field.dispatchEvent(event);
  return event;
}

// 1×1 transparent PNG.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function pngFile(): File {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (character) => character.charCodeAt(0));
  return new File([bytes], "shot.png", { type: "image/png" });
}

describe("plugin TextInput on web", () => {
  it("hands a pasted image to onPasteImages as base64 and keeps the paste out of the field", async () => {
    const onPasteImages = vi.fn();
    const field = mountField(onPasteImages);

    const event = paste(field, { file: pngFile() });

    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(onPasteImages).toHaveBeenCalledTimes(1));
    expect(onPasteImages).toHaveBeenCalledWith([{ data: PNG_BASE64, mimeType: "image/png" }]);
  });

  it("leaves a text paste to the field", () => {
    const onPasteImages = vi.fn();
    const field = mountField(onPasteImages);

    const event = paste(field, { text: "hello" });

    expect(event.defaultPrevented).toBe(false);
    expect(onPasteImages).not.toHaveBeenCalled();
  });

  it("leaves an image paste alone without a handler", () => {
    const field = mountField();

    const event = paste(field, { file: pngFile() });

    expect(event.defaultPrevented).toBe(false);
  });
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const SCREEN = { width: 390, height: 600, justifyContent: "flex-end" as const };
const FIELD = { height: 60 };
const AGENT = { agentId: "agent-1", hostId: "host-1" };
const COMMANDS = [
  { name: "compact", description: "Compact", argumentHint: "", kind: "command" },
  { name: "deliver", description: "Deliver the work", argumentHint: "", kind: "skill" },
  { name: "review", description: "Review the diff", argumentHint: "", kind: "skill" },
];
const MODAL_HEADER = { title: "Reply" };
const MODAL_SPACER = { height: 160 };
const onKeyPress = vi.fn();
const onClose = vi.fn();

function Reply({ agent, initial }: { agent?: typeof AGENT; initial: string }) {
  const [text, setText] = useState(initial);
  return (
    <View>
      <SdkTextInput
        multiline
        style={FIELD}
        value={text}
        onChangeText={setText}
        onKeyPress={onKeyPress}
        autocompleteAgent={agent}
      />
    </View>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <KeyboardProvider>
        <KeyboardShiftProvider>
          <PortalProvider>
            <View style={SCREEN}>
              {children}
              <FloatingPanelPortalHost />
            </View>
          </PortalProvider>
        </KeyboardShiftProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

function ModalProviders({ children }: { children: ReactNode }) {
  return (
    <ViewportProvider>
      <CoreRegistriesProvider>
        <KeyboardRoot>
          <Screen>{children}</Screen>
        </KeyboardRoot>
      </CoreRegistriesProvider>
    </ViewportProvider>
  );
}

function ReplyInDialog() {
  return (
    <AdaptiveModalSheet visible header={MODAL_HEADER} onClose={onClose} contextBridge={null}>
      <View style={MODAL_SPACER} />
      <Reply agent={AGENT} initial="" />
    </AdaptiveModalSheet>
  );
}

describe("plugin TextInput with autocompleteAgent", () => {
  function mountNode(node: ReactNode) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(node));
    mounted = { root, container };
  }

  function mountReply(input: { agent?: typeof AGENT; initial?: string } = {}) {
    mountNode(
      <Screen>
        <Reply agent={input.agent} initial={input.initial ?? ""} />
      </Screen>,
    );
    const field = document.querySelector("textarea");
    if (!field) throw new Error("field did not render");
    return field;
  }

  const option = (name: string) => document.querySelector<HTMLElement>(`[aria-label^="/${name},"]`);

  beforeEach(() => {
    onKeyPress.mockClear();
    queryClient.setQueryData(
      sessionAgentCommandsQueryKey({ serverId: AGENT.hostId, agentId: AGENT.agentId }),
      COMMANDS,
    );
  });
  afterEach(() => queryClient.clear());

  it("offers the agent's skills, and no commands, for a leading slash", async () => {
    const field = mountReply({ agent: AGENT });
    await userEvent.click(field);
    await userEvent.keyboard("/");

    await vi.waitFor(() => expect(option("deliver")).not.toBeNull());
    expect(option("review")).not.toBeNull();
    expect(option("compact")).toBeNull();
    expect(document.querySelector('[aria-label^="/clear"]')).toBeNull();
  });

  it("picks with Enter, keeping the key from the plugin, which would send the reply", async () => {
    const field = mountReply({ agent: AGENT });
    await userEvent.click(field);
    await userEvent.keyboard("/del");
    await vi.waitFor(() => expect(option("deliver")).not.toBeNull());
    onKeyPress.mockClear();

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(field.value).toBe("/deliver "));
    expect(onKeyPress).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(option("deliver")).toBeNull());

    await userEvent.keyboard("{Enter}");
    expect(onKeyPress).toHaveBeenCalledTimes(1);
  });

  it("completes in the middle of the text and leaves the cursor after the skill", async () => {
    const field = mountReply({ agent: AGENT, initial: "Yes, run  then merge" });
    await userEvent.click(field);
    field.setSelectionRange(9, 9);
    await userEvent.keyboard("/rev");
    await vi.waitFor(() => expect(option("review")).not.toBeNull());

    await userEvent.keyboard("{Tab}");
    await vi.waitFor(() => expect(field.value).toBe("Yes, run /review then merge"));
    expect(field.selectionStart).toBe("Yes, run /review".length);
  });

  it("picks with a click and returns focus to the field", async () => {
    const field = mountReply({ agent: AGENT });
    await userEvent.click(field);
    await userEvent.keyboard("/");
    await vi.waitFor(() => expect(option("review")).not.toBeNull());

    await userEvent.click(option("review")!);
    await vi.waitFor(() => expect(field.value).toBe("/review "));
    expect(document.activeElement).toBe(field);
  });

  // The bottom sheet case is in e2e/browser/plugin-modal-body.spec.ts: Gorhom is a stub here.
  it("draws the list above the dialog the field is in", async () => {
    mountNode(
      <ModalProviders>
        <ReplyInDialog />
      </ModalProviders>,
    );
    const field = await vi.waitFor(() => {
      const found = document.querySelector("textarea");
      if (!found) throw new Error("field did not render");
      return found;
    });
    await userEvent.click(field);
    await userEvent.keyboard("/");
    await vi.waitFor(() => expect(option("review")).not.toBeNull());

    // A covered row never receives the click.
    await userEvent.click(option("review")!, { timeout: 3_000 });
    await vi.waitFor(() => expect(field.value).toBe("/review "));
  });

  it("closes the list when the user leaves the field", async () => {
    const field = mountReply({ agent: AGENT });
    await userEvent.click(field);
    await userEvent.keyboard("/");
    await vi.waitFor(() => expect(option("review")).not.toBeNull());

    act(() => field.blur());
    await vi.waitFor(() => expect(option("review")).toBeNull());
  });

  it("suggests nothing without an agent", async () => {
    const field = mountReply();
    await userEvent.click(field);
    await userEvent.keyboard("/");
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(field.value).toBe("/");
    expect(option("review")).toBeNull();
  });
});
