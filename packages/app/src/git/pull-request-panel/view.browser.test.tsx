import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { within } from "@testing-library/dom";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionRegistryProvider } from "@/actions";
import { ToastApiProvider } from "@/contexts/toast-context";
import { createCoreRegistries } from "@/core-actions";
import type { ToastApi } from "@/components/toast-host";
import type { PrPaneActivity, PrPaneData } from "./data";
import { PullRequestPaneView } from "./view";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => vi.stubGlobal("React", React));

const PR = "https://github.com/acme/widgets/pull/42";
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

function comment(overrides: Partial<PrPaneActivity> & { id: string }): PrPaneActivity {
  return {
    provider: "github",
    kind: "comment",
    author: "alice",
    avatarColor: "#8b5cf6",
    body: `Comment ${overrides.id}`,
    age: "1h ago",
    url: `${PR}#issuecomment-${overrides.id}`,
    ...overrides,
  };
}

/** Twenty comments, then a review whose resolved thread holds the target reply. */
function pullRequest(): PrPaneData {
  const thread = { path: "src/a.ts", line: 3, threadId: "PRRT_1", isResolved: true };
  return {
    provider: { id: "github", label: "GitHub" },
    forge: "github",
    number: 42,
    repoOwner: "acme",
    repoName: "widgets",
    title: "Ship the widget",
    state: "open",
    url: PR,
    reviewDecision: "pending",
    awaitingReviewers: [],
    checks: [],
    activity: [
      ...Array.from({ length: 20 }, (_, index) => comment({ id: String(index + 1) })),
      comment({ id: "review", kind: "review", url: `${PR}#pullrequestreview-9`, body: "" }),
      comment({ id: "root", reviewId: "review", url: `${PR}#discussion_r55`, location: thread }),
      comment({
        id: "reply",
        reviewId: "review",
        body: "The linked reply",
        url: `${PR}#discussion_r56`,
        location: thread,
      }),
    ],
  };
}

function mountView(focusUrl: string | undefined) {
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
              <PullRequestPaneView data={pullRequest()} focusUrl={focusUrl} />
            </ToastApiProvider>
          </QueryClientProvider>
        </SafeAreaInsetsContext.Provider>
      </ActionRegistryProvider>,
    ),
  );
  const pane = container.querySelector<HTMLElement>('[data-testid="pr-pane"]');
  if (!pane) throw new Error("The pull request pane did not render");
  return pane;
}

/** Whether a user sees the element: no scroll container clips it out of view. */
function isOnScreen(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + 8, rect.top + rect.height / 2);
  return hit !== null && element.contains(hit);
}

describe("pull request activity focus", () => {
  it("opens the resolved thread holding a linked reply and scrolls it into view", async () => {
    const pane = mountView(`${PR}/files#r56`);

    await expect.poll(() => within(pane).queryByText("The linked reply")).not.toBeNull();
    const reply = within(pane).getByText("The linked reply");
    await expect.poll(() => isOnScreen(reply)).toBe(true);
  });

  it("leaves a resolved thread closed and the pane at the top without a focus", async () => {
    const pane = mountView(undefined);

    await expect.poll(() => within(pane).queryByText("Comment 1")).not.toBeNull();
    expect(within(pane).queryByText("The linked reply")).toBeNull();
  });
});
