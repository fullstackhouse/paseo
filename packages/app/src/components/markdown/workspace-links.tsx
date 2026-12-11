import type { ReactNode } from "react";
import {
  AssistantFileLinkResolverProvider,
  useAssistantFileLinkEnvironment,
  type AssistantFileLinkResolverProviderProps,
  type InlinePathTarget,
} from "@/assistant-file-links";
import { useToast } from "@/contexts/toast-context";
import { ForgeShorthandProvider } from "@/git/forge-shorthand";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { useWorkspace } from "@/stores/session-store-hooks";
import { openRemoteWorkspaceFile } from "./remote-file-open";

/** File links and forge references for every Markdown surface in the workspace. */
export function WorkspaceMarkdownLinks({
  workspaceDescriptor,
  children,
  ...fileLinks
}: AssistantFileLinkResolverProviderProps & {
  workspaceDescriptor: WorkspaceDescriptor | null | undefined;
}) {
  return (
    <AssistantFileLinkResolverProvider {...fileLinks}>
      <ForgeShorthandProvider
        forge={workspaceDescriptor?.forge}
        remoteUrl={workspaceDescriptor?.gitRuntime?.remoteUrl}
        forgeWeb={workspaceDescriptor?.forgeWeb}
      >
        {children}
      </ForgeShorthandProvider>
    </AssistantFileLinkResolverProvider>
  );
}

/**
 * Markdown links for a workspace you may not be looking at, such as an ask on the Asks screen: paths
 * resolve against that workspace on its host, and a file opens in its file tab there. Inside that
 * workspace's own screen its links stay as they are, so side-pane placement and folders still work.
 */
export function RemoteWorkspaceMarkdownLinks({
  serverId,
  workspaceId,
  children,
}: {
  serverId: string;
  workspaceId: string;
  children: ReactNode;
}) {
  const client = useHostRuntimeClient(serverId);
  const workspace = useWorkspace(serverId, workspaceId);
  const toast = useToast();
  const workspaceRoot = workspace?.workspaceDirectory || undefined;
  const surrounding = useAssistantFileLinkEnvironment();
  const openFile = useStableEvent((target: InlinePathTarget) => {
    openRemoteWorkspaceFile(
      { serverId, workspaceId, workspaceRoot, target },
      { navigateToWorkspace },
    );
  });
  const onScreen =
    !!workspaceRoot &&
    !!surrounding.onOpenWorkspaceFile &&
    surrounding.serverId === serverId &&
    surrounding.workspaceRoot === workspaceRoot;
  if (onScreen) return children;
  return (
    <WorkspaceMarkdownLinks
      workspaceDescriptor={workspace}
      client={client}
      serverId={serverId}
      workspaceRoot={workspaceRoot}
      onOpenWorkspaceFile={openFile}
      toast={toast}
    >
      {children}
    </WorkspaceMarkdownLinks>
  );
}
