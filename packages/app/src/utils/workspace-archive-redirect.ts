import type { Href } from "expo-router";
import type { ActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import type { SidebarShortcutWorkspaceTarget } from "@/utils/sidebar-shortcuts";
import { buildWorkspaceArchiveRedirectRoute } from "@/utils/workspace-archive-navigation";

export interface RedirectIfArchivingActiveWorkspaceInput {
  serverId: string;
  workspaceId: string;
  activeWorkspaceSelection: ActiveWorkspaceSelection | null;
  /** Other workspaces archived with this one, which the redirect must not land on. */
  alsoArchiving?: readonly SidebarShortcutWorkspaceTarget[];
  /** "sidebar" for an archive started in the compact sidebar overlay: the next workspace opens behind it and the sidebar stays open. */
  surface?: "sidebar";
}

export interface RedirectIfArchivingActiveWorkspaceDeps {
  navigateToRoute: (route: Href) => void;
  navigateToWorkspace: (target: SidebarShortcutWorkspaceTarget, surface?: "sidebar") => void;
  readWorkspaces: (serverId: string) => Iterable<WorkspaceDescriptor>;
  /** The sidebar's visible workspaces, in order. */
  readSidebarTargets: () => readonly SidebarShortcutWorkspaceTarget[];
}

function sameTarget(a: SidebarShortcutWorkspaceTarget, b: SidebarShortcutWorkspaceTarget): boolean {
  return a.serverId === b.serverId && a.workspaceId === b.workspaceId;
}

/**
 * The sidebar row below the archived one, or above it when it was last. Skips rows that are
 * archiving too. Null when the archived workspace is not in the sidebar or nothing else is.
 */
export function pickWorkspaceAfterArchive(input: {
  archived: SidebarShortcutWorkspaceTarget;
  targets: readonly SidebarShortcutWorkspaceTarget[];
  isArchiving: (target: SidebarShortcutWorkspaceTarget) => boolean;
}): SidebarShortcutWorkspaceTarget | null {
  const index = input.targets.findIndex((target) => sameTarget(target, input.archived));
  if (index < 0) {
    return null;
  }
  const isCandidate = (target: SidebarShortcutWorkspaceTarget) =>
    !sameTarget(target, input.archived) && !input.isArchiving(target);
  const below = input.targets.slice(index + 1).find(isCandidate);
  if (below) {
    return below;
  }
  return input.targets.slice(0, index).findLast(isCandidate) ?? null;
}

export function redirectIfArchivingActiveWorkspace(
  input: RedirectIfArchivingActiveWorkspaceInput,
  deps: RedirectIfArchivingActiveWorkspaceDeps,
): boolean {
  if (
    input.activeWorkspaceSelection?.serverId !== input.serverId ||
    input.activeWorkspaceSelection.workspaceId !== input.workspaceId
  ) {
    return false;
  }

  const alsoArchiving = input.alsoArchiving ?? [];
  const next = pickWorkspaceAfterArchive({
    archived: { serverId: input.serverId, workspaceId: input.workspaceId },
    targets: deps.readSidebarTargets(),
    isArchiving: (target) =>
      alsoArchiving.some((other) => sameTarget(other, target)) ||
      Array.from(deps.readWorkspaces(target.serverId)).some(
        (workspace) => workspace.id === target.workspaceId && workspace.archivingAt !== null,
      ),
  });
  if (next) {
    deps.navigateToWorkspace(next, input.surface);
    return true;
  }

  deps.navigateToRoute(
    buildWorkspaceArchiveRedirectRoute({
      serverId: input.serverId,
      archivedWorkspaceId: input.workspaceId,
      workspaces: deps.readWorkspaces(input.serverId),
    }),
  );
  return true;
}
