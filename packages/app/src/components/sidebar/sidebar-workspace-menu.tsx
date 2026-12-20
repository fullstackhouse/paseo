import {
  useCallback,
  useMemo,
  type ComponentProps,
  type PropsWithChildren,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { GestureResponderEvent, PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import AlarmClock from "lucide-react-native/icons/alarm-clock";
import AlarmClockOff from "lucide-react-native/icons/alarm-clock-off";
import Archive from "lucide-react-native/icons/archive";
import ArrowRightLeft from "lucide-react-native/icons/arrow-right-left";
import CheckSquare from "lucide-react-native/icons/square-check-big";
import Circle from "lucide-react-native/icons/circle";
import CircleCheck from "lucide-react-native/icons/circle-check";
import Copy from "lucide-react-native/icons/copy";
import MoreVertical from "lucide-react-native/icons/ellipsis-vertical";
import Pencil from "lucide-react-native/icons/pencil";
import Pin from "lucide-react-native/icons/pin";
import PinOff from "lucide-react-native/icons/pin-off";
import Tag from "lucide-react-native/icons/tag";
import { PressHighlight } from "@/components/ui/press-highlight";
import { isWeb } from "@/constants/platform";
import { usePointerCapabilities } from "@/hooks/pointer-capabilities";
import { getForgePresentation, normalizeForge } from "@/git/forge";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import { useAppSettings } from "@/hooks/use-settings";
import { densityIconProps } from "@/styles/density";
import type { Theme } from "@/styles/theme";
import type { ShortcutKey } from "@/utils/format-shortcut";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Shortcut } from "@/components/ui/shortcut";
import { OpenInFileManagerMenuItem } from "@/workspace/open-in-file-manager/menu-item";
import { resolveSidebarWorkspaceAccessibilityLabel } from "@/components/sidebar/sidebar-workspace-title";
import { bySizing } from "@/components/ui/control-geometry";
import { trailingRailMargin } from "@/components/sidebar/sidebar-metrics";
import {
  workspaceServiceLabelKey,
  type WorkspaceServiceSummary,
} from "@/components/sidebar/workspace-meta-row";
import {
  useWorkspaceLabelMenuPages,
  WORKSPACE_LABEL_PAGE_ID,
  type WorkspaceLabelTarget,
} from "@/workspace-labels/picker";
import {
  useSetWorkspaceSnooze,
  useWorkspaceSnoozeMenuPages,
  WORKSPACE_SNOOZE_PAGE_ID,
  type SnoozeTarget,
} from "@/workspace/snooze/menu";
import { useHostFeature } from "@/runtime/host-features";
import {
  useWorkspaceMoveMenuPages,
  useWorkspaceMoveTarget,
  WORKSPACE_MOVE_PAGE_ID,
} from "@/workspace/manual-group/menu";
import { useSessionStore } from "@/stores/session-store";

const foregroundColorMapping = (theme: Theme) => ({ color: theme.colors.foreground });
const foregroundMutedColorMapping = (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
});

const ThemedMoreVertical = withUnistyles(MoreVertical);
/** Larger on touch so the kebab is an easy tap target. */
const KEBAB_BOX = { touch: 32, pointer: 18 };
/** Trimmed top slop prevents overlap with the touch project '+' button immediately above. */
const KEBAB_HIT_SLOP = { top: 4, bottom: 8, left: 8, right: 8 } as const;
const ThemedCopy = withUnistyles(Copy);
const ThemedArchive = withUnistyles(Archive);
const ThemedCheckSquare = withUnistyles(CheckSquare);
const ThemedCircle = withUnistyles(Circle);
const ThemedPencil = withUnistyles(Pencil);
const ThemedCircleCheck = withUnistyles(CircleCheck);
const ThemedPin = withUnistyles(Pin);
const ThemedPinOff = withUnistyles(PinOff);
const ThemedTag = withUnistyles(Tag);
const ThemedAlarmClock = withUnistyles(AlarmClock);
const ThemedAlarmClockOff = withUnistyles(AlarmClockOff);
const ThemedArrowRightLeft = withUnistyles(ArrowRightLeft);

