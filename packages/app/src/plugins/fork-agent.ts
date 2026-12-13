import type { PluginAgentForkInput } from "@getpaseo/plugin/client";
import { router } from "expo-router";
import { prepareForkInNewWorkspace } from "@/hooks/use-fork-agent";
import { i18n } from "@/i18n/i18next";
import { hostSupportsFeature } from "@/runtime/host-features";
import { usePanelStore } from "@/stores/panel-store";
import { useSessionStore } from "@/stores/session-store";

/**
 * A plugin's `forkAgentInNewWorkspace`: opens Fork in a new workspace for an agent on the host
 * that runs it, as the turn footer's Fork does. The user picks the host, project and agent there.
 */
export async function forkPluginAgentInNewWorkspace(
  input: PluginAgentForkInput & { serverId: string },
): Promise<void> {
  const { serverId, agentId, onStarted } = input;
  const session = useSessionStore.getState().sessions[serverId];
  if (!session?.client) throw new Error(i18n.t("workspace.terminal.hostDisconnected"));
  if (!hostSupportsFeature(session.serverInfo, "agentForkContext")) {
    throw new Error(i18n.t("message.actions.forkUnavailable"));
  }
  const agent = session.agents.get(agentId);
  if (!agent) throw new Error(i18n.t("sidebar.view.agentUnavailable"));
  const route = await prepareForkInNewWorkspace({
    serverId,
    client: session.client,
    agentId,
    agent,
    workspaceId: agent.workspaceId,
    prompt: input.prompt,
    onAgentStarted: onStarted,
    // COMPAT(projectlessWorkspaces): added in v0.22.0, remove gate after 2027-06-10.
    hostCreatesWithNoProject: hostSupportsFeature(session.serverInfo, "projectlessWorkspaces"),
    missingAttachmentMessage: i18n.t("message.actions.forkFailed"),
  });
  usePanelStore.getState().showMobileAgent();
  router.push(route);
}
