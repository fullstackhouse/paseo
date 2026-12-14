import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { within } from "@testing-library/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PullRequestPanelActivity, PullRequestPanelData } from "@getpaseo/plugin/client/ui";
import { ActionRegistryProvider } from "@/actions";
import * as SheetScope from "@/components/ui/bottom-sheet-scope";
import * as HostScrollView from "@/components/ui/scroll-view";
import { ToastApiProvider } from "@/contexts/toast-context";
import { createCoreRegistries } from "@/core-actions";
import type { ToastApi } from "@/components/toast-host";
import { PullRequestPanel } from "./pull-request";
import { ScrollView } from "./scroll-view";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// App sources compile against the classic JSX runtime, which expects React on the global. The plugin
// ScrollView loads its host modules with Metro's `require` at render time.
const HOST_MODULES: Record<string, unknown> = {
  "../../components/ui/scroll-view": HostScrollView,
  "../../components/ui/bottom-sheet-scope": SheetScope,
};
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("require", (id: string) => HOST_MODULES[id]);
});

const PR = "https://github.com/acme/widgets/pull/42";
/** Opaque, so a comment scrolled under the tab bar counts as covered. */
const TABS_STYLE = { backgroundColor: "white" };
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const silentToasts: ToastApi = { show: () => () => {}, copied: () => {}, error: () => {} };

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function comment(index: number, overrides: Partial<PullRequestPanelActivity> = {}) {
  return {
    id: `c${index}`,
    kind: "comment" as const,
    author: "alice",
    body: `Comment ${index}`,
    url: `${PR}#issuecomment-${index}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    ...overrides,
  };
}

const data: PullRequestPanelData = {
  forge: "github",
  number: 42,
  title: "Ship the widget",
  url: PR,
  state: "open",
  checks: [],
  activity: [
    ...Array.from({ length: 30 }, (_, index) => comment(index + 1)),
    comment(31, { body: "The linked comment", url: `${PR}#issuecomment-7663176150` }),
  ],
};

/** A plugin screen like Inbox's review: a title, a sticky tab bar, then the panel in the page's scroll. */
function mountScreen(focusUrl: string) {
  container = document.createElement("div");
  container.style.height = "400px";
  container.style.width = "600px";
  container.style.display = "flex";
  container.style.flexDirection = "column";
  document.body.appendChild(container);
  root = createRoot(container);
  const core = createCoreRegistries();
  act(() =>
    root?.render(
      <ActionRegistryProvider actions={core.actions} scopes={core.scopes}>
        <SafeAreaInsetsContext.Provider value={NO_INSETS}>
          <QueryClientProvider client={new QueryClient()}>
            <ToastApiProvider api={silentToasts}>
              <ScrollView stickyHeaderIndices={[1]}>
                <Text>Screen title</Text>
                <View testID="tabs" style={TABS_STYLE}>
                  <Text>Tabs</Text>
                </View>
                <PullRequestPanel
                  data={data}
                  scrollable={false}
                  showHeader={false}
                  focusUrl={focusUrl}
                />
              </ScrollView>
            </ToastApiProvider>
          </QueryClientProvider>
        </SafeAreaInsetsContext.Provider>
      </ActionRegistryProvider>,
    ),
  );
  return container;
}

/** Whether a user sees the element: nothing covers it and no scroll container clips it. */
function isOnScreen(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + 8, rect.top + rect.height / 2);
  return hit !== null && element.contains(hit);
}

describe("plugin pull request panel focus", () => {
  it("scrolls a plugin's sticky-header scroll view to the linked comment", async () => {
    const screen = mountScreen(`${PR}#issuecomment-7663176150`);

    const linked = await within(screen).findByText("The linked comment");
    await expect.poll(() => isOnScreen(linked)).toBe(true);
    // The tab bar is still the scroll view's second child, so it sticks to the top.
    const tabs = within(screen).getByTestId("tabs");
    expect(Math.round(tabs.getBoundingClientRect().top)).toBe(
      Math.round(screen.getBoundingClientRect().top),
    );
  });
});