const copyLeadingIcon = <ThemedCopy size={14} uniProps={foregroundMutedColorMapping} />;
const renameLeadingIcon = <ThemedPencil size={14} uniProps={foregroundMutedColorMapping} />;
const markAsReadLeadingIcon = (
  <ThemedCircleCheck size={14} uniProps={foregroundMutedColorMapping} />
);
const markAsUnreadLeadingIcon = <ThemedCircle size={14} uniProps={foregroundMutedColorMapping} />;
const selectLeadingIcon = <ThemedCheckSquare size={14} uniProps={foregroundMutedColorMapping} />;
const archiveLeadingIcon = <ThemedArchive size={14} uniProps={foregroundMutedColorMapping} />;
const pinLeadingIcon = <ThemedPin size={14} uniProps={foregroundMutedColorMapping} />;
const unpinLeadingIcon = <ThemedPinOff size={14} uniProps={foregroundMutedColorMapping} />;
const snoozeLeadingIcon = <ThemedAlarmClock size={14} uniProps={foregroundMutedColorMapping} />;
const wakeLeadingIcon = <ThemedAlarmClockOff size={14} uniProps={foregroundMutedColorMapping} />;
const moveLeadingIcon = <ThemedArrowRightLeft size={14} uniProps={foregroundMutedColorMapping} />;

/** Pointer-only, so it is always the kebab's pointer size. */
const ARCHIVE_BUTTON_SIZE = 18;
/** Keeps a press aimed at the kebab from landing on the one-click archive. */
const ARCHIVE_BUTTON_KEBAB_GAP = 8;
/** The width the archive button and its gap take up left of the kebab. */
export const ARCHIVE_BUTTON_FOOTPRINT = ARCHIVE_BUTTON_SIZE + ARCHIVE_BUTTON_KEBAB_GAP;

const triggerIconProps = densityIconProps("sm", foregroundMutedColorMapping);
const triggerIconHoveredProps = densityIconProps("sm", foregroundColorMapping);

function renderTriggerIcon({ hovered }: { hovered?: boolean }) {
  return <ThemedMoreVertical uniProps={hovered ? triggerIconHoveredProps : triggerIconProps} />;
}

function renderArchiveIcon({ hovered }: PressableStateCallbackType & { hovered?: boolean }) {
  return <ThemedArchive uniProps={hovered ? triggerIconHoveredProps : triggerIconProps} />;
}

/** One-click archive beside the kebab, for pointer rows that reveal it on hover. */
export function SidebarWorkspaceArchiveButton({
  workspaceKey,
  onArchive,
}: {
  workspaceKey: string;
  onArchive: () => void;
}) {
  const { t } = useTranslation();
  return (
    <PressHighlight
      hitSlop={4}
      style={archiveButtonStyle}
      onPress={onArchive}
      accessibilityRole={isWeb ? undefined : "button"}
      accessibilityLabel={t("sidebar.workspace.actions.archiveWorkspace")}
      testID={`sidebar-workspace-archive-button-${workspaceKey}`}
    >
      {renderArchiveIcon}
    </PressHighlight>
  );
}

