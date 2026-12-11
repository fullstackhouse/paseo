// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToastApi } from "@/components/toast-host";
import { WorkspaceMarkdownLinks } from "@/components/markdown/workspace-links";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { seedSessionWorkspaces } from "@/test/seed-session";
import { Markdown } from "./markdown";

const navigateToWorkspace = vi.hoisted(() => vi.fn());
vi.mock("@/stores/navigation-active-workspace-store", () => ({ navigateToWorkspace }));

// The engine is native/WASM; a button that presses its text as an inline-code path stands in for it.
vi.mock("@/components/markdown/renderer", async () => {
  const { useAssistantFileLinkActions } = await import("@/assistant-file-links/use-file-link");
  const { useCallback } = await import("react");
  return {
    MarkdownRenderer({ text }: { text: string }) {
      const actions = useAssistantFileLinkActions();
      const press = useCallback(
        () => actions.open({ href: text, text, sourceType: "inline-code" }, "preferred"),
        [actions, text],
      );
      return (
        <button type="button" onClick={press}>
          {text}
        </button>
      );
    },
  };
});

const SERVER_ID = "plugin-markdown-host";
const WORKSPACE_ID = "ws-asks";
const ROOT = "/repo/app";
const ASK_WORKSPACE = { serverId: SERVER_ID, workspaceId: WORKSPACE_ID };
const toast: ToastApi = { show: () => () => {}, copied() {}, error() {} };

const workspace: WorkspaceDescriptor = {
  createdAt: null,
  lastUserMessageAt: null,
  id: WORKSPACE_ID,
  projectId: "project",
  projectDisplayName: "Project",
  projectRootPath: ROOT,
  workspaceDirectory: ROOT,
  projectKind: "git",
  workspaceKind: "local_checkout",
  name: "main",
  status: "done",
  statusEnteredAt: null,
  archivingAt: null,
  diffStat: null,
  scripts: [],
};

function renderMarkdown(path: string, node: (markdown: ReactNode) => ReactNode = (m) => m) {
  const markdown = <Markdown workspace={ASK_WORKSPACE}>{path}</Markdown>;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastApiProvider api={toast}>{node(markdown)}</ToastApiProvider>
    </QueryClientProvider>,
  );
  act(() => fireEvent.click(screen.getByRole("button", { name: path })));
}

describe("plugin Markdown with a workspace", () => {
  beforeEach(() => {
    navigateToWorkspace.mockClear();
    useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
    seedSessionWorkspaces(SERVER_ID, new Map([[WORKSPACE_ID, workspace]]));
  });

  afterEach(() => {
    cleanup();
    useSessionStore.getState().clearSession(SERVER_ID);
  });

  it("opens a path in that workspace's file tab off any workspace screen", async () => {
    renderMarkdown("/tmp/mockups/index.html");
    await vi.waitFor(() =>
      expect(navigateToWorkspace).toHaveBeenCalledWith({
        serverId: SERVER_ID,
        workspaceId: WORKSPACE_ID,
        target: { kind: "file", path: "/tmp/mockups/index.html" },
      }),
    );
  });

  it("opens through another workspace's screen in its own workspace", async () => {
    const openOnScreen = vi.fn();
    renderMarkdown("/tmp/mockups/index.html", (markdown) => (
      <WorkspaceMarkdownLinks
        workspaceDescriptor={null}
        serverId={SERVER_ID}
        workspaceRoot="/repo/other"
        onOpenWorkspaceFile={openOnScreen}
      >
        {markdown}
      </WorkspaceMarkdownLinks>
    ));
    await vi.waitFor(() => expect(navigateToWorkspace).toHaveBeenCalledOnce());
    expect(openOnScreen).not.toHaveBeenCalled();
  });

  it("keeps the opener of the workspace on screen when it is the same workspace", async () => {
    const openOnScreen = vi.fn();
    renderMarkdown("/tmp/mockups/index.html", (markdown) => (
      <WorkspaceMarkdownLinks
        workspaceDescriptor={workspace}
        serverId={SERVER_ID}
        workspaceRoot={ROOT}
        onOpenWorkspaceFile={openOnScreen}
      >
        {markdown}
      </WorkspaceMarkdownLinks>
    ));
    await vi.waitFor(() =>
      expect(openOnScreen).toHaveBeenCalledWith(
        expect.objectContaining({ path: "/tmp/mockups/index.html" }),
        "preferred",
      ),
    );
    expect(navigateToWorkspace).not.toHaveBeenCalled();
  });
});
