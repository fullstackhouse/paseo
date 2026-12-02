import { normalizeWorkspacePath } from "@/utils/workspace-identity";

/** The local path a `file://` URL names, or null for any other URL. Drops the query and fragment. */
export function filePathFromFileUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!/^file:\/\//i.test(trimmed)) return null;
  let pathname: string;
  try {
    const parsed = new URL(trimmed);
    if (parsed.host && parsed.host !== "localhost") return null;
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  // `file:///C:/x` parses to `/C:/x`.
  const path = /^\/[A-Za-z]:\//.test(pathname) ? pathname.slice(1) : pathname;
  return path.length > 1 ? path : null;
}

export interface WorkspaceFileTarget {
  serverId: string;
  workspaceId: string;
  /** The file's path relative to the workspace directory. */
  path: string;
}

/**
 * The workspace whose directory holds `filePath`, and the file's path inside it. The deepest
 * directory wins, so a file in a worktree opens in the worktree's workspace, not the project root's.
 */
export function findWorkspaceForFile(
  filePath: string,
  hosts: Iterable<{
    serverId: string;
    workspaces: Iterable<{ id: string; workspaceDirectory: string }>;
  }>,
): WorkspaceFileTarget | null {
  const file = normalizeWorkspacePath(filePath);
  if (!file) return null;
  let best: (WorkspaceFileTarget & { depth: number }) | null = null;
  for (const host of hosts) {
    for (const workspace of host.workspaces) {
      const directory = normalizeWorkspacePath(workspace.workspaceDirectory);
      if (!directory || !file.startsWith(directory === "/" ? "/" : `${directory}/`)) continue;
      if (best && best.depth >= directory.length) continue;
      const path = file.slice(directory === "/" ? 1 : directory.length + 1);
      best = { serverId: host.serverId, workspaceId: workspace.id, path, depth: directory.length };
    }
  }
  if (!best) return null;
  return { serverId: best.serverId, workspaceId: best.workspaceId, path: best.path };
}
