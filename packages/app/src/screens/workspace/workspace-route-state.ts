import type { DaemonHelloRejection } from "@getpaseo/client/internal/daemon-client";
import type { Href } from "expo-router";
import type { HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { buildWorkspaceArchiveRedirectRoute } from "@/utils/workspace-archive-navigation";
import type { WorkspaceRecoveryModel } from "@/workspace-recovery/model";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";

export type WorkspaceRouteState =
  | { kind: "ready" }
  | {
      kind: "reconnecting";
      hostName: string;
      connectionStatus: Exclude<HostRuntimeConnectionStatus, "online">;
      lastError: string | null;
      helloRejection: DaemonHelloRejection | null;
    }
  | {
      kind: "unreachable";
      hostName: string;
      connectionStatus: Extract<HostRuntimeConnectionStatus, "offline" | "error">;
      lastError: string | null;
      helloRejection: DaemonHelloRejection | null;
    }
  | { kind: "loading"; hostName: string; waitingFor: WorkspaceLoadingSource }
  | { kind: "missing"; hostName: string }
  | { kind: "needsHostUpgrade"; hostName: string }
  | {
      kind: "archived";
      hostName: string;
      recovery: Extract<WorkspaceRecoveryModel, { kind: "recoverable" }>;
    }
  | {
      kind: "recoveryUnavailable";
      hostName: string;
      message: string;
      recreate: Extract<WorkspaceRecoveryModel, { kind: "unavailable" }>["recreate"];
    }
  | { kind: "recoveryInspectionFailed"; hostName: string; error: string };

/**
 * What a missing workspace is waiting on. The local cache answers without the host; "connection"
 * and "workspace" wait on the host, first for it to connect, then for it to send the workspace.
 */
export type WorkspaceLoadingSource = "cache" | "connection" | "workspace";

export function resolveWorkspaceRouteState(input: {
  hostName: string;
  connectionStatus: HostRuntimeConnectionStatus;
  lastError: string | null;
  helloRejection?: DaemonHelloRejection | null;
  workspace: WorkspaceDescriptor | null;
  hasHydratedWorkspaces: boolean;
  /** The host's cached directory has been read, so a workspace it holds is in the store. */
  hasRestoredCachedDirectory: boolean;
  recovery: WorkspaceRecoveryModel;
  /** The host has not yet said whether it holds this workspace archived. */
  isLookingUpArchive: boolean;
}): WorkspaceRouteState {
  const helloRejection = input.helloRejection ?? null;
  if (input.workspace) {
    if (input.connectionStatus === "online") {
      if (input.recovery.kind === "recoverable" && input.recovery.phase === "unarchiving") {
        return { kind: "archived", hostName: input.hostName, recovery: input.recovery };
      }
      return { kind: "ready" };
    }

    return {
      kind: "reconnecting",
      hostName: input.hostName,
      connectionStatus: input.connectionStatus,
      lastError: input.lastError,
      helloRejection,
    };
  }

  if (!input.hasRestoredCachedDirectory) {
    return { kind: "loading", hostName: input.hostName, waitingFor: "cache" };
  }

  // A host that is still connecting has not failed yet, so the workspace is still loading.
  if (input.connectionStatus === "connecting" || input.connectionStatus === "idle") {
    return { kind: "loading", hostName: input.hostName, waitingFor: "connection" };
  }

  if (input.connectionStatus !== "online") {
    return {
      kind: "unreachable",
      hostName: input.hostName,
      connectionStatus: input.connectionStatus,
      lastError: input.lastError,
      helloRejection,
    };
  }

  if (!input.hasHydratedWorkspaces) {
    return { kind: "loading", hostName: input.hostName, waitingFor: "workspace" };
  }
  if (input.recovery.kind === "idle") {
    if (input.isLookingUpArchive) {
      return { kind: "loading", hostName: input.hostName, waitingFor: "workspace" };
    }
    return { kind: "missing", hostName: input.hostName };
  }

  switch (input.recovery.kind) {
    case "checking":
      return { kind: "loading", hostName: input.hostName, waitingFor: "workspace" };
    case "needsHostUpgrade":
      return { kind: "needsHostUpgrade", hostName: input.hostName };
    case "recoverable":
      return { kind: "archived", hostName: input.hostName, recovery: input.recovery };
    case "unavailable":
      return {
        kind: "recoveryUnavailable",
        hostName: input.hostName,
        message: input.recovery.recovery.message,
        recreate: input.recovery.recreate,
      };
    case "unsupportedAction":
      return {
        kind: "recoveryUnavailable",
        hostName: input.hostName,
        message: "Update Paseo to unarchive this workspace.",
        recreate: null,
      };
    case "inspectionFailed":
      return {
        kind: "recoveryInspectionFailed",
        hostName: input.hostName,
        error: input.recovery.error,
      };
  }
}

/**
 * The agent an archived workspace shows read-only under its recovery banner: the agent the
 * workspace was opened on (such as from Archived), while recovery is offered or unavailable.
 */
export function resolveArchivedPreviewAgentId(
  state: WorkspaceRouteState,
  pendingOpenTarget: WorkspaceTabTarget | null,
  /** The agent previewed on the last render. */
  previous: string | null = null,
): string | null {
  if (state.kind !== "archived" && state.kind !== "recoveryUnavailable") return null;
  if (pendingOpenTarget?.kind === "agent") return pendingOpenTarget.agentId;
  // The restored workspace opens the agent's tab, which takes the pending target, before the
  // unarchive finishes; the preview stays until then so its Unarchive button keeps its place.
  if (state.kind === "archived" && state.recovery.phase === "unarchiving") return previous;
  return null;
}

/**
 * Where to go when the workspace this screen showed is archived by something other than the app's
 * own archive buttons (a plugin, the CLI, an agent): the same New workspace route those buttons
 * open. `lastLiveWorkspace` is the descriptor last seen in the host's live list. A route that never
 * had one (a deep link, a reloaded URL, a cached workspace that turned out archived) keeps its
 * "Workspace unavailable" screen.
 */
export function resolveRemovedWorkspaceRedirect(input: {
  serverId: string;
  state: WorkspaceRouteState;
  lastLiveWorkspace: WorkspaceDescriptor | null;
}): Href | null {
  if (input.state.kind !== "missing" && input.state.kind !== "archived") return null;
  if (!input.lastLiveWorkspace) return null;
  return buildWorkspaceArchiveRedirectRoute({
    serverId: input.serverId,
    archivedWorkspaceId: input.lastLiveWorkspace.id,
    workspaces: [input.lastLiveWorkspace],
  });
}