export interface SidebarWorkspaceMenuProps {
  workspaceKey: string;
  serverId?: string;
  workspaceId?: string;
  workspaceLabels?: readonly string[];
  onCopyPath?: () => void;
  onCopyBranchName?: () => void;
  onRename?: () => void;
  onMarkAsRead?: () => void;
  onMarkAsUnread?: () => void;
  onSelectWorkspace?: () => void;
  onArchive: () => void;
  archiveLabel?: string;
  archiveStatus?: "idle" | "pending" | "success";
  archivePendingLabel?: string;
  archiveShortcutKeys?: ShortcutKey[][] | null;
  isPinned?: boolean;
  onTogglePin?: () => void;
  openInFileManagerPath?: string | null;
  /**
   * Lifted so the row that reveals the kebab can keep it mounted while its menu is up. See
   * `useOpenKebabMenuVisibility`.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface SidebarWorkspaceMenuItemsProps extends Omit<
  SidebarWorkspaceMenuProps,
  "onArchive" | "open" | "onOpenChange"
> {
  onArchive?: () => void;
}

type MenuSurface = "context" | "dropdown";

// Read here rather than threaded through every row: the menu already knows which workspace it is.
function useWorkspaceSnoozeTarget(
  serverId: string | undefined,
  workspaceId: string | undefined,
): { target: SnoozeTarget | null; isSnoozed: boolean } {
  const supported = useHostFeature(serverId, "workspaceSnooze");
  const canContinue = useHostFeature(serverId, "workspaceSnoozeWakePrompt");
  const isSnoozed = useSessionStore((state) =>
    serverId && workspaceId
      ? state.sessions[serverId]?.workspaces?.get(workspaceId)?.snoozedAt != null
      : false,
  );
  const target = useMemo(
    () => (supported && serverId && workspaceId ? { serverId, workspaceId, canContinue } : null),
    [canContinue, supported, serverId, workspaceId],
  );
  return { target, isSnoozed };
}

/**
 * The submenu pages of a row's menu. The FSH snooze and Move to pages read the workspace's live
 * status, so they subscribe only while the menu is open: a closed menu must not re-render its row
 * on every status change, as the hidden sidebar holds its rows still.
 */
function useWorkspaceMenuPages(
  serverId: string | undefined,
  workspaceId: string | undefined,
  labelTarget: WorkspaceLabelTarget | null,
  open: boolean,
) {
  const labelPages = useWorkspaceLabelMenuPages(labelTarget);
  const liveServerId = open ? serverId : undefined;
  const liveWorkspaceId = open ? workspaceId : undefined;
  const { target } = useWorkspaceSnoozeTarget(liveServerId, liveWorkspaceId);
  const snoozePages = useWorkspaceSnoozeMenuPages(target);
  const canMove = useHostFeature(liveServerId, "workspaceManualGroup");
  const moveTarget = useWorkspaceMoveTarget(liveServerId, liveWorkspaceId, canMove);
  const movePages = useWorkspaceMoveMenuPages(moveTarget);
  return useMemo(
    () => [...movePages, ...labelPages, ...snoozePages],
    [labelPages, movePages, snoozePages],
  );
}

function WorkspaceMenuItem({
  surface,
  children,
  ...props
}: PropsWithChildren<
  Omit<ComponentProps<typeof DropdownMenuItem>, "children"> & { surface: MenuSurface }
>) {
  if (surface === "context") {
    return <ContextMenuItem {...props}>{children}</ContextMenuItem>;
  }
  return <DropdownMenuItem {...props}>{children}</DropdownMenuItem>;
}

function SidebarWorkspaceMenuItems({
  surface,
  workspaceKey,
  serverId,
  workspaceId,
  onCopyPath,
  onCopyBranchName,
  onRename,
  onMarkAsRead,
  onMarkAsUnread,
  onSelectWorkspace,
  onArchive,
  archiveLabel,
  archiveStatus,
  archivePendingLabel,
  archiveShortcutKeys,
  isPinned,
  onTogglePin,
  openInFileManagerPath,
}: SidebarWorkspaceMenuItemsProps & { surface: MenuSurface }): ReactNode {
  const { t } = useTranslation();
  const archiveTrailing = useMemo(
    () => (archiveShortcutKeys ? <Shortcut chord={archiveShortcutKeys} /> : null),
    [archiveShortcutKeys],
  );
  const labelLeading = useMemo(
    () => <ThemedTag size={14} uniProps={foregroundMutedColorMapping} />,
    [],
  );
  const { target: snoozeTarget, isSnoozed } = useWorkspaceSnoozeTarget(serverId, workspaceId);
  const canMove = useHostFeature(serverId, "workspaceManualGroup");
  const moveTarget = useWorkspaceMoveTarget(serverId, workspaceId, canMove);

  return (
    <>
      {onCopyPath ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-copy-path-${workspaceKey}`}
          leading={copyLeadingIcon}
          onSelect={onCopyPath}
        >
          {t("sidebar.workspace.actions.copyPath")}
        </WorkspaceMenuItem>
      ) : null}
      {onCopyBranchName ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-copy-branch-name-${workspaceKey}`}
          leading={copyLeadingIcon}
          onSelect={onCopyBranchName}
        >
          {t("sidebar.workspace.actions.copyBranchName")}
        </WorkspaceMenuItem>
      ) : null}
      {onRename ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-rename-${workspaceKey}`}
          leading={renameLeadingIcon}
          onSelect={onRename}
        >
          {t("sidebar.workspace.actions.rename")}
        </WorkspaceMenuItem>
      ) : null}
      {moveTarget ? (
        <DropdownMenuSubTrigger
          id={WORKSPACE_MOVE_PAGE_ID}
          leading={moveLeadingIcon}
          testID={`sidebar-workspace-menu-move-${workspaceKey}`}
        >
          {t("sidebar.workspace.move.title")}
        </DropdownMenuSubTrigger>
      ) : null}
      {/* COMPAT(workspaceManualGroup): hosts that can't store a move keep Mark as read / unread.
          Move to replaces both: Done reads it, Ready to review puts it back. Where Move to isn't
          offered (live state, such as a failed turn) the read items stay. */}
      {onMarkAsRead && !moveTarget ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-mark-as-read-${workspaceKey}`}
          leading={markAsReadLeadingIcon}
          onSelect={onMarkAsRead}
        >
          {t("sidebar.workspace.actions.markAsRead")}
        </WorkspaceMenuItem>
      ) : null}
      {onMarkAsUnread && !moveTarget ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-mark-as-unread-${workspaceKey}`}
          leading={markAsUnreadLeadingIcon}
          onSelect={onMarkAsUnread}
        >
          {t("sidebar.workspace.actions.markAsUnread")}
        </WorkspaceMenuItem>
      ) : null}
      {/* A snoozed workspace cannot sit in Pinned; wake it first. */}
      {onTogglePin && !isSnoozed ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-pin-${workspaceKey}`}
          leading={isPinned ? unpinLeadingIcon : pinLeadingIcon}
          onSelect={onTogglePin}
        >
          {isPinned ? t("sidebar.workspace.actions.unpin") : t("sidebar.workspace.actions.pin")}
        </WorkspaceMenuItem>
      ) : null}
      {snoozeTarget ? (
        <WorkspaceSnoozeMenuItems
          surface={surface}
          workspaceKey={workspaceKey}
          target={snoozeTarget}
          isSnoozed={isSnoozed}
        />
      ) : null}
      {serverId && workspaceId ? (
        <DropdownMenuSubTrigger
          id={WORKSPACE_LABEL_PAGE_ID}
          leading={labelLeading}
          testID={`sidebar-workspace-menu-labels-${workspaceKey}`}
        >
          {t("workspaceLabels.title")}
        </DropdownMenuSubTrigger>
      ) : null}
      <OpenInFileManagerMenuItem
        serverId={serverId}
        surface={surface}
        path={openInFileManagerPath}
        testID={`sidebar-workspace-menu-open-folder-${workspaceKey}`}
      />
      {onSelectWorkspace ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-select-${workspaceKey}`}
          leading={selectLeadingIcon}
          onSelect={onSelectWorkspace}
        >
          {t("sidebar.workspace.actions.select")}
        </WorkspaceMenuItem>
      ) : null}
      {onArchive ? (
        <WorkspaceMenuItem
          surface={surface}
          testID={`sidebar-workspace-menu-archive-${workspaceKey}`}
          leading={archiveLeadingIcon}
          trailing={archiveTrailing}
          status={archiveStatus}
          pendingLabel={archivePendingLabel}
          onSelect={onArchive}
        >
          {archiveLabel ?? t("sidebar.workspace.actions.archive")}
        </WorkspaceMenuItem>
      ) : null}
    </>
  );
}

// Wake for a snoozed workspace; otherwise the Snooze page.
function WorkspaceSnoozeMenuItems({
  surface,
  workspaceKey,
  target,
  isSnoozed,
}: {
  surface: MenuSurface;
  workspaceKey: string;
  target: SnoozeTarget;
  isSnoozed: boolean;
}): ReactNode {
  const { t } = useTranslation();
  const setSnooze = useSetWorkspaceSnooze();
  const handleWake = useCallback(
    () => setSnooze({ target, snoozed: false, until: null }),
    [setSnooze, target],
  );
  if (isSnoozed) {
    return (
      <WorkspaceMenuItem
        surface={surface}
        testID={`sidebar-workspace-menu-wake-${workspaceKey}`}
        leading={wakeLeadingIcon}
        onSelect={handleWake}
      >
        {t("sidebar.workspace.snooze.wake")}
      </WorkspaceMenuItem>
    );
  }
  return (
    <DropdownMenuSubTrigger
      id={WORKSPACE_SNOOZE_PAGE_ID}
      leading={snoozeLeadingIcon}
      testID={`sidebar-workspace-menu-snooze-${workspaceKey}`}
    >
      {t("sidebar.workspace.snooze.title")}
    </DropdownMenuSubTrigger>
  );
}

export function SidebarWorkspaceMenu({
  workspaceKey,
  serverId,
  workspaceId,
  workspaceLabels,
  onCopyPath,
  onCopyBranchName,
  onRename,
  onMarkAsRead,
  onMarkAsUnread,
  onSelectWorkspace,
  onArchive,
  archiveLabel,
  archiveStatus,
  archivePendingLabel,
  archiveShortcutKeys,
  isPinned,
  onTogglePin,
  openInFileManagerPath,
  open,
  onOpenChange,
}: SidebarWorkspaceMenuProps) {
  const { t } = useTranslation();
  const workspaceTarget = useMemo<WorkspaceLabelTarget | null>(
    () =>
      serverId && workspaceId ? { serverId, workspaceId, labels: workspaceLabels ?? [] } : null,
    [serverId, workspaceId, workspaceLabels],
  );
  // An uncontrolled menu reports no state, so it keeps its pages live.
  const pages = useWorkspaceMenuPages(serverId, workspaceId, workspaceTarget, open !== false);
  return (
    <DropdownMenu compactMode="sheet" open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        hitSlop={KEBAB_HIT_SLOP}
        style={triggerStyle}
        accessibilityRole={isWeb ? undefined : "button"}
        accessibilityLabel={t("sidebar.workspace.actions.menu")}
        testID={`sidebar-workspace-kebab-${workspaceKey}`}
      >
        {renderTriggerIcon}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        width={260}
        pages={pages}
        sheetTitle={t("sidebar.workspace.actions.menu")}
      >
        <SidebarWorkspaceMenuItems
          surface="dropdown"
          workspaceKey={workspaceKey}
          serverId={serverId}
          workspaceId={workspaceId}
          workspaceLabels={workspaceLabels}
          onCopyPath={onCopyPath}
          onCopyBranchName={onCopyBranchName}
          onRename={onRename}
          onMarkAsRead={onMarkAsRead}
          onMarkAsUnread={onMarkAsUnread}
          onSelectWorkspace={onSelectWorkspace}
          onArchive={onArchive}
          archiveLabel={archiveLabel}
          archiveStatus={archiveStatus}
          archivePendingLabel={archivePendingLabel}
          archiveShortcutKeys={archiveShortcutKeys}
          isPinned={isPinned}
          onTogglePin={onTogglePin}
          openInFileManagerPath={openInFileManagerPath}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type ContextTriggerProps = Omit<
  ComponentProps<typeof ContextMenuTrigger>,
  "children" | "enabledOnMobile" | "highlightStyle"
>;

export function SidebarWorkspaceContextMenu({
  children,
  contextMenuOpen,
  onContextMenuOpenChange,
  workspace,
  leadingProjectName,
  hostBadgeLabel,
  serviceSummary,
  workspaceKey,
  onCopyPath,
  onCopyBranchName,
  onRename,
  onMarkAsRead,
  onMarkAsUnread,
  onSelectWorkspace,
  onArchive,
  archiveLabel,
  archiveStatus,
  archivePendingLabel,
  archiveShortcutKeys,
  isPinned,
  onTogglePin,
  openInFileManagerPath,
  accessibilityLabel,
  highlightStyle,
  ...triggerProps
}: PropsWithChildren<
  SidebarWorkspaceMenuItemsProps &
    ContextTriggerProps & {
      contextMenuOpen: boolean;
      onContextMenuOpenChange: (open: boolean) => void;
      workspace: SidebarWorkspaceEntry;
      leadingProjectName?: string | null;
      hostBadgeLabel?: string | null;
      serviceSummary?: WorkspaceServiceSummary | null;
      highlightStyle: ComponentProps<typeof ContextMenuTrigger>["highlightStyle"];
    }
>) {
  const {
    settings: { workspaceTitleSource },
  } = useAppSettings();
  const { t } = useTranslation();
  const pullRequestLabel = workspace.prHint
    ? t("workspace.git.pr.accessibility.pullRequest", {
        number: workspace.prHint.number,
        context: getForgePresentation(normalizeForge(workspace.prHint.forge)).changeRequestContext,
      })
    : null;
  const rowAccessibilityLabel = resolveSidebarWorkspaceAccessibilityLabel({
    workspace,
    workspaceTitleSource,
    leadingProjectName,
    hostBadgeLabel,
    pullRequestLabel,
    serviceLabel: serviceSummary
      ? t(workspaceServiceLabelKey(serviceSummary), { name: serviceSummary.name })
      : null,
    t,
  });
  const { finePointer } = usePointerCapabilities();
  const workspaceTarget = useMemo<WorkspaceLabelTarget | null>(
    () =>
      finePointer
        ? {
            serverId: workspace.serverId,
            workspaceId: workspace.workspaceId,
            labels: workspace.labels ?? [],
          }
        : null,
    [finePointer, workspace],
  );
  const pages = useWorkspaceMenuPages(
    workspaceTarget?.serverId,
    workspaceTarget?.workspaceId,
    workspaceTarget,
    contextMenuOpen,
  );
  const checkboxSpaceKeyProps = useMemo(() => {
    if (!isWeb || triggerProps.accessibilityRole !== "checkbox" || !triggerProps.onPress) {
      return {};
    }
    const onPress = triggerProps.onPress;
    return {
      // React Native Web's Pressable activates Space only for role="button", not checkbox.
      onKeyDown: (event: {
        key?: string;
        repeat?: boolean;
        target?: unknown;
        currentTarget?: unknown;
        preventDefault?: () => void;
      }) => {
        if (triggerProps.disabled) return;
        if (event.target !== event.currentTarget) return;
        if (event.key === " " || event.key === "Spacebar") {
          event.preventDefault?.();
          if (!event.repeat) {
            onPress(event as unknown as GestureResponderEvent);
          }
        }
      },
    };
  }, [triggerProps.accessibilityRole, triggerProps.disabled, triggerProps.onPress]);

  return (
    <ContextMenu
      open={contextMenuOpen}
      onOpenChange={onContextMenuOpenChange}
      enabledOnMobile={false}
    >
      <ContextMenuTrigger
        {...triggerProps}
        {...checkboxSpaceKeyProps}
        accessibilityLabel={accessibilityLabel ?? rowAccessibilityLabel}
        highlightStyle={highlightStyle}
      >
        {children}
      </ContextMenuTrigger>
      {finePointer ? (
        <ContextMenuContent
          align="start"
          width={260}
          testID={`sidebar-workspace-context-menu-${workspaceKey}`}
          pages={pages}
        >
          <SidebarWorkspaceMenuItems
            surface="context"
            workspaceKey={workspaceKey}
            serverId={workspace.serverId}
            workspaceId={workspace.workspaceId}
            workspaceLabels={workspace.labels ?? []}
            onCopyPath={onCopyPath}
            onCopyBranchName={onCopyBranchName}
            onRename={onRename}
            onMarkAsRead={onMarkAsRead}
            onMarkAsUnread={onMarkAsUnread}
            onSelectWorkspace={onSelectWorkspace}
            onArchive={onArchive}
            archiveLabel={archiveLabel}
            archiveStatus={archiveStatus}
            archivePendingLabel={archivePendingLabel}
            archiveShortcutKeys={archiveShortcutKeys}
            isPinned={isPinned}
            onTogglePin={onTogglePin}
            openInFileManagerPath={openInFileManagerPath}
          />
        </ContextMenuContent>
      ) : null}
    </ContextMenu>
  );
}

function triggerStyle({ hovered = false }: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.trigger, hovered && styles.triggerHovered];
}

function archiveButtonStyle({
  hovered = false,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.archiveButton, hovered && styles.triggerHovered];
}

const styles = StyleSheet.create((theme) => ({
  trigger: {
    width: bySizing(KEBAB_BOX),
    height: bySizing(KEBAB_BOX),
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 4,
    // Center the touch box on the 20px title line it is anchored to.
    marginTop: bySizing({ touch: -6, pointer: 0 }),
    // The padded hit box grows out from the dots, which sit on the trailing glyph rail.
    marginRight: trailingRailMargin(KEBAB_BOX),
  },
  triggerHovered: {
    backgroundColor: theme.colors.interactionHighlight,
  },
  // The kebab's box without its offsets: the archive glyph fills its view box, so it needs
  // none of the nudging the three dots do.
  archiveButton: {
    width: ARCHIVE_BUTTON_SIZE,
    height: ARCHIVE_BUTTON_SIZE,
    marginRight: ARCHIVE_BUTTON_KEBAB_GAP,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 4,
  },
}));
