import type { ToastApi } from "@/components/toast-host";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { toErrorMessage } from "@/utils/error-messages";
import { archiveWorkspaceRecord } from "@/workspace/use-workspace-archive";
import type { WorkspaceArchiveTarget } from "@/workspace/workspace-archive";
import { resolveForkArchiveTarget } from "./archive-target";
import type { ForkSource } from "./fork-host";

/**
 * Archives the fork's source over the app's connection to the source host, with the sidebar's
 * Undo toast. Call it once the fork's agent has started and the app has left the source screen:
 * archiving the focused workspace sends the app to New workspace.
 */
export async function archiveForkSource(input: {
  source: ForkSource;
  created: WorkspaceArchiveTarget;
  toast: ToastApi;
  failureMessage: (reason: string) => string;
  hostDisconnectedMessage: string;
}): Promise<void> {
  const { source, toast } = input;
  const target = resolveForkArchiveTarget(source, input.created);
  if (!target) return;
  const client = getHostRuntimeStore().getClient(source.serverId);
  if (!client) {
    toast.error(input.failureMessage(input.hostDisconnectedMessage));
    return;
  }
  try {
    if (target.kind === "workspace") {
      await archiveWorkspaceRecord({ client, workspace: target.workspace, toast });
    } else {
      await client.archiveAgent(target.agentId);
    }
  } catch (error) {
    toast.error(input.failureMessage(toErrorMessage(error)));
  }
}
