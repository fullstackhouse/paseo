export type {
  PluginHostProps,
  PluginTab,
  PluginPanelProps,
  PluginWorkspacePanelParams,
  PluginAgentPanelParams,
  PluginFilePanelParams,
  PluginAgentPanelContribution,
  PluginFilePanelContribution,
  PluginFilePanelProps,
  PluginSurfaceProps,
  PluginScreenProps,
  PluginPopoverProps,
  PluginScreenParams,
  PluginOpenScreenInput,
  PluginScreenTarget,
  AgentTimelinePosition,
  PluginScreenLocation,
  PluginSidebarItemProps,
  PluginSidebarViewProps,
  PluginSidebarViewContribution,
  PluginSidebarItemContribution,
  PluginWorkspaceRowBadgeItemProps,
  PluginWorkspaceRowBadgeItemContribution,
  PluginWorkspaceSummaryItemContribution,
  PluginWorkspaceSummaryItemRegistration,
  PluginWorkspaceSummaryItemState,
  PluginWorkspaceWorkState,
  PluginWorkspaceStatus,
  PluginWorkspaceBlocker,
  PluginWorkspaceSummaryEntry,
  PluginWorkspaceAgentCard,
  PluginWorkspaceInProgressEntry,
  PluginWorkspacePullRequest,
  PluginWorkspaceSummaryEntryProps,
  PluginIcon,
  PluginPanelLocation,
  PluginOpenPanelOptions,
  PluginWorkspacePanelProps,
  PluginAgentPanelProps,
  PluginClientOpenPanelOptions,
  PluginClientContext,
  PluginClientContribution,
  PluginWorkspacePanelContribution,
  PluginSettingsScreenContribution,
  PluginSurfaceContribution,
  PluginScreenContribution,
  PluginScreenTitle,
  PluginScreenRuntimeTitle,
  PluginSidebarContribution,
  PluginTimelineTransformerContribution,
  PluginTimelineItemProps,
  PluginTimelineRendererContribution,
  PluginCommandCapabilities,
  PluginGlobalCommandContext,
  PluginWorkspaceCommandContext,
  PluginAgentCommandContext,
  PluginCommandCenterItemContribution,
  PluginClientSlashCommandContribution,
  PluginLinkHandlerContext,
  PluginLinkHandlerContribution,
  SettingsState,
} from "./contracts.js";
export type {
  PluginButton,
  PluginButtonBehavior,
  PluginButtonContentProps,
  PluginButtonContext,
  PluginButtonIcon,
  PluginButtonIconProps,
  PluginButtonMenuEntry,
  PluginButtonRegistration,
  PluginComposerPillContribution,
  PluginHeaderButtonContribution,
} from "./buttons.js";
export type { PluginIconProps, PluginSerializableIcon, PluginSvgIcon } from "../icons.js";
export type {
  PluginFile,
  PluginFileBytesState,
  PluginFileEvent,
  PluginFileTextState,
  PluginFileUrlState,
  PluginFileWriteOptions,
} from "./file.js";
export {
  PluginFileConflictError,
  PluginFileDeletedError,
  useFileBytes,
  useFileText,
  useFileUrl,
} from "./file.js";
export { usePaseo } from "./paseo-context.js";
export {
  useAgent,
  useWorkspace,
  useProject,
  useTerminal,
  useWorkspaces,
  useAgents,
  useProjects,
  useTerminals,
  useProjectCategories,
} from "./client-state.js";
export { useComposer, useComposers } from "./composer.js";
export type {
  PluginComposer,
  PluginComposerAttachment,
  PluginComposerFocusOptions,
  PluginComposerItemContribution,
  PluginComposerItemProps,
  PluginComposerSelector,
} from "./composer.js";
export { useNewWorkspace } from "./new-workspace.js";
export type {
  PluginNewWorkspace,
  PluginNewWorkspaceItemContribution,
  PluginNewWorkspaceItemProps,
} from "./new-workspace.js";
export { useRpc, useSubscription, type PluginSubscriptionState } from "./rpc-context.js";
export type {
  PluginSubscribeOptions,
  PluginSubscriptionClosed,
  PluginSubscriptionHandle,
} from "../rpc.js";
import type { SettingsDefinition } from "../settings.js";
import type { SettingsState } from "./contracts.js";
import type { ZodType } from "zod";
export declare function useSettings<Schema extends ZodType>(
  definition: SettingsDefinition<Schema>,
): SettingsState<Schema>;

/** Configured app host, including hosts that are currently disconnected. */
export interface PluginHostSummary {
  readonly serverId: string;
  readonly label: string;
  readonly status: "idle" | "connecting" | "online" | "offline" | "error";
}
/** Live configured hosts. Supplied by the app's client bundle loader. */
export declare function useHosts(): readonly PluginHostSummary[];
/** Borrow an online host's API under this installation's lifetime. */
export declare function getPaseoClient(serverId: string): import("@getpaseo/client").PaseoApi;
/** What dictation is doing: asking for the microphone, recording, waiting for the final transcript, or failed. */
export type PluginDictationStatus = "idle" | "starting" | "recording" | "transcribing" | "error";

export interface PluginDictation {
  /** False when the host can't dictate (turned off in Settings → Voice, models missing, host offline); see `unavailableReason`. */
  readonly available: boolean;
  readonly unavailableReason?: string;
  readonly status: PluginDictationStatus;
  /** The live partial transcript while recording. */
  readonly partialText: string;
  /** Opens the microphone and streams it to the host. Rejects when the microphone or host can't start. */
  start(): Promise<void>;
  /** Stops and resolves the final transcript; null when nothing was heard or it was cancelled. */
  stop(): Promise<string | null>;
  /** Stops without a transcript. */
  cancel(): void;
}

/**
 * Speech to text through this installation's host, the same dictation as the composer's mic. Undefined on apps older
 * than the export; check `useDictation !== undefined` before calling it.
 */
export declare const useDictation: (() => PluginDictation) | undefined;

/**
 * While `blocked` is true, swipes on a phone no longer open the app's sidebar or side panel; a swipe that closes an
 * open one still works. For a surface with its own horizontal gestures, such as swipeable cards. Undefined on apps
 * older than the export.
 */
export declare const useBlockPanelSwipes: ((blocked: boolean) => void) | undefined;

/** Open an absolute HTTP(S) URL using the client platform’s external opener, or a `paseo://h/<server>/workspace/<id>` or `…/agent/<id>` link inside the app. */
export declare function openExternalUrl(url: string): Promise<void>;

export { defineTranslations, useTranslation } from "./translations.js";
export type { PluginI18n } from "./translations.js";
export type { PluginText, PluginMessage, PluginTranslations } from "../text.js";

export { useTabState } from "./tab.js";

export type { WorkspaceRef, AgentRef, ProjectRef, TerminalRef } from "../refs.js";
export type { Query, Group, GroupKey } from "./query.js";

export type { PluginPaseoApi, PluginProjectHandle, PluginTerminalHandle } from "./reference-api.js";
