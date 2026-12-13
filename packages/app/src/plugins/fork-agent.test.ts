import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { type Agent, type DaemonServerInfo, useSessionStore } from "@/stores/session-store";
import { useWorkspaceDraftSubmissionStore } from "@/stores/workspace-draft-submission-store";
import { forkPluginAgentInNewWorkspace } from "./fork-agent";

const push = vi.hoisted(() => vi.fn());
vi.mock("expo-router", () => ({ router: { push }, useRouter: () => ({ push }) }));

const agent = {
  id: "agent-1",
  provider: "claude",
  cwd: "/code/widgets",
  workspaceId: "ws-1",
  currentModeId: "default",
  model: "opus",
  thinkingOptionId: null,
  runtimeInfo: { provider: "claude", sessionId: null, model: "claude-opus-5-5" },
  options: {},
  projectPlacement: null,
  status: "idle",
  turn: { phase: "idle", cancellationRequestId: null },
  pendingPermissions: [],
  requiresAttention: false,
  attentionReason: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  lastActivityAt: new Date(0),
};

const client = {
  buildAgentForkContext: vi.fn(async () => ({
    attachment: {
      type: "text",
      mimeType: "text/plain",
      contextKind: "chat_history",
      text: "history",
    },
    boundaryMessageId: null,
    boundaryCursor: null,
    itemCount: 1,
  })),
};

function setHost(session: { client?: unknown; forks?: boolean; agents?: unknown[] } | null) {
  const store = useSessionStore.getState();
  store.clearSession("work-box");
  if (!session) return;
  store.initializeSession("work-box", (session.client ?? null) as DaemonClient);
  store.updateSessionServerInfo("work-box", {
    features: { agentForkContext: session.forks ?? true },
  } as DaemonServerInfo);
  store.setAgents(
    "work-box",
    new Map((session.agents ?? []).map((entry) => [(entry as Agent).id, entry as Agent])),
  );
}

const input = { serverId: "work-box", agentId: "agent-1", prompt: "Take over A13" };

describe("forkPluginAgentInNewWorkspace", () => {
  beforeEach(() => {
    push.mockReset();
    useWorkspaceDraftSubmissionStore.setState({ setupByDraftId: {} });
  });

  it("rejects when the agent's host isn't connected", async () => {
    setHost(null);
    await expect(forkPluginAgentInNewWorkspace(input)).rejects.toThrow();
    expect(push).not.toHaveBeenCalled();
  });

  it("rejects when the host can't fork", async () => {
    setHost({ client, forks: false, agents: [agent] });
    await expect(forkPluginAgentInNewWorkspace(input)).rejects.toThrow();
    expect(push).not.toHaveBeenCalled();
  });

  it("rejects an agent the host doesn't know", async () => {
    setHost({ client, agents: [] });
    await expect(forkPluginAgentInNewWorkspace(input)).rejects.toThrow();
    expect(push).not.toHaveBeenCalled();
  });

  it("opens New workspace for the agent and reports the started agent to the plugin", async () => {
    setHost({ client, agents: [agent] });
    const onStarted = vi.fn();
    await forkPluginAgentInNewWorkspace({ ...input, onStarted });
    const route = String(push.mock.calls[0]?.[0]);
    expect(route).toContain("serverId=work-box");
    const draftId = new URLSearchParams(route.split("?")[1]).get("draftId") ?? "";
    const setup = useWorkspaceDraftSubmissionStore.getState().setupByDraftId[draftId];
    expect(setup?.forkSource).toMatchObject({
      serverId: "work-box",
      agentId: "agent-1",
      workspaceId: "ws-1",
    });
    setup?.onAgentStarted?.({ serverId: "macbook", workspaceId: "ws-9", agentId: "agent-9" });
    expect(onStarted).toHaveBeenCalledWith({
      serverId: "macbook",
      workspaceId: "ws-9",
      agentId: "agent-9",
    });
  });
});
