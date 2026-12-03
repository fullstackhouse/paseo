import {
  DaemonConnectionError,
  type CreateWorkspaceRequestOptions,
  type DaemonClient,
} from "@getpaseo/client/internal/daemon-client";
import type { AgentAttachment, AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { normalizeWorkspaceDescriptor, type WorkspaceDescriptor } from "@/stores/session-store";
import { toErrorMessage } from "@/utils/error-messages";
import {
  deriveContinueRequestKey,
  type ContinueAgentChoice,
  type ContinueProject,
  type ContinueSource,
  type ContinueStartRequest,
  type ContinueWhere,
} from "./form-model";
import type { HistoryImage } from "./history-images";

export interface ContinueStartTarget {
  source: ContinueSource;
  attempt: number;
  project: ContinueProject;
  where: ContinueWhere;
  agent: ContinueAgentChoice;
  context: string;
}

export type ContinueStartOutcome =
  | { kind: "started"; workspace: WorkspaceDescriptor; agent: AgentSnapshotPayload }
  | { kind: "failed"; reason: string }
  | { kind: "unknown" };

const OUTCOME_UNKNOWN_ERROR = /_request_outcome_unknown$/;

/**
 * The create the destination receives. The context goes as the fork's chat history attachment,
 * exactly as edited; no mode is sent, so the destination applies its own default.
 */
export function buildContinueWorkspaceOptions(input: {
  target: ContinueStartTarget;
  images: readonly HistoryImage[];
}): CreateWorkspaceRequestOptions {
  const { target } = input;
  const { project } = target;
  const suggestionId = target.source.suggestion?.id ?? null;
  const idempotencyKey = deriveContinueRequestKey({
    sourceServerId: target.source.serverId,
    agentId: target.source.agentId,
    boundary: target.source.boundary,
    attempt: target.attempt,
    suggestionId,
  });
  const workspaceSource: CreateWorkspaceRequestOptions["source"] =
    target.where === "worktree"
      ? { kind: "worktree", cwd: project.rootPath, projectId: project.projectId }
      : { kind: "directory", path: project.rootPath, projectId: project.projectId };
  const config = {
    provider: target.agent.provider,
    cwd: project.rootPath,
    model: target.agent.model,
  };
  if (suggestionId) {
    // An agent's briefing is a prompt, not history: the new agent acts on it.
    return {
      idempotencyKey,
      source: workspaceSource,
      firstAgentContext: { prompt: target.context, attachments: [] },
      agent: { config, initialPrompt: target.context },
    };
  }
  const history: AgentAttachment = {
    type: "text",
    mimeType: "text/plain",
    contextKind: "chat_history",
    title: target.source.contextTitle,
    text: target.context,
  };
  return {
    idempotencyKey,
    source: workspaceSource,
    firstAgentContext: { attachments: [history] },
    agent: {
      config,
      attachments: [history],
      ...(input.images.length > 0 ? { images: [...input.images] } : {}),
    },
  };
}

function watchDisconnect(serverId: string): { disconnected: Promise<void>; stop: () => void } {
  const store = getHostRuntimeStore();
  let stop = () => {};
  const disconnected = new Promise<void>((resolve) => {
    stop = store.subscribe(serverId, () => {
      if (store.getSnapshot(serverId)?.connectionStatus !== "online") resolve();
    });
  });
  return { disconnected, stop };
}

/**
 * Sends the create over the app's own connection to the destination. A connection that drops
 * mid-start leaves the outcome unknown: the destination may have created the agent.
 */
export async function runContinueStart(input: {
  client: DaemonClient;
  request: ContinueStartRequest;
}): Promise<ContinueStartOutcome> {
  const watch = watchDisconnect(input.request.destinationServerId);
  try {
    const result = await Promise.race([
      input.client.createWorkspace(input.request.options),
      watch.disconnected.then(() => null),
    ]);
    if (result === null) return { kind: "unknown" };
    if (result.error && OUTCOME_UNKNOWN_ERROR.test(result.error)) return { kind: "unknown" };
    if (result.error) return { kind: "failed", reason: result.error };
    if (!result.workspace || !result.agent) {
      return { kind: "failed", reason: "The host returned no agent" };
    }
    return {
      kind: "started",
      workspace: normalizeWorkspaceDescriptor(result.workspace),
      agent: result.agent,
    };
  } catch (error) {
    if (error instanceof DaemonConnectionError) return { kind: "unknown" };
    return { kind: "failed", reason: toErrorMessage(error) };
  } finally {
    watch.stop();
  }
}
