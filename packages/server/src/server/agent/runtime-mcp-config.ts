import type { ToolPolicy } from "@getpaseo/protocol/agent-types";
import type { AgentSessionConfig, McpServerConfig } from "./agent-sdk-types.js";

export const PASEO_MCP_SERVER_NAME = "paseo";
const PASEO_MCP_PATHNAMES = new Set(["/_internal/mcp/agents", "/mcp/agents"]);

export function hasInternalPaseoMcpServer(config: AgentSessionConfig): boolean {
  const paseoServer = config.mcpServers?.[PASEO_MCP_SERVER_NAME];
  return paseoServer !== undefined && isInternalPaseoMcpServer(paseoServer);
}

/**
 * Paseo tools that only read the user's own hosts, agents, workspaces and schedules. An agent in an
 * ask-every-time mode should not stop to ask before looking around its own Paseo; tools that create,
 * prompt, change or stop something keep asking.
 */
const PASEO_READ_ONLY_TOOLS = [
  "list_hosts",
  "list_workspaces",
  "list_agents",
  "get_agent_status",
  "get_agent_activity",
  "list_pending_permissions",
  "list_workspace_scripts",
  "list_terminals",
  "capture_terminal",
  "list_schedules",
  "inspect_schedule",
  "schedule_logs",
  "list_providers",
  "list_models",
  "list_profiles",
  "inspect_provider",
] as const;

/**
 * Adds Paseo's read-only tools to `toolPolicy` when `mcpServers` carries the daemon's own injected
 * Paseo server. A user-configured server named "paseo" gets no grants.
 */
export function withPaseoReadOnlyGrants(
  toolPolicy: ToolPolicy | undefined,
  mcpServers: AgentSessionConfig["mcpServers"],
  options?: {
    /** The provider serves Paseo's tools in-process under the same server name. */
    nativePaseoTools?: boolean;
  },
): ToolPolicy | undefined {
  const paseoServer = mcpServers?.[PASEO_MCP_SERVER_NAME];
  const servesInternalPaseo = paseoServer
    ? isInternalPaseoMcpServer(paseoServer)
    : options?.nativePaseoTools === true;
  if (!servesInternalPaseo) {
    return toolPolicy;
  }
  const grants = PASEO_READ_ONLY_TOOLS.map((tool) => ({
    kind: "mcp" as const,
    server: PASEO_MCP_SERVER_NAME,
    tool,
  }));
  return { ...toolPolicy, preapproved: [...(toolPolicy?.preapproved ?? []), ...grants] };
}

export function stripInternalPaseoMcpServer(config: AgentSessionConfig): AgentSessionConfig {
  const mcpServers = config.mcpServers;
  if (!mcpServers) {
    return config;
  }

  const paseoServer = mcpServers[PASEO_MCP_SERVER_NAME];
  if (!paseoServer || !isInternalPaseoMcpServer(paseoServer)) {
    return config;
  }

  const nextMcpServers = { ...mcpServers };
  delete nextMcpServers[PASEO_MCP_SERVER_NAME];

  const next = { ...config };
  if (Object.keys(nextMcpServers).length > 0) {
    next.mcpServers = nextMcpServers;
  } else {
    delete next.mcpServers;
  }
  return next;
}

export function withRuntimePaseoMcpServer(params: {
  config: AgentSessionConfig;
  mcpBaseUrl: string | null;
  /**
   * Per-agent capability token authenticating the injected connection to the
   * daemon's `/_internal/mcp/agents` endpoint and binding the caller identity server-side.
   */
  mcpAuthToken: string | null;
}): AgentSessionConfig {
  const storedConfig = stripInternalPaseoMcpServer(params.config);
  if (!params.mcpBaseUrl || storedConfig.mcpServers?.[PASEO_MCP_SERVER_NAME]) {
    return storedConfig;
  }

  return {
    ...storedConfig,
    mcpServers: {
      [PASEO_MCP_SERVER_NAME]: {
        type: "http",
        url: params.mcpBaseUrl,
        ...(params.mcpAuthToken
          ? { headers: { Authorization: `Bearer ${params.mcpAuthToken}` } }
          : {}),
      },
      ...storedConfig.mcpServers,
    },
  };
}

function isInternalPaseoMcpServer(config: McpServerConfig): boolean {
  if (config.type !== "http" && config.type !== "sse") {
    return false;
  }

  try {
    return PASEO_MCP_PATHNAMES.has(new URL(config.url).pathname);
  } catch {
    return false;
  }
}
