import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Text } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { ActionRegistryProvider, createActionRegistry, createActionScopeStore } from "@/actions";
import type { ToastApi } from "@/components/toast-host";
import { ToastApiProvider } from "@/contexts/toast-context";
import { Link } from "./link";

const setStringAsync = vi.hoisted(() => vi.fn(async (_text: string) => true));
vi.mock("expo-clipboard", () => ({ setStringAsync }));

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => vi.stubGlobal("React", React));

const mounted: { root: Root; container: HTMLDivElement }[] = [];

const toast: ToastApi = { show: vi.fn(() => () => {}), copied: vi.fn(), error: vi.fn() };

function mount(node: ReactNode): void {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const scopes = createActionScopeStore();
  act(() =>
    root.render(
      <ActionRegistryProvider actions={createActionRegistry({ scopes })} scopes={scopes}>
        <ToastApiProvider api={toast}>{node}</ToastApiProvider>
      </ActionRegistryProvider>,
    ),
  );
  mounted.push({ root, container });
}

afterEach(() => {
  for (const entry of mounted.splice(0)) {
    act(() => entry.root.unmount());
    entry.container.remove();
  }
  vi.clearAllMocks();
});

const URL = "https://example.test/oauth?code=1";

describe("plugin Link", () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  it("runs its onPress on a tap", async () => {
    const onPress = vi.fn();
    mount(
      <Link url={URL} onPress={onPress} testID="link">
        <Text>Authorize</Text>
      </Link>,
    );
    await page.getByTestId("link").click();
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="markdown-link-menu"]')).toBeNull();
  });

  it("opens the link menu on right click, and Copy link copies the URL", async () => {
    const onPress = vi.fn();
    mount(
      <Link url={URL} onPress={onPress} testID="link">
        <Text>Authorize</Text>
      </Link>,
    );
    await page.getByTestId("link").click({ button: "right" });
    const menu = page.getByTestId("markdown-link-menu");
    await expect.element(menu).toBeVisible();
    await expect.element(page.getByTestId("markdown-link-menu-open")).toBeVisible();
    await userEvent.click(page.getByTestId("markdown-link-menu-copy"));
    expect(setStringAsync).toHaveBeenCalledWith(URL);
    await vi.waitFor(() => expect(toast.copied).toHaveBeenCalled());
    expect(onPress).not.toHaveBeenCalled();
  });
});
