import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import type {
  AgentForkContextOptions,
  DaemonClient,
} from "@getpaseo/client/internal/daemon-client";
import type { WorkspaceComposerAttachment } from "@/attachments/types";
import type { AssistantForkTarget } from "@/components/assistant-fork-menu";
import type { ToastApi } from "@/components/toast-host";
import type { AgentScreenAgent } from "@/hooks/use-agent-screen-state-machine";
import type { ForkStartedAgent } from "@/fork/fork-host";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useHostFeature } from "@/runtime/host-features";
import { buildNewWorkspaceDraftKey, generateDraftId } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import {
  buildDraftWorkspaceAttachmentScopeKey,
  useWorkspaceAttachmentsStore,
} from "@/attachments/workspace-attachments-store";
import { useWorkspaceDraftSubmissionStore } from "@/stores/workspace-draft-submission-store";
import { toErrorMessage } from "@/utils/error-messages";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import type { WorkspaceDraftTabSetup, WorkspaceTabTarget } from "@/workspace-tabs/model";

/**
 * The subset of an agent record that a fork needs in order to seed the new
 * draft. Kept structural so both `AgentScreenAgent` (the agent-stream view's
 * live context) and the session store's `Agent` record satisfy it without a
 * projection step.
 */
export type ForkAgentSource = Pick<
  AgentScreenAgent,
  | "provider"
  | "cwd"
  | "currentModeId"
  | "model"
  | "thinkingOptionId"
  | "runtimeInfo"
  | "options"
  | "projectPlacement"
>;

/**
 * Boundary marking where the forked context should stop. Omit it entirely to
 * fork the whole timeline *up to now* — including a partially streamed
 * in-flight turn. `selectForkContextRows` projects the full timeline when
 * neither field is present, which is what makes mid-run forking work.
 */
export type ForkAgentBoundary = Pick<
  AgentForkContextOptions,
  "boundaryCursor" | "boundaryMessageId"
>;

export interface ForkAgentRequest {
  agentId: string;
  agent: ForkAgentSource;
  workspaceId?: string;
  target: AssistantForkTarget;
  boundary?: ForkAgentBoundary;
}

export interface UseForkAgentInput {
  serverId: string;
  toast?: ToastApi | null;
  /** Read-only surfaces (provider subagent panes) must never fork. */
  readOnly?: boolean;
}

function buildChatHistoryAttachment(input: {
  draftId: string;
  serverId: string;
  agentId: string;
  payload: Awaited<ReturnType<DaemonClient["buildAgentForkContext"]>>;
  missingAttachmentMessage: string;
}): WorkspaceComposerAttachment {
  if (!input.payload.attachment) {
    throw new Error(input.missingAttachmentMessage);
  }
  return {
    kind: "chat_history",
    id: `chat_history:${input.draftId}`,
    attachment: input.payload.attachment,
    source: {
      serverId: input.serverId,
      agentId: input.agentId,
      boundaryMessageId: input.payload.boundaryMessageId,
      boundaryCursor: input.payload.boundaryCursor,
      itemCount: input.payload.itemCount,
    },
  };
}

/**
 * The running model id ("claude-haiku-5-5") matches other hosts' catalogs; the configured value can
 * be a provider alias ("haiku") that the catalog doesn't list.
 */
function resolveForkSourceModel(agent: ForkAgentSource): string | null {
  return agent.runtimeInfo?.model ?? agent.model ?? null;
}

function buildForkDraftSetup(agent: ForkAgentSource): WorkspaceDraftTabSetup | undefined {
  if (!agent.provider) {
    return undefined;
  }

  return {
    provider: agent.provider,
    cwd: agent.cwd,
    modeId: agent.currentModeId ?? agent.runtimeInfo?.modeId ?? null,
    model: agent.model ?? agent.runtimeInfo?.model ?? null,
    thinkingOptionId: agent.thinkingOptionId ?? agent.runtimeInfo?.thinkingOptionId ?? null,
    providerOptions: { ...agent.options },
  };
}

/**
 * Where a fork into a new workspace starts. An agent whose workspace belongs to no project forks
 * into New workspace with no project, never into a project made from its directory.
 */
export function resolveForkNewWorkspace(input: {
  serverId: string;
  agent: ForkAgentSource;
  draftId: string;
  /** The host can create a workspace with no project. */
  hostCreatesWithNoProject: boolean;
}): { sourceDirectory: string | undefined; route: ReturnType<typeof buildNewWorkspaceRoute> } {
  const { agent } = input;
  // The fork starts where the agent is: with no project when its workspace has none.
  if (agent.projectPlacement === null) {
    return {
      sourceDirectory: undefined,
      route: buildNewWorkspaceRoute({
        serverId: input.serverId,
        draftId: input.draftId,
        noProject: input.hostCreatesWithNoProject,
      }),
    };
  }
  const sourceDirectory =
    agent.projectPlacement?.checkout?.cwd?.trim() || agent.cwd.trim() || undefined;
  return {
    sourceDirectory,
    route: buildNewWorkspaceRoute({
      serverId: input.serverId,
      sourceDirectory,
      displayName: agent.projectPlacement?.projectName,
      projectId: agent.projectPlacement?.projectKey,
      draftId: input.draftId,
    }),
  };
}

