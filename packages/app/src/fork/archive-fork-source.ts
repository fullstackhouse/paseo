import type { ToastApi } from "@/components/toast-host";
import type { CheckoutStatusClient } from "@/git/checkout-status-cache";
import {
  confirmRiskyWorktreeArchive,
  readWorktreeArchiveRisk,
} from "@/git/worktree-archive-warning";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { toErrorMessage } from "@/utils/error-messages";
import type { UndoableWorkspaceArchiveClient } from "@/workspace/archive-undo";
import { archiveWorkspaceOnHost } from "@/workspace/use-workspace-archive";
import {
  runWorkspaceArchiveAttempt,
  type WorkspaceArchiveTarget,
} from "@/workspace/workspace-archive";
import { resolveForkArchiveTarget } from "./archive-target";
import type { ForkSource } from "./fork-host";

type ForkArchiveClient = UndoableWorkspaceArchiveClient &
  CheckoutStatusClient & { archiveAgent: (agentId: string) => Promise<unknown> };

type ForkArchiveWorkspace = Pick<
  WorkspaceDescriptor,
  "workspaceKind" | "workspaceDirectory" | "name"
>;

/** What archiving the fork's source reads and does; tests pass fakes. */
export interface ForkArchivePorts {
  getClient: (serverId: string) => ForkArchiveClient | null;
  getWorkspace: (workspace: WorkspaceArchiveTarget) => ForkArchiveWorkspace | null;
  /** The sidebar's one-at-a-time attempt: skips a workspace no longer listed or already archiving. */
  runAttempt: typeof runWorkspaceArchiveAttempt;
  archiveWorkspace: typeof archiveWorkspaceOnHost;
  confirmRisk: typeof confirmRiskyWorktreeArchive;
}

const defaultPorts: ForkArchivePorts = {
  getClient: (serverId) => getHostRuntimeStore().getClient(serverId),
  getWorkspace: ({ serverId, workspaceId }) =>
    useSessionStore.getState().sessions[serverId]?.workspaces.get(workspaceId) ?? null,
  runAttempt: runWorkspaceArchiveAttempt,
  archiveWorkspace: archiveWorkspaceOnHost,
  confirmRisk: confirmRiskyWorktreeArchive,
};

/**
 * Archives the fork's source over the app's connection to the source host, as the sidebar's
 * Archive does: a worktree with uncommitted or unpushed work asks first, and the archive has the
 * Undo toast. Called once the fork's agent has started.
 */
export async function archiveForkSource(
  input: {
    source: ForkSource;
    created: WorkspaceArchiveTarget;
    toast: ToastApi;
    failureMessage: (reason: string) => string;
    hostDisconnectedMessage: string;
  },
  ports: ForkArchivePorts = defaultPorts,
): Promise<void> {
  const { source, toast } = input;
  try {
    const target = resolveForkArchiveTarget(source, input.created);
    if (!target) return;
    const client = ports.getClient(source.serverId);
    if (!client) {
      toast.error(input.failureMessage(input.hostDisconnectedMessage));
      return;
    }
    if (target.kind === "agent") {
      await client.archiveAgent(target.agentId);
      return;
    }
    const descriptor = ports.getWorkspace(target.workspace);
    await ports.runAttempt({
      workspace: target.workspace,
      confirm:
        descriptor?.workspaceKind === "worktree"
          ? async (context) => {
              const risk = await readWorktreeArchiveRisk(client, descriptor.workspaceDirectory);
              const confirmed = await ports.confirmRisk(
                { workspaceName: descriptor.name, ...risk },
                undefined,
                { onPromptOpen: context.onAwaitingConfirmation },
              );
              return confirmed ? { force: risk.isDirty === true } : null;
            }
          : undefined,
      archive: () => ports.archiveWorkspace({ client, workspace: target.workspace, toast }),
    });
  } catch (error) {
    toast.error(input.failureMessage(toErrorMessage(error)));
  }
}
