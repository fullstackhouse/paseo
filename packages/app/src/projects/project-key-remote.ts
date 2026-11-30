export interface ProjectKeyRemote {
  host: string;
  path: string;
}

const REMOTE_PREFIX = "remote:";
const SUBDIR_MARKER = "#subdir:";

/**
 * The git remote a project key was derived from, or `null` for local-path keys.
 *
 * The daemon builds remote keys as `remote:<host[:port]>/<path>[#subdir:<dir>]`
 * (packages/server/src/server/project-key.ts) and lower-cases GitHub paths.
 */
export function parseProjectKeyRemote(
  projectKey: string | null | undefined,
): ProjectKeyRemote | null {
  if (!projectKey?.startsWith(REMOTE_PREFIX)) return null;
  const withoutPrefix = projectKey.slice(REMOTE_PREFIX.length);
  const subdirIndex = withoutPrefix.indexOf(SUBDIR_MARKER);
  const location = subdirIndex >= 0 ? withoutPrefix.slice(0, subdirIndex) : withoutPrefix;
  const slashIndex = location.indexOf("/");
  if (slashIndex <= 0) return null;
  const host = location.slice(0, slashIndex);
  const path = location.slice(slashIndex + 1);
  if (path.length === 0) return null;
  return { host, path };
}
