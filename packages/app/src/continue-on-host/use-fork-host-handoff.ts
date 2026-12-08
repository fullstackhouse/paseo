import { useCallback } from "react";
import { useWorkspaceAttachments } from "@/attachments/workspace-attachments-store";
import type { PendingWorkspaceDraftSetup } from "@/stores/workspace-draft-submission-store";
import { resolveForkHostHandoff } from "./form-model";
import { useContinueOnHostStore } from "./store";

/**
 * Fork in a new workspace's host pick: another host opens the Continue on another host sheet with
 * that host selected and returns true; otherwise the screen switches host itself.
 */
export function useForkHostHandoff(input: {
  forkDraftSetup: PendingWorkspaceDraftSetup | null | undefined;
  draftContextScopeKey: string;
}): (pickedServerId: string) => boolean {
  const attachments = useWorkspaceAttachments(input.draftContextScopeKey);
  const source = input.forkDraftSetup?.continueSource;
  return useCallback(
    (pickedServerId: string) => {
      const handoff = resolveForkHostHandoff({
        source,
        pickedServerId,
        hasChatHistory: attachments.some((attachment) => attachment.kind === "chat_history"),
      });
      if (!handoff) return false;
      const continueOnHost = useContinueOnHostStore.getState();
      continueOnHost.rememberHost({
        sourceServerId: handoff.serverId,
        destinationServerId: pickedServerId,
      });
      continueOnHost.open(handoff);
      return true;
    },
    [attachments, source],
  );
}