function buildForkDraftTabTarget(
  setup: WorkspaceDraftTabSetup | undefined,
  draftId: string,
): WorkspaceTabTarget {
  return setup ? { kind: "draft", draftId, setup } : { kind: "draft", draftId };
}

async function prepareForkDraft(input: {
  serverId: string;
  client: DaemonClient;
  agentId: string;
  boundary?: ForkAgentBoundary;
  missingAttachmentMessage: string;
}): Promise<string> {
  const draftId = generateDraftId();
  const payload = await input.client.buildAgentForkContext(input.agentId, input.boundary);
  const attachment = buildChatHistoryAttachment({
    draftId,
    serverId: input.serverId,
    agentId: input.agentId,
    payload,
    missingAttachmentMessage: input.missingAttachmentMessage,
  });
  useWorkspaceAttachmentsStore.getState().setWorkspaceAttachments({
    scopeKey: buildDraftWorkspaceAttachmentScopeKey(draftId),
    attachments: [attachment],
  });
  return draftId;
}

/**
 * Seeds a fresh New workspace draft with the agent's chat history (and `prompt`, when given, in
 * the composer) and returns the route that opens it. `onAgentStarted` runs once the user submits
 * and the new agent has started, on whichever host they picked.
 */
export async function prepareForkInNewWorkspace(input: {
  serverId: string;
  client: DaemonClient;
  agentId: string;
  agent: ForkAgentSource;
  workspaceId?: string;
  boundary?: ForkAgentBoundary;
  prompt?: string;
  onAgentStarted?: (started: ForkStartedAgent) => void;
  /** The host can create a workspace with no project. */
  hostCreatesWithNoProject: boolean;
  missingAttachmentMessage: string;
}): Promise<ReturnType<typeof buildNewWorkspaceRoute>> {
  const { serverId, agentId, agent } = input;
  const draftId = await prepareForkDraft(input);
  if (input.prompt) {
    const draftKey = buildNewWorkspaceDraftKey(draftId);
    const drafts = useDraftStore.getState();
    drafts.saveDraftInput({ draftKey, draft: { text: input.prompt, attachments: [] } });
    drafts.replaceDraftText({ draftKey, text: input.prompt });
  }
  const fork = resolveForkNewWorkspace({
    serverId,
    agent,
    draftId,
    hostCreatesWithNoProject: input.hostCreatesWithNoProject,
  });
  const draftSetup = buildForkDraftSetup(agent);
  if (draftSetup) {
    useWorkspaceDraftSubmissionStore.getState().setDraftSetup({
      draftId,
      setup: draftSetup,
      sourceDirectory: fork.sourceDirectory,
      forkSource: {
        serverId,
        agentId,
        workspaceId: input.workspaceId ?? null,
        cwd: agent.cwd,
        provider: agent.provider ?? null,
        model: resolveForkSourceModel(agent),
      },
      onAgentStarted: input.onAgentStarted,
    });
  }
  return fork.route;
}

/**
 * Shared fork driver behind both turn-footer fork affordances: the completed
 * turn's footer (which supplies a boundary pinned to that turn) and the
 * in-flight turn's footer next to the progress loader (which omits the boundary
 * so the fork captures the still-streaming response).
 */
export function useForkAgent(
  input: UseForkAgentInput,
): (request: ForkAgentRequest) => Promise<void> {
  const { serverId, toast, readOnly = false } = input;
  const { t } = useTranslation();
  const router = useRouter();
  const client = useSessionStore((state) => state.sessions[serverId]?.client ?? null);
  const supportsAgentForkContext = useHostFeature(serverId, "agentForkContext") && !readOnly;
  // COMPAT(projectlessWorkspaces): added in v0.22.0, remove gate after 2027-06-10.
  const hostCreatesWithNoProject = useHostFeature(serverId, "projectlessWorkspaces");

  return useStableEvent(async ({ agentId, agent, workspaceId, target, boundary }) => {
    try {
      if (!supportsAgentForkContext) {
        toast?.error(t("message.actions.forkUnavailable"));
        return;
      }
      if (!client) {
        throw new Error(t("workspace.terminal.hostDisconnected"));
      }
      if (target === "tab") {
        if (!workspaceId) {
          throw new Error(t("message.actions.forkMissingWorkspace"));
        }
        const draftId = await prepareForkDraft({
          serverId,
          client,
          agentId,
          boundary,
          missingAttachmentMessage: t("message.actions.forkFailed"),
        });
        navigateToWorkspace({
          serverId,
          workspaceId,
          target: buildForkDraftTabTarget(buildForkDraftSetup(agent), draftId),
        });
        return;
      }

      router.push(
        await prepareForkInNewWorkspace({
          serverId,
          client,
          agentId,
          agent,
          workspaceId,
          boundary,
          hostCreatesWithNoProject,
          missingAttachmentMessage: t("message.actions.forkFailed"),
        }),
      );
    } catch (error) {
      toast?.error(toErrorMessage(error) || t("message.actions.forkFailed"));
    }
  });
}
