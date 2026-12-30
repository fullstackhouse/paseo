export type {
  PluginHostProps,
  PluginHostNavigationActions,
  PluginTab,
  PluginPanelProps,
  PluginPanelParamsSchema,
  PluginWorkspacePanelParams,
  PluginAgentPanelParams,
  PluginFilePanelParams,
  PluginAgentPanelContribution,
  PluginFilePanelContribution,
  PluginFilePanelProps,
  PluginSurfaceProps,
  PluginScreenProps,
  PluginComposerPillPopoverProps,
  PluginPopoverProps,
  PluginScreenParams,
  PluginOpenScreenInput,
  PluginScreenTarget,
  AgentTimelinePosition,
  PluginScreenLocation,
  PluginSidebarItemProps,
  PluginSidebarViewController,
  PluginSidebarViewProps,
  PluginProjectOpenOptions,
  PluginSidebarViewContribution,
  PluginSidebarItemContribution,
  PluginComposerPillItemProps,
  PluginComposerPillItemContribution,
  PluginWorkspaceRowBadgeItemProps,
  PluginWorkspaceRowBadgeItemContribution,
  PluginWorkspaceSummaryItemContribution,
  PluginWorkspaceSummaryItemRegistration,
  PluginWorkspaceSummaryItemState,
  PluginWorkspaceWorkState,
  PluginWorkspaceStatus,
  PluginWorkspaceMilestone,
  PluginWorkspaceProgress,
  PluginWorkspaceBlocker,
  PluginWorkspaceSummaryEntry,
  PluginWorkspaceAgentCard,
  PluginStatusHistory,
  PluginStatusHistoryHandler,
  PluginStatusHistoryRequest,
  PluginStatusTimelineEvent,
  PluginStatusUpdate,
  PluginStatusRequest,
  PluginStatusRequestHandler,
  PluginStatusRequestResult,
  PluginWorkspaceInProgressEntry,
  PluginWorkspacePullRequest,
  PluginWorkspaceSummaryEntryProps,
  PluginIcon,
  PluginProviderIconProps,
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
  PluginChatFooterItemProps,
  PluginChatFooterItemContribution,
  PluginTimelineTransformerContribution,
  PluginTimelineItemProps,
  PluginTimelineRendererContribution,
  PluginCommandCapabilities,
  PluginGlobalCommandContext,
  PluginWorkspaceCommandContext,
  PluginAgentCommandContext,
  PluginCommandCenterActionItem,
  PluginCommandCenterItemContribution,
  PluginClientSlashCommandContribution,
  PluginLinkHandlerContext,
  PluginLinkHandlerContribution,
  SettingsState,
} from "./contracts.js";
export type {
  PluginNotificationOpenEvent,
  PluginNotificationOpenContext,
  PluginNotificationOpenHandler,
} from "./notifications.js";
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
  PluginAttachmentActionContribution,
  PluginAttachmentActionProps,
  PluginComposer,
  PluginComposerAttachment,
  PluginComposerFocusOptions,
  PluginComposerItemContribution,
  PluginComposerItemProps,
  PluginComposerSelector,
} from "./composer.js";
export type {
  PluginActionContribution,
  PluginActionDeclined,
  PluginActionEvent,
  PluginActionHandler,
  PluginActionHandlerOptions,
  PluginActionScope,
  PluginActionScopeOptions,
  PluginKeybindingContribution,
  PluginKeybindingWhen,
} from "./actions.js";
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
import type { NativeSyntheticEvent, TextInputKeyPressEventData } from "react-native";
import type { SettingsDefinition } from "../settings.js";
import type { SettingsState } from "./contracts.js";
import type { ZodType, input as ZodInput, output as ZodOutput } from "zod";
import type {
  PluginRpcContract,
  PluginSubscribeOptions,
  PluginSubscriptionContract,
  PluginSubscriptionHandle,
  PluginWireInput,
} from "../rpc.js";
export declare function useSettings<Schema extends ZodType>(
  definition: SettingsDefinition<Schema>,
): SettingsState<Schema>;

import type {
  PluginActionHandler,
  PluginActionHandlerOptions,
  PluginActionScope,
  PluginActionScopeOptions,
} from "./actions.js";
/**
 * Activates `name` while the component is mounted and `active` holds, inside the surface it is
 * mounted in. A keybinding with `when: { scope: name }` applies only while a scope of that name is
 * active, and the latest active scope wins. A scope inside an unfocused panel or under an open
 * dialog stays inactive. Returns `null` while inactive.
 */
