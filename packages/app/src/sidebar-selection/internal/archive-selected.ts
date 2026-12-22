import type { ToastApi } from "@/components/toast-host";
import type { CheckoutStatusClient } from "@/git/checkout-status-cache";
import {
  buildWorktreeArchiveRiskReasons,
  readWorktreeArchiveRisk,
  type WorktreeArchiveRisk,
} from "@/git/worktree-archive-warning";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import { i18n } from "@/i18n/i18next";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import type { ActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { redirectIfArchivingActiveWorkspace } from "@/utils/sidebar-workspace-archive-redirect";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import {
  archiveWorkspacesWithUndo,
  hasUndoableWorkspaceArchive,
  presentWorkspaceDirectoryLeftBehindNotice,
  supportsWorkspaceArchiveUndo,
  type UndoableWorkspaceArchiveClient,
  type UndoableWorkspaceArchiveEntryInput,
  type WorkspaceArchiveBatch,
  type WorkspaceArchiveBatchResult,
} from "@/workspace/archive-undo";
import {
  confirmWorkspaceArchiveWarnings,
  describeWorkspaceArchiveWarning,
  inspectWorkspaceArchiveWarnings,
  supportsWorkspaceArchiveWarnings,
  type WorkspaceArchiveInspectClient,
} from "@/workspace/archive-warnings";
import {
  archiveWorkspaceOptimistically,
  WorkspaceArchiveBlockedError,
  type WorkspaceArchiveTarget,
  onDirectoryLeftBehindLater,
} from "@/workspace/workspace-archive";
import { getCurrentWorkspaceArchiveImpact } from "@/workspace/archive-impact";
import {
  archiveGroupKey,
  readCloseBlock,
  readWorkspaceOpenPullRequests,
  sendCloseRequest,
  type CloseRequestOutcome,
} from "@/workspace/archive-close-request";
import type { ArchiveCloseBlock, ArchiveOpenPullRequest } from "@/workspace/archive-open-pr";
import {
  requestArchivePrConfirmation,
  type ArchivePrGroup,
} from "@/workspace/archive-pr-confirmation";

export interface BulkArchiveClient
  extends UndoableWorkspaceArchiveClient, CheckoutStatusClient, WorkspaceArchiveInspectClient {}

/** SPEC-015 A4-s6: the selection's open PRs, the sheet that lists them, and the agent's close. */
export interface BulkArchivePullRequests {
  read: (workspace: WorkspaceArchiveTarget) => ArchiveOpenPullRequest[];
  closeBlock: (workspace: WorkspaceArchiveTarget) => ArchiveCloseBlock | null;
  confirm: typeof requestArchivePrConfirmation;
  sendClose: typeof sendCloseRequest;
}

export interface BulkArchiveWorkspacesDeps {
  getClient: (serverId: string) => BulkArchiveClient | null;
  supportsUndo: (serverId: string) => boolean;
  supportsArchiveWarnings: (serverId: string) => boolean;
  readWorktreeRisk: typeof readWorktreeArchiveRisk;
  confirmArchiveWarnings: typeof confirmWorkspaceArchiveWarnings;
  archiveWithUndo: typeof archiveWorkspacesWithUndo;
  archiveWithoutUndo: typeof archiveWorkspaceOptimistically;
  hasActiveUndo: () => boolean;
  purgeWorkspaceState: (workspace: WorkspaceArchiveTarget) => void;
  /** `batch` is every workspace this archive takes, so the redirect skips them all. */
  redirectActiveWorkspace: (
    workspace: WorkspaceArchiveTarget,
    batch: readonly WorkspaceArchiveTarget[],
  ) => void;
  pullRequests: BulkArchivePullRequests;
}

function defaultPurgeWorkspaceState(workspace: WorkspaceArchiveTarget): void {
  const workspaceKey = buildWorkspaceTabPersistenceKey(workspace);
  if (workspaceKey) {
    useWorkspaceLayoutStore.getState().purgeWorkspace(workspaceKey);
  }
}

export function createDefaultBulkArchiveDeps(
  getActiveWorkspaceSelection: () => ActiveWorkspaceSelection | null,
  /** True on a compact layout, where the sidebar overlays the workspace and should stay open. */
  isCompactLayout: () => boolean,
): BulkArchiveWorkspacesDeps {
  return {
    getClient: (serverId) => getHostRuntimeStore().getClient(serverId),
    supportsUndo: supportsWorkspaceArchiveUndo,
    supportsArchiveWarnings: supportsWorkspaceArchiveWarnings,
    readWorktreeRisk: readWorktreeArchiveRisk,
    confirmArchiveWarnings: confirmWorkspaceArchiveWarnings,
    archiveWithUndo: archiveWorkspacesWithUndo,
    archiveWithoutUndo: archiveWorkspaceOptimistically,
    hasActiveUndo: hasUndoableWorkspaceArchive,
    purgeWorkspaceState: defaultPurgeWorkspaceState,
    redirectActiveWorkspace: (workspace, batch) => {
      redirectIfArchivingActiveWorkspace({
        serverId: workspace.serverId,
        workspaceId: workspace.workspaceId,
        activeWorkspaceSelection: getActiveWorkspaceSelection(),
        alsoArchiving: batch,
        surface: isCompactLayout() ? "sidebar" : undefined,
      });
    },
    pullRequests: {
      read: readWorkspaceOpenPullRequests,
      closeBlock: readCloseBlock,
      confirm: requestArchivePrConfirmation,
      sendClose: sendCloseRequest,
    },
  };
}

function formatArchiveFailureMessage(failures: ReadonlyArray<{ error: unknown }>): string {
  if (failures.length > 1) {
    return i18n.t("sidebar.workspace.toasts.archiveMultipleFailed", { count: failures.length });
  }
  const error = failures[0]?.error;
  return error instanceof Error ? error.message : i18n.t("sidebar.workspace.toasts.archiveFailed");
}

interface ResolvedWorkspaceTarget {
  entry: SidebarWorkspaceEntry;
  client: BulkArchiveClient;
}

/** One selected workspace, what archiving it would lose, and whether to archive it anyway. */
interface PlannedWorkspaceArchive extends ResolvedWorkspaceTarget {
  /** In the user's words. Empty when nothing warns. */
  reasons: string[];
  force: boolean;
}

interface PlannedArchiveFailure {
  item: PlannedWorkspaceArchive;
  error: unknown;
}

function groupByHost(
  items: readonly ResolvedWorkspaceTarget[],
): Map<string, ResolvedWorkspaceTarget[]> {
  const groups = new Map<string, ResolvedWorkspaceTarget[]>();
  for (const item of items) {
    const group = groups.get(item.entry.serverId);
    if (group) {
      group.push(item);
    } else {
      groups.set(item.entry.serverId, [item]);
    }
  }
  return groups;
}

/**
 * Asks each host once about its whole part of the selection, so two selected workspaces on one
 * worktree are judged together. A warned workspace is forced once the user confirms.
 */
async function planWithHostWarnings(
  items: readonly ResolvedWorkspaceTarget[],
): Promise<PlannedWorkspaceArchive[]> {
  const groups = await Promise.all(
    [...groupByHost(items).values()].map(async (group) => {
      const warnings = await inspectWorkspaceArchiveWarnings(
        group[0]!.client,
        group.map(({ entry }) => entry.workspaceId),
      );
      return group.map((item): PlannedWorkspaceArchive => {
        const workspaceWarnings = warnings.get(item.entry.workspaceId) ?? [];
        return {
          ...item,
          reasons: workspaceWarnings.map(describeWorkspaceArchiveWarning),
          force: workspaceWarnings.length > 0,
        };
      });
    }),
  );
  return groups.flat();
}

/**
 * COMPAT(workspaceArchiveWarnings): hosts before v0.22.0 do not check archives. The app reads git
 * status and running agents itself and forces only a dirty worktree. Remove after 2027-06-15.
 */
async function planWithClientChecks(
  items: readonly ResolvedWorkspaceTarget[],
  readWorktreeRisk: BulkArchiveWorkspacesDeps["readWorktreeRisk"],
): Promise<PlannedWorkspaceArchive[]> {
  return Promise.all(
    items.map(async (item): Promise<PlannedWorkspaceArchive> => {
      const { entry } = item;
      const { runningAgentCount } = getCurrentWorkspaceArchiveImpact({
        serverId: entry.serverId,
        workspaceId: entry.workspaceId,
      });
      const worktreeRisk: WorktreeArchiveRisk =
        entry.workspaceKind === "worktree"
          ? {
              diffStat: entry.diffStat,
              ...(await readWorktreeRisk(item.client, entry.workspaceDirectory)),
            }
          : {};
      return {
        ...item,
        reasons: buildWorktreeArchiveRiskReasons({ ...worktreeRisk, runningAgentCount }),
        force: worktreeRisk.isDirty === true,
      };
    }),
  );
}

async function planBulkArchive(
  items: readonly ResolvedWorkspaceTarget[],
  deps: BulkArchiveWorkspacesDeps,
): Promise<PlannedWorkspaceArchive[]> {
  const checkedByHost = items.filter((item) => deps.supportsArchiveWarnings(item.entry.serverId));
  const checkedByApp = items.filter((item) => !deps.supportsArchiveWarnings(item.entry.serverId));
  const planned = (
    await Promise.all([
      planWithHostWarnings(checkedByHost),
      planWithClientChecks(checkedByApp, deps.readWorktreeRisk),
    ])
  ).flat();
  // Keep the selection's order, so the dialog lists workspaces as the user sees them.
  const plannedByEntry = new Map(planned.map((item) => [item.entry, item]));
  return items.map((item) => plannedByEntry.get(item.entry)!);
}

function listWarnedWorkspaces(items: readonly PlannedWorkspaceArchive[]) {
  return items
    .filter((item) => item.reasons.length > 0)
    .map((item) => ({ workspaceName: item.entry.name, reasons: item.reasons }));
}

function toTarget(entry: SidebarWorkspaceEntry): WorkspaceArchiveTarget {
  return { serverId: entry.serverId, workspaceId: entry.workspaceId };
}

/**
 * SPEC-015 A4-s6: with open PRs in the selection, the archive asks in the PR sheet instead: every
 * workspace's warnings as today, then the open PRs under each workspace's name, in selection order.
 * A workspace with PRs ticked goes to its own agent, which closes them and archives it, so the app
 * leaves it out. Resolves the workspaces the app still archives and how each close request went
 * (reported once the archive's own result is in), or null when the owner cancels; the selection
 * unchanged when nothing is open, for the plain warnings dialog.
 */
async function confirmWithOpenPullRequests(input: {
  planned: readonly PlannedWorkspaceArchive[];
  deps: BulkArchiveWorkspacesDeps;
}): Promise<{
  toArchive: PlannedWorkspaceArchive[];
  asked: boolean;
  closes: PlannedClose[];
} | null> {
  const { planned, deps } = input;
  const groups: ArchivePrGroup[] = [];
  for (const item of planned) {
    const workspace = toTarget(item.entry);
    const pullRequests = deps.pullRequests.read(workspace);
    if (pullRequests.length === 0) continue;
    groups.push({
      key: archiveGroupKey(workspace),
      heading: item.entry.name,
      pullRequests,
      closeBlock: deps.pullRequests.closeBlock(workspace),
    });
  }
  if (groups.length === 0) return { toArchive: [...planned], asked: false, closes: [] };
  const decision = await deps.pullRequests.confirm({
    title: i18n.t("workspace.git.actions.archiveWarning.bulkTitle", { count: planned.length }),
    reasons: listWarnedWorkspaces(planned).map((workspace) =>
      i18n.t("workspace.git.actions.archiveWarning.bulkWorkspaceReason", {
        workspaceName: workspace.workspaceName,
        reason: workspace.reasons.join(", "),
      }),
    ),
    groups,
  });
  if (decision.kind === "cancel") return null;
  const toArchive: PlannedWorkspaceArchive[] = [];
  const sends: Promise<PlannedClose>[] = [];
  for (const item of planned) {
    const workspace = toTarget(item.entry);
    const ticked = decision.ticked.get(archiveGroupKey(workspace));
    if (!ticked) {
      toArchive.push(item);
      continue;
    }
    sends.push(
      deps.pullRequests
        .sendClose({ workspace, pullRequests: ticked, force: item.force })
        .then((outcome) => ({ item, prCount: ticked.length, outcome })),
    );
  }
  return { toArchive, asked: true, closes: await Promise.all(sends) };
}

/** A workspace whose ticked PRs went to its agent, and how that went. */
interface PlannedClose {
  item: PlannedWorkspaceArchive;
  prCount: number;
  outcome: CloseRequestOutcome;
}

/** Failed close requests, as archive failures: the workspace stayed, so the owner must hear why. */
function closeFailures(closes: readonly PlannedClose[]): PlannedArchiveFailure[] {
  const failures: PlannedArchiveFailure[] = [];
  for (const { item, outcome } of closes) {
    if (outcome.kind === "failed") failures.push({ item, error: new Error(outcome.message) });
  }
  return failures;
}

/**
 * One line for every close request that went out (or already had), on the app's toast while the
 * sidebar's shows the archive's Undo.
 */
function reportCloseRequests(input: {
  closes: readonly PlannedClose[];
  toast: ToastApi;
  fallbackErrorToast?: ToastApi;
}): void {
  let prCount = 0;
  for (const { prCount: count, outcome } of input.closes) {
    if (outcome.kind !== "failed") prCount += count;
  }
  if (prCount === 0) return;
  (input.fallbackErrorToast ?? input.toast).show(
    i18n.t("workspace.git.actions.archiveWarning.closeSentBulk", { count: prCount }),
    { variant: "success" },
  );
}

type ArchiveWithUndo = (
  entries: readonly UndoableWorkspaceArchiveEntryInput[],
) => Promise<WorkspaceArchiveBatchResult>;

interface PlannedArchiveResult {
  failures: PlannedArchiveFailure[];
  /** The Undo batch these archives went into. A retry joins it. */
  batch: WorkspaceArchiveBatch;
}

function directoryDepth(directory: string): number {
  return directory
    .replaceAll("\\", "/")
    .split("/")
    .filter((segment) => segment.length > 0).length;
}

/**
 * Orders nested child workspaces before their enclosing ancestor so a bulk archive of a managed
 * directory and a workspace nested inside it removes the child reference before the parent checks
 * whether its folder can be disposed. Equal-depth siblings keep their selection order.
 */
function sortDeeperPathsFirst(
  items: readonly PlannedWorkspaceArchive[],
): PlannedWorkspaceArchive[] {
  return [...items].sort(
    (left, right) =>
      directoryDepth(right.entry.workspaceDirectory) -
      directoryDepth(left.entry.workspaceDirectory),
  );
}

/**
 * Archives the planned workspaces. `archiveWithUndo` starts their Undo batch, or adds them to an
 * earlier one.
 */
async function archivePlanned(input: {
  items: readonly PlannedWorkspaceArchive[];
  archiveWithUndo: ArchiveWithUndo;
  toast: ToastApi;
  deps: BulkArchiveWorkspacesDeps;
}): Promise<PlannedArchiveResult> {
  const { items, toast, deps } = input;
  const ordered = sortDeeperPathsFirst(items);
  const undoable = ordered.filter((item) => deps.supportsUndo(item.entry.serverId));
  const legacy = ordered.filter((item) => !deps.supportsUndo(item.entry.serverId));

  const failures: PlannedArchiveFailure[] = [];
  let batch: WorkspaceArchiveBatch = {
    showPartialFailure: () => false,
    archiveMore: input.archiveWithUndo,
  };

  await Promise.all([
    undoable.length > 0
      ? (async () => {
          const result = await input.archiveWithUndo(
            undoable.map(({ entry, client, force }) => {
              const workspace = toTarget(entry);
              return {
                client,
                workspace,
                force,
                onArchiveCommitted: () => deps.purgeWorkspaceState(workspace),
              };
            }),
          );
          for (const failure of result.failures) {
            const item = undoable.find(
              ({ entry }) =>
                entry.serverId === failure.workspace.serverId &&
                entry.workspaceId === failure.workspace.workspaceId,
            );
            if (item) failures.push({ item, error: failure.error });
          }
          batch = result;
        })()
      : Promise.resolve(),
    // COMPAT(workspaceArchiveUndo): hosts before v0.15.3 cannot undo; remove after 2027-05-06.
    ...legacy.map(async (item) => {
      const workspace = toTarget(item.entry);
      try {
        const outcome = await deps.archiveWithoutUndo({
          client: item.client,
          workspace,
          force: item.force,
        });
        if (outcome.status === "archived" && outcome.directoryLeftBehind) {
          presentWorkspaceDirectoryLeftBehindNotice(toast, outcome.directoryLeftBehind);
        }
        onDirectoryLeftBehindLater(outcome, (directory) =>
          presentWorkspaceDirectoryLeftBehindNotice(toast, directory),
        );
        deps.purgeWorkspaceState(workspace);
      } catch (error) {
        failures.push({ item, error });
      }
    }),
  ]);

  return { failures, batch };
}

function reportArchiveFailures(input: {
  failures: readonly PlannedArchiveFailure[];
  showPartialFailure: (message: string) => boolean;
  toast: ToastApi;
  fallbackErrorToast?: ToastApi;
  deps: BulkArchiveWorkspacesDeps;
}): void {
  if (input.failures.length === 0) return;
  const errorMessage = formatArchiveFailureMessage(input.failures);
  if (input.showPartialFailure(errorMessage)) return;
  // If a newer batch now owns the sidebar Undo toast, surface this older failure on the
  // app-level toast instead of displacing the active Undo window and purging its layouts.
  const errorToast = input.deps.hasActiveUndo()
    ? (input.fallbackErrorToast ?? input.toast)
    : input.toast;
  errorToast.error(errorMessage);
}

export async function archiveSelectedWorkspaces(input: {
  workspaces: readonly SidebarWorkspaceEntry[];
  toast: ToastApi;
  fallbackErrorToast?: ToastApi;
  onArchiveStarted: () => void;
  deps: BulkArchiveWorkspacesDeps;
}): Promise<boolean> {
  const { workspaces, toast, fallbackErrorToast, onArchiveStarted, deps } = input;
  if (workspaces.length === 0) return false;

  const resolved: ResolvedWorkspaceTarget[] = [];
  for (const entry of workspaces) {
    const client = deps.getClient(entry.serverId);
    if (!client) {
      toast.error(i18n.t("sidebar.workspace.toasts.hostDisconnected"));
      return false;
    }
    resolved.push({ entry, client });
  }

  let planned: PlannedWorkspaceArchive[];
  try {
    planned = await planBulkArchive(resolved, deps);
  } catch (error) {
    toast.error(
      error instanceof Error ? error.message : i18n.t("sidebar.workspace.toasts.archiveFailed"),
    );
    return false;
  }

  const withPullRequests = await confirmWithOpenPullRequests({ planned, deps });
  if (!withPullRequests) return false;
  const warned = listWarnedWorkspaces(planned);
  if (!withPullRequests.asked && warned.length > 0) {
    const confirmed = await deps.confirmArchiveWarnings({
      totalCount: planned.length,
      workspaces: warned,
    });
    if (!confirmed) {
      return false;
    }
  }
  planned = withPullRequests.toArchive;
  const { closes } = withPullRequests;
  const failedCloses = closeFailures(closes);
  reportCloseRequests({ closes, toast, fallbackErrorToast });
  if (planned.length === 0) {
    reportArchiveFailures({
      failures: failedCloses,
      showPartialFailure: () => false,
      toast,
      fallbackErrorToast,
      deps,
    });
    return failedCloses.length === 0;
  }

  // Redirect before optimistic removal hides the active workspace from the session store.
  const batch = planned.map(({ entry }) => toTarget(entry));
  for (const target of batch) {
    deps.redirectActiveWorkspace(target, batch);
  }

  onArchiveStarted();

  const first = await archivePlanned({
    items: planned,
    archiveWithUndo: (entries) => deps.archiveWithUndo({ entries, toast }),
    toast,
    deps,
  });
  const blocked: PlannedWorkspaceArchive[] = [];
  // A close request that failed left its workspace in place: report it with the archive's own
  // failures, after the Undo toast is up, so that toast can't hide it.
  const failed: PlannedArchiveFailure[] = [...failedCloses];
  for (const failure of first.failures) {
    if (failure.error instanceof WorkspaceArchiveBlockedError) {
      blocked.push({
        ...failure.item,
        reasons: failure.error.warnings.map(describeWorkspaceArchiveWarning),
        force: true,
      });
    } else {
      failed.push(failure);
    }
  }
  reportArchiveFailures({
    failures: failed,
    showPartialFailure: first.batch.showPartialFailure,
    toast,
    fallbackErrorToast,
    deps,
  });
  if (blocked.length === 0) {
    return failed.length === 0;
  }

  // Something changed on the host after the inspect. The blocked rows are back; ask again with
  // the host's new warnings.
  const confirmed = await deps.confirmArchiveWarnings({
    totalCount: blocked.length,
    workspaces: listWarnedWorkspaces(blocked),
  });
  if (!confirmed) {
    return false;
  }
  // The retry joins the first batch's Undo, so one Undo still restores the whole selection.
  const retry = await archivePlanned({
    items: blocked,
    archiveWithUndo: first.batch.archiveMore,
    toast,
    deps,
  });
  reportArchiveFailures({
    failures: retry.failures,
    showPartialFailure: retry.batch.showPartialFailure,
    toast,
    fallbackErrorToast,
    deps,
  });
  return failed.length === 0 && retry.failures.length === 0;
}
