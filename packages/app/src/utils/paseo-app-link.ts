import {
  parseHostAgentRouteFromPathname,
  parseHostWorkspaceRouteFromPathname,
} from "@/utils/host-routes";

export type PaseoAppLink =
  | { kind: "workspace"; serverId: string; workspaceId: string; file?: string }
  | { kind: "agent"; serverId: string; agentId: string };

const APP_LINK_PATTERN = /^paseo:\/\/(h\/[^?#]*)(\?[^#]*)?/i;

/**
 * Reads a `paseo://h/<server>/workspace/<id>` or `paseo://h/<server>/agent/<id>` link. A workspace
 * link may name a file to open in it: `?file=<path>`, relative to the workspace. Agents
 * hand these out for files a person should read in Paseo, an HTML atlas for one, on any device.
 */
export function parsePaseoAppLink(url: string): PaseoAppLink | null {
  const match = APP_LINK_PATTERN.exec(url.trim());
  if (!match?.[1]) return null;
  const pathname = `/${match[1]}`;
  const workspace = parseHostWorkspaceRouteFromPathname(pathname);
  if (workspace) {
    const file = new URLSearchParams(match[2] ?? "").get("file")?.trim();
    return { kind: "workspace", ...workspace, ...(file ? { file } : {}) };
  }
  const agent = parseHostAgentRouteFromPathname(pathname);
  if (agent) return { kind: "agent", ...agent };
  return null;
}