export declare function useActionScope(
  name: string,
  options?: PluginActionScopeOptions,
): PluginActionScope | null;

/**
 * Takes `action` while the component is mounted and its scope is active. The handler in the latest
 * active scope runs first; when it declines, the next one does, then the action's `run`.
 */
export declare function useActionHandler(
  action: string,
  handler: PluginActionHandler,
  options?: PluginActionHandlerOptions,
): void;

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

/**
 * `code` on errors from `getPaseoClient`, `getPluginRpc` and its calls. Errors from the host itself pass through
 * unchanged: a handler failure has `code: "handler_error"`, a lost connection is `DaemonConnectionError` with
 * `code: "DAEMON_CONNECTION_LOST"` and, when the request was already sent, `outcome: "unknown"`.
 */
export type PluginHostErrorCode =
  /** No configured host has this ID, including one that was removed. */
  | "host_unknown"
  /** The host is configured but not online. */
  | "host_disconnected"
  /** The host's connection was replaced or removed after the handle was taken; take a new one. */
  | "connection_changed"
  /** The calling plugin was disabled, reloaded or removed. */
  | "plugin_stopped"
  /** The host's plugin catalog has no running plugin with the caller's ID (missing, disabled or failed). */
  | "plugin_unavailable"
  /** The host answered with a value that does not match the caller's contract. */
  | "invalid_response";

/** This plugin's RPCs and subscriptions on one named host. */
export interface PluginRpcClient {
  readonly serverId: string;
  /** Calls the RPC on this host. The output is parsed with the contract, like `useRpc`. */
  rpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
    contract: PluginRpcContract<InputSchema, OutputSchema>,
    input: PluginWireInput<ZodInput<InputSchema>>,
  ): Promise<ZodOutput<OutputSchema>>;
  /** Subscribes on this host, like `client.subscribe`. */
  subscribe<InputSchema extends ZodType, EventSchema extends ZodType>(
    contract: PluginSubscriptionContract<InputSchema, EventSchema>,
    input: PluginWireInput<ZodInput<InputSchema>>,
    onEvent: (event: ZodOutput<EventSchema>) => void,
    options?: PluginSubscribeOptions,
  ): PluginSubscriptionHandle;
}

/**
 * This plugin's RPCs and subscriptions on a host you name, for a surface that covers every host. The plugin ID is
 * always the calling plugin's own. Throws like `getPaseoClient` for an unknown or offline host. Undefined on apps
 * older than the export; check `getPluginRpc !== undefined` before calling it.
 */
export declare const getPluginRpc: ((serverId: string) => PluginRpcClient) | undefined;

/** The agent to fork, and what Fork in a new workspace starts with. */
export interface PluginAgentForkInput {
  /** The host that runs the agent; your plugin's own host when left out. */
  serverId?: string;
  agentId: string;
  /** Text put in the composer, under the agent's chat history. */
  prompt?: string;
  /**
   * Runs once the user starts the new agent, with where it started: possibly another host. Not
   * called when they leave the screen without starting.
   */
  onStarted?(started: { serverId: string; workspaceId: string; agentId: string }): void;
}

/**
 * Opens Fork in a new workspace for an agent, as the Fork button under its turns does: its chat
 * history attached, `prompt` in the composer. The user picks the host, project and agent there and
 * starts it; nothing starts without them. Rejects when the agent's host is offline, can't fork, or
 * doesn't know the agent. Undefined on apps older than the export.
 */
export declare const forkAgentInNewWorkspace:
  | ((input: PluginAgentForkInput) => Promise<void>)
  | undefined;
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

/** `processing` covers finding the remarks, transcribing them and uploading. */
export type PluginScreenRecorderStatus = "idle" | "starting" | "recording" | "processing";

/** A file on the installation's host. With `role: "image"` it is a prompt attachment the agent sees as a picture. */
export interface PluginUploadedFile {
  readonly type: "uploaded_file";
  readonly id: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
  readonly path: string;
}

