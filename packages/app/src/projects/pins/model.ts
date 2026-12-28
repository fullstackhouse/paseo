/**
 * Pinned projects: a per-device shortlist of projects shown as cards at the top of the New
 * workspace screen, each one picking that project for the new workspace.
 *
 * Keyed by `SidebarProjectEntry.viewKey`, like project categories and the sidebar's project order,
 * so a pin follows a project across hosts. Array order is the display order: a new pin goes last,
 * and dragging a card rearranges it.
 */
export function togglePinnedProject(pinnedViewKeys: readonly string[], viewKey: string): string[] {
  return pinnedViewKeys.includes(viewKey)
    ? pinnedViewKeys.filter((key) => key !== viewKey)
    : [...pinnedViewKeys, viewKey];
}

/**
 * The pins after the shown ones were rearranged into `shownViewKeys`. Only some pins may be on
 * screen (see `selectPinnedProjects`), so those trade the slots they already hold and every hidden
 * pin keeps its own.
 */
export function reorderPinnedProjects(
  pinnedViewKeys: readonly string[],
  shownViewKeys: readonly string[],
): string[] {
  const pinned = new Set(pinnedViewKeys);
  const next = shownViewKeys.filter((key) => pinned.has(key));
  const shown = new Set(next);
  let slot = 0;
  return pinnedViewKeys.map((key) => (shown.has(key) ? next[slot++] : key));
}

/**
 * The pinned projects to show, in pin order. A pin whose project the host doesn't list (its
 * host is offline, or it was removed) is skipped rather than dropped, so it comes back with the
 * host. `matchesCategory` is the project category matcher; `null` shows every pin.
 */
export function selectPinnedProjects<Project extends { viewKey: string }>(input: {
  projects: readonly Project[];
  pinnedViewKeys: readonly string[];
  matchesCategory: ((viewKey: string) => boolean) | null;
}): Project[] {
  const byViewKey = new Map(input.projects.map((project) => [project.viewKey, project] as const));
  return input.pinnedViewKeys.flatMap((viewKey) => {
    const project = byViewKey.get(viewKey);
    if (!project) return [];
    if (input.matchesCategory && !input.matchesCategory(viewKey)) return [];
    return [project];
  });
}
