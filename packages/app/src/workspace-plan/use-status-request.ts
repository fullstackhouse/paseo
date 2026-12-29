import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/contexts/toast-context";
import { useStatusRequestHandler } from "@/plugins/workspace-summary/status-handlers";

export interface StatusRequest {
  pending: boolean;
  send: () => void;
  askForMilestones: () => void;
}

/** Asks the agent, or without one the whole workspace, for a status. Null when no plugin can. */
export function useStatusRequest(input: {
  serverId: string;
  workspaceId: string;
  agentId: string | null;
}): StatusRequest | null {
  const { serverId, workspaceId, agentId } = input;
  const { t } = useTranslation();
  const toast = useToast();
  const handler = useStatusRequestHandler(serverId);
  const [pending, setPending] = useState(false);
  const send = useCallback(
    async (about?: "milestones") => {
      if (!handler) return;
      setPending(true);
      try {
        const { asked } = await handler({
          workspaceId,
          ...(agentId ? { agentId } : {}),
          ...(about ? { about } : {}),
        });
        toast.show(t(asked > 0 ? "panels.overview.statusAsked" : "panels.overview.statusUpToDate"));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
      } finally {
        setPending(false);
      }
    },
    [agentId, handler, t, toast, workspaceId],
  );
  return useMemo(
    () =>
      handler
        ? { pending, send: () => void send(), askForMilestones: () => void send("milestones") }
        : null,
    [handler, pending, send],
  );
}