export interface PluginScreenRecording {
  readonly durationMs: number;
  /** What was said, split at the pauses. Times count from the start of the recording. */
  readonly remarks: readonly {
    readonly startMs: number;
    readonly endMs: number;
    /** Null when the host couldn't transcribe this remark; the video still has it. */
    readonly text: string | null;
    /** The screen when the remark started, and again when it changed. */
    readonly stills: readonly { readonly atMs: number; readonly file: PluginUploadedFile }[];
  }[];
  /** The whole recording, in parts below the upload limit. The host deletes recordings after 30 days. */
  readonly videos: readonly {
    readonly startMs: number;
    readonly durationMs: number;
    readonly file: PluginUploadedFile;
  }[];
  /** Why some or all of the video didn't reach the host. */
  readonly videoError?: string;
}

export interface PluginScreenRecorder {
  /** False where recording never works (everything but the Android app), so there is no point in a button. */
  readonly supported: boolean;
  /** False when it can't record now (dictation off, host offline or too old); see `unavailableReason`. */
  readonly available: boolean;
  readonly unavailableReason?: string;
  /** One recording at a time for the whole app, so this also changes for a recording started elsewhere. */
  readonly status: PluginScreenRecorderStatus;
  readonly startedAt: number | null;
  /**
   * Asks to share the screen, records it with the microphone, and resolves once the recording ended and
   * reached the host. It ends with `stop`, the notification's Stop or Android's own. Null when the person
   * declined or cancelled. Keeps going when the component unmounts.
   */
  record(): Promise<PluginScreenRecording | null>;
  stop(): Promise<void>;
  /** Stops and deletes the recording. */
  cancel(): Promise<void>;
}

/**
 * Records the phone's screen with the person's voice and turns it into remarks with pictures. The files go to
 * the installation's host, or to `serverId` when the agent that reads them runs on another one. Undefined on
 * apps older than the export; check `useScreenRecorder !== undefined` before calling it.
 */
export declare const useScreenRecorder: ((serverId?: string) => PluginScreenRecorder) | undefined;

/**
 * While `blocked` is true, swipes on a phone no longer open the app's sidebar or side panel; a swipe that closes an
 * open one still works. For a surface with its own horizontal gestures, such as swipeable cards. Undefined on apps
 * older than the export.
 */
export declare const useBlockPanelSwipes: ((blocked: boolean) => void) | undefined;

/** Which keys send from a text box: Enter, or Cmd/Ctrl+Enter. The user picks it in Settings → General → Sending. */
export type PluginSendShortcut = "enter" | "mod-enter";

export interface PluginSendKeys {
  /** The keys that send here, for a hint next to the button. Null on phones, narrow windows and native apps, where only the button sends. */
  readonly shortcut: PluginSendShortcut | null;
  /** Pass to a multiline `TextInput`'s `onKeyPress`. Shift+Enter always adds a new line. */
  readonly onKeyPress: (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => void;
}

/**
 * Sends from a plugin text box with the user's Send shortcut, like the agent composer. `onSend` runs on the shortcut
 * unless `disabled`, which leaves Enter as a new line. Undefined on apps older than the export; check
 * `useSendKeys !== undefined` before calling it.
 */
export declare const useSendKeys:
  | ((onSend: () => void, options?: { disabled?: boolean }) => PluginSendKeys)
  | undefined;

/**
 * Open a URL using Paseo's unified link policy:
 * - HTTP(S) URLs open in the system browser
 * - custom app schemes (such as `vscode://` or `mailto:`) go through platform consent
 * - navigable `paseo://` links route inside Paseo
 * - blocked or malformed URLs are ignored
 */
export declare function openExternalUrl(url: string): Promise<void>;

export { defineTranslations, useTranslation } from "./translations.js";
export type { PluginI18n } from "./translations.js";
export type { PluginText, PluginMessage, PluginTranslations } from "../text.js";

export { useTabState } from "./tab.js";

export { PluginWorkspaceUnavailableError, useWorkspaceLayout } from "./workspace-layout.js";
export type {
  PluginWorkspaceLayout,
  PluginWorkspaceLayoutEvent,
  PluginWorkspaceLayoutState,
  PluginPane,
  PluginLayoutTab,
  PluginTabLocation,
  PluginPanelTarget,
  PluginPanelTargetParams,
  PluginTabPlacement,
  PluginOpenTabOptions,
} from "./workspace-layout.js";

export type { WorkspaceRef, AgentRef, ProjectRef, TerminalRef } from "../refs.js";
export type { Query, Group, GroupKey } from "./query.js";

export type { PluginPaseoApi, PluginProjectHandle, PluginTerminalHandle } from "./reference-api.js";
