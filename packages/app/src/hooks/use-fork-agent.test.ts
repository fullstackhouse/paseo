import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDraftWorkspaceAttachmentScopeKey,
  useWorkspaceAttachmentsStore,
} from "@/attachments/workspace-attachments-store";
import { buildNewWorkspaceDraftKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { useWorkspaceDraftSubmissionStore } from "@/stores/workspace-draft-submission-store";
import { type ForkAgentSource, prepareForkInNewWorkspace } from "./use-fork-agent";

vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const agent: ForkAgentSource = {
  provider: "claude",
  cwd: "/code/widgets",
  currentModeId: "default",
  model: "opus",
  thinkingOptionId: null,
  runtimeInfo: { provider: "claude", sessionId: null, model: "claude-opus-5-5" },
  options: {},
  projectPlacement: null,
} as unknown as ForkAgentSource;

const client = {
  buildAgentForkContext: vi.fn(async () => ({
    attachment: {
      type: "text",
      mimeType: "text/plain",
      contextKind: "chat_history",
      title: "Chat history",
      text: "user: QA #3325",
    },
    boundaryMessageId: "m-1",
    boundaryCursor: null,
    itemCount: 1,
  })),
} as unknown as DaemonClient;

function draftIdOf(route: string): string {
  return new URLSearchParams(route.split("?")[1] ?? "").get("draftId") ?? "";
}

async function fork(input: Partial<Parameters<typeof prepareForkInNewWorkspace>[0]> = {}) {
  return prepareForkInNewWorkspace({
    serverId: "work-box",
    client,
    agentId: "agent-1",
    agent,
    workspaceId: "ws-1",
    missingAttachmentMessage: "Fork failed",
    ...input,
  });
}

describe("prepareForkInNewWorkspace", () => {
  beforeEach(() => {
    useWorkspaceDraftSubmissionStore.setState({ setupByDraftId: {} });
  });

  it("opens New workspace with the agent's chat history attached", async () => {
    const draftId = draftIdOf(await fork());
    const attachments =
      useWorkspaceAttachmentsStore.getState().attachmentsByScope[
        buildDraftWorkspaceAttachmentScopeKey(draftId)
      ];
    expect(attachments).toMatchObject([
      { kind: "chat_history", source: { serverId: "work-box", agentId: "agent-1" } },
    ]);
  });

  it("puts the prompt in the composer under the history", async () => {
    const draftId = draftIdOf(await fork({ prompt: "Take over A13" }));
    expect(useDraftStore.getState().drafts[buildNewWorkspaceDraftKey(draftId)]?.input.text).toBe(
      "Take over A13",
    );
  });

  it("leaves the composer empty without a prompt", async () => {
    const draftId = draftIdOf(await fork());
    expect(useDraftStore.getState().drafts[buildNewWorkspaceDraftKey(draftId)]).toBeUndefined();
  });

  it("keeps the fork source and the started callback on the draft's setup", async () => {
    const onAgentStarted = vi.fn();
    const draftId = draftIdOf(await fork({ onAgentStarted }));
    const setup = useWorkspaceDraftSubmissionStore.getState().setupByDraftId[draftId];
    expect(setup?.forkSource).toEqual({
      serverId: "work-box",
      agentId: "agent-1",
      workspaceId: "ws-1",
      cwd: "/code/widgets",
      provider: "claude",
      model: "claude-opus-5-5",
    });
    setup?.onAgentStarted?.({ serverId: "macbook", workspaceId: "ws-9", agentId: "agent-9" });
    expect(onAgentStarted).toHaveBeenCalledWith({
      serverId: "macbook",
      workspaceId: "ws-9",
      agentId: "agent-9",
    });
  });
});
