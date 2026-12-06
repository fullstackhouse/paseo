import { describe, expect, test } from "vitest";

import type { AgentSessionConfig } from "./agent-sdk-types.js";
import {
  hasInternalPaseoMcpServer,
  stripInternalPaseoMcpServer,
  withPaseoReadOnlyGrants,
  withRuntimePaseoMcpServer,
} from "./runtime-mcp-config.js";

const BASE_CONFIG: AgentSessionConfig = {
  provider: "claude",
  cwd: "/tmp/agent",
};

describe("withRuntimePaseoMcpServer", () => {
  test("injects the paseo MCP server without callerAgentId in the URL and with a bearer header", () => {
    const result = withRuntimePaseoMcpServer({
      config: BASE_CONFIG,
      mcpBaseUrl: "http://127.0.0.1:6767/_internal/mcp/agents",
      mcpAuthToken: "cap-token",
    });

    expect(result.mcpServers?.paseo).toEqual({
      type: "http",
      url: "http://127.0.0.1:6767/_internal/mcp/agents",
      headers: { Authorization: "Bearer cap-token" },
    });
    expect(hasInternalPaseoMcpServer(result)).toBe(true);
  });

  test("omits the header when no token is available", () => {
    const result = withRuntimePaseoMcpServer({
      config: BASE_CONFIG,
      mcpBaseUrl: "http://127.0.0.1:6767/_internal/mcp/agents",
      mcpAuthToken: null,
    });

    expect(result.mcpServers?.paseo).toEqual({
      type: "http",
      url: "http://127.0.0.1:6767/_internal/mcp/agents",
    });
  });

  test("does not inject when no MCP base URL is configured", () => {
    const result = withRuntimePaseoMcpServer({
      config: BASE_CONFIG,
      mcpBaseUrl: null,
      mcpAuthToken: "cap-token",
    });

    expect(result.mcpServers).toBeUndefined();
    expect(hasInternalPaseoMcpServer(result)).toBe(false);
  });

  test("strips internal paseo MCP servers with or without query params and bearer headers", () => {
    const strippedNew = stripInternalPaseoMcpServer({
      ...BASE_CONFIG,
      mcpServers: {
        paseo: {
          type: "http",
          url: "http://127.0.0.1:6767/_internal/mcp/agents",
          headers: { Authorization: "Bearer secret-agent-token" },
        },
        custom: {
          type: "stdio",
          command: "custom-mcp",
        },
      },
    });
    expect(strippedNew.mcpServers).toEqual({
      custom: { type: "stdio", command: "custom-mcp" },
    });

    const strippedLegacy = stripInternalPaseoMcpServer({
      ...BASE_CONFIG,
      mcpServers: {
        paseo: {
          type: "http",
          url: "http://127.0.0.1:6767/mcp/agents?callerAgentId=agent-1",
          headers: { Authorization: "Bearer legacy-token" },
        },
      },
    });
    expect(strippedLegacy.mcpServers).toBeUndefined();
  });
});

describe("withPaseoReadOnlyGrants", () => {
  const injected = withRuntimePaseoMcpServer({
    config: BASE_CONFIG,
    agentId: "agent-1",
    mcpBaseUrl: "http://127.0.0.1:6767/mcp/agents",
    mcpAuthToken: null,
  }).mcpServers;

  test("preapproves Paseo's read-only tools on the injected server and keeps existing grants", () => {
    const existing = { kind: "mcp" as const, server: "prs", tool: "prs_list" };
    const tools = withPaseoReadOnlyGrants({ preapproved: [existing] }, injected)?.preapproved;

    expect(tools?.[0]).toEqual(existing);
    expect(tools).toContainEqual({ kind: "mcp", server: "paseo", tool: "list_agents" });
    expect(tools).not.toContainEqual({ kind: "mcp", server: "paseo", tool: "create_agent" });
    expect(tools).not.toContainEqual({ kind: "mcp", server: "paseo", tool: "send_agent_prompt" });
  });

  test("grants nothing to a user-configured server named paseo", () => {
    const userServer = { paseo: { type: "stdio" as const, command: "my-paseo" } };

    expect(withPaseoReadOnlyGrants(undefined, userServer)).toBeUndefined();
    expect(withPaseoReadOnlyGrants(undefined, undefined)).toBeUndefined();
  });
});
