import type { PluginScreenParams } from "@getpaseo/plugin/client";
import type { PluginScreenWorkspaceTabTarget } from "@/workspace-tabs/model";

/** The tab target of a plugin screen; it names the plugin's host only when the workspace is on another one. */
export function buildPluginScreenTabTarget(input: {
  pluginServerId: string;
  workspaceServerId: string;
  pluginId: string;
  screenId: string;
  params: PluginScreenParams;
}): PluginScreenWorkspaceTabTarget {
  const { pluginServerId, workspaceServerId, pluginId, screenId, params } = input;
  return {
    kind: "plugin_screen",
    pluginId,
    screenId,
    params,
    ...(pluginServerId === workspaceServerId ? {} : { serverId: pluginServerId }),
  };
}
