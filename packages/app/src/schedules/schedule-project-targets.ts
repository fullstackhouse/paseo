import type { ProjectSummary } from "@/utils/projects";
import { shortenPath } from "@/utils/shorten-path";

export const PROJECT_OPTION_PREFIX = "project:";

export interface ScheduleProjectTarget {
  optionId: string;
  serverId: string;
  serverName: string;
  projectViewKey: string;
  projectName: string;
  cwd: string;
  isGit: boolean;
}

export function buildProjectOptionId(serverId: string, projectViewKey: string): string {
  return `${PROJECT_OPTION_PREFIX}${serverId}:${projectViewKey}`;
}

/**
 * The project roots the schedule form can target: one per online host of each
 * project, keyed by (serverId, cwd). The schedules list reuses this set to name
 * a schedule's stored cwd; the two surfaces must agree on what "a project" is.
 */
export function buildScheduleProjectTargets(
  projects: readonly ProjectSummary[],
): ScheduleProjectTarget[] {
  const targets: ScheduleProjectTarget[] = [];
  for (const project of projects) {
    for (const host of project.hosts) {
      const cwd = host.repoRoot.trim();
      if (!host.isOnline || !cwd) {
        continue;
      }
      targets.push({
        optionId: buildProjectOptionId(host.serverId, project.viewKey),
        serverId: host.serverId,
        serverName: host.serverName,
        projectViewKey: project.viewKey,
        projectName: host.projectName,
        cwd,
        isGit: Boolean(host.gitRuntime),
      });
    }
  }
  return targets;
}

function projectNameKey(serverId: string, cwd: string): string {
  return `${serverId}:${cwd.trim()}`;
}

/** Map (serverId, cwd) -> project name for naming a schedule's stored cwd. */
export function buildProjectNameByCwd(
  targets: readonly ScheduleProjectTarget[],
): Map<string, string> {
  const byCwd = new Map<string, string>();
  for (const target of targets) {
    byCwd.set(projectNameKey(target.serverId, target.cwd), target.projectName);
  }
  return byCwd;
}

/** Where a schedule runs, as the list groups it. */
export interface ScheduleProjectPlacement {
  /** The project's name, else the folder's own name; null when the folder is unknown. */
  name: string | null;
  /** The shortened folder; null when only the project is known (a heartbeat's agent). */
  path: string | null;
  /** The folder is a project's own folder on its host. */
  isProjectRoot: boolean;
}

export const UNKNOWN_PROJECT_PLACEMENT: ScheduleProjectPlacement = {
  name: null,
  path: null,
  isProjectRoot: false,
};

/**
 * Place a stored cwd: a project root this client knows on this host is that project; any other
 * folder is named after itself, so it joins a project of the same name.
 */
export function placeScheduleFolder(input: {
  serverId: string;
  cwd: string;
  projectNameByCwd: ReadonlyMap<string, string>;
}): ScheduleProjectPlacement {
  const cwd = input.cwd.trim();
  if (!cwd) {
    return UNKNOWN_PROJECT_PLACEMENT;
  }
  const projectName = input.projectNameByCwd.get(projectNameKey(input.serverId, cwd));
  const path = shortenPath(cwd);
  if (projectName) {
    return { name: projectName, path, isProjectRoot: true };
  }
  const segments = cwd.split(/[\\/]/).filter((segment) => segment.length > 0);
  return { name: segments.at(-1) ?? cwd, path, isProjectRoot: false };
}
