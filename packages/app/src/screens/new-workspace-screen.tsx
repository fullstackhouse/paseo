import { useAddHost } from "@/hosts/add-host";
import type { CreateWorkspaceRequestOptions } from "@getpaseo/client/internal/daemon-client";
import type { AgentSnapshotPayload, CreationSnapshot } from "@getpaseo/protocol/messages";
import { prepareImageAttachmentsForSend } from "@/attachments/service";
import { ensureCheckoutStatus } from "@/git/checkout-status-cache";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { createNameId } from "mnemonic-id";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Composer } from "@/composer";
import { ComposerDock } from "@/composer/dock";
import { useComposerEditingSession, useComposerFullscreen } from "@/composer/editing-session";
import { FileDropZone } from "@/components/file-drop/file-drop-zone";
import {
  resolveComposerAttachmentSubmitFormat,
  splitComposerAttachmentsForSubmit,
} from "@/composer/attachments/submit";
import { TitlebarDragRegion } from "@/components/desktop/titlebar-drag-region";
import { MenuHeader } from "@/components/headers/menu-header";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useToast } from "@/contexts/toast-context";
import type { ToastApi } from "@/components/toast-host";
import { draftCreationKey } from "@/composer/draft/creation-key";
import { useAgentInputDraft, type AgentInputDraft } from "@/composer/draft/input-draft";
import { useForgeSearchQuery } from "@/git/use-forge-search-query";
import { getForgePresentation } from "@/git/forge";
import { useCheckoutPrStatusQuery } from "@/git/use-pr-status-query";
import { useCheckoutStatusQuery } from "@/git/use-status-query";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { resolveTerminalProfiles } from "@getpaseo/protocol/terminal-profiles";
import type { TerminalProfile } from "@getpaseo/protocol/messages";
import { resolveLaunchTarget, type LaunchTarget } from "@/new-workspace-launch/target";
import { useTerminalComposerState } from "@/new-workspace-launch/composer-state";
import { getActiveTerminalDefaultColors } from "@/utils/terminal-default-colors";
import { runCreateTerminalWorkspace } from "./new-workspace-terminal";
import {
  useHostRuntimeClient,
  useHostRuntimeConnectionStatuses,
  useHostRuntimeIsConnected,
  useHosts,
  type HostRuntimeConnectionStatus,
} from "@/runtime/host-runtime";
import { useHostFeature, useHostFeatureMap } from "@/runtime/host-features";
import type { HostProfile } from "@/types/host-connection";
import {
  navigateToWorkspace,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { normalizeWorkspaceDescriptor, type WorkspaceDescriptor } from "@/stores/session-store";
import { useWorkspace } from "@/stores/session-store-hooks";
import { buildNewWorkspaceDraftKey, generateDraftId } from "@/stores/draft-keys";
import {
  recordNewWorkspaceDraft,
  useRecordNewWorkspaceDraft,
} from "@/stores/new-workspace-drafts-store";
import { useOpenAddProject } from "@/hooks/use-open-add-project";
import { isActiveCreateFlowForDraft, useCreateFlowStore } from "@/stores/create-flow-store";
import {
  useWorkspaceDraftSubmissionStore,
  type PendingWorkspaceDraftSetup,
} from "@/stores/workspace-draft-submission-store";
import { useActionHandler, useActionScope } from "@/actions";
import { useFormPreferences } from "@/hooks/use-form-preferences";
import type { CreateAgentInitialValues } from "@/hooks/use-agent-form-state";
import { toErrorMessage } from "@/utils/error-messages";
import {
  REPOSITORY_HAS_NO_COMMITS,
  RepositoryHasNoCommitsError,
  resolveEmptyRepository,
  type EmptyRepositoryChoice,
  type EmptyRepositoryPrompt,
} from "./new-workspace/initial-branch";
import {
  InitialBranchSheet,
  type InitialBranchSheetRequest,
} from "./new-workspace/initial-branch-sheet";
import {
  getHostProjectId,
  getWorktreeSupportForHostProject,
  hostProjectFromRoute,
  hostProjectFromWorkspace,
  resolveHostProjectCandidate,
  useHostProjects,
  type HostProjectListItem,
} from "@/projects/host-projects";
import { useProjectIcons } from "@/projects/icons";
import type { ComposerAttachment } from "@/attachments/types";
import { useDraftWorkspaceAttachmentScopeKey } from "@/attachments/workspace-attachments-store";
import {
  isForkSourceOnOtherHost,
  readForkHistoryImages,
  resolveForkSetupForHost,
} from "@/fork/fork-host";
import { archiveForkSource } from "@/fork/archive-fork-source";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import type { MessagePayload } from "@/composer/types";
import type { UserComposerAttachment } from "@/attachments/types";
import type { AgentAttachment, ForgeSearchItem } from "@getpaseo/protocol/messages";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AgentProvider, JsonValue } from "@getpaseo/protocol/agent-types";
import type { WorkspaceDraftTabSetup, WorkspaceTabTarget } from "@/workspace-tabs/model";
import { isEmptyWorkspaceSubmission, runCreateEmptyWorkspace } from "./new-workspace-empty";
import {
  getWorkspaceNamingAttachments,
  remapDraftCwdToWorkspace,
} from "./new-workspace-fork-context";
import {
  buildPickerOptionData,
  defaultBasePickerItem,
  pickerItemLabel,
  startsNewBranch,
  type BranchPickerDetail,
  type PickerCheckoutRequest,
  type PickerItem,
  type PickerOptionData,
} from "./new-workspace-picker-item";
import {
  clearPickerPrAttachmentForTargetChange,
  syncPickerPrAttachment,
} from "./new-workspace-picker-state";
import {
  PluginNewWorkspaceItems,
  type NewWorkspaceItemsScreen,
} from "@/plugins/new-workspace-items";
import {
  BranchInWorktreeError,
  createNewWorkspaceSetup,
  refActionOf,
  useNewWorkspaceSetupState,
  type NewWorkspaceSetup,
  type SetupInputs,
} from "./new-workspace/setup-model";
import type { IsolationChoice } from "./new-workspace/form";
import { shortenPath } from "@/utils/shorten-path";
import {
  resolveNewWorkspaceAutomaticServerId,
  resolveNewWorkspaceInitialServerId,
} from "./new-workspace-initial-context";
import { buildNewWorkspaceProjectIconTargets } from "./new-workspace/project-icon-targets";
import { useNewWorkspaceProjectPicker } from "./new-workspace/project-picker";
import {
  useExistingWorktrees,
  useProjectWorktrees,
  type ExistingWorktree,
} from "./new-workspace/existing-worktrees";
import { useNewWorkspaceForm } from "./new-workspace/form";
import { ImportSessionButton } from "./new-workspace/import-session-button";
import { StartAnotherButton } from "./new-workspace/start-another-button";
import { ArchiveForkSourceSwitch } from "./new-workspace/archive-fork-source-switch";
import { RecentProjectCards } from "./new-workspace/recent-project-cards";
import type { RecentProjectChoice } from "./new-workspace/project-picker";
import { useImportSession } from "@/hooks/use-import-session";
import {
  buildTerminalsQueryKey,
  type ListTerminalsPayload,
  upsertCreatedTerminalPayload,
} from "./workspace/terminals/state";
import {
  captureWorkspaceDraftCleanup,
  handOffDraftMetadata,
} from "./new-workspace/background-handoff";
import { useNewWorkspaceScreenPresence } from "./new-workspace/screen-presence";
import { takeWorkspacePrompt, type TakenWorkspacePrompt } from "./new-workspace/taken-prompt";
import type { ComposerTextSource } from "@/composer/text-source";

function useIsNewWorkspaceDraftHandoffActive(input: {
  draftId: string | undefined;
  selectedServerId: string;
}): boolean {
  const normalizedDraftId = input.draftId?.trim() ?? "";
  return useCreateFlowStore((state) =>
    isActiveCreateFlowForDraft({
      draftId: normalizedDraftId,
      serverId: input.selectedServerId,
      pending: normalizedDraftId ? state.pendingByDraftId[normalizedDraftId] : null,
    }),
  );
}

function resolveVisibleDraftContextScopeKeys(input: {
  isDraftHandoffActive: boolean;
  draftContextScopeKey: string;
}): readonly string[] {
  if (input.isDraftHandoffActive || !input.draftContextScopeKey) {
    return [];
  }
  return [input.draftContextScopeKey];
}

function isNewWorkspacePending(input: {
  pendingAction: "chat" | "empty" | "terminal" | null;
  isDraftHandoffActive: boolean;
}): boolean {
  return input.pendingAction !== null || input.isDraftHandoffActive;
}

function buildFirstAgentContext(input: {
  prompt: string;
  attachments: AgentAttachment[];
}): { prompt?: string; attachments?: AgentAttachment[] } | undefined {
  const trimmedPrompt = input.prompt.trim();
  if (!trimmedPrompt && input.attachments.length === 0) {
    return undefined;
  }

  return {
    ...(trimmedPrompt ? { prompt: trimmedPrompt } : {}),
    attachments: input.attachments,
  };
}

interface NewWorkspaceScreenProps {
  serverId: string;
  sourceDirectory?: string;
  projectId?: string;
  displayName?: string;
  draftId?: string;
  /** Remount a fresh form; whatever this one is creating finishes in the background. */
  onStartAnother?: (next: {
    serverId: string;
    sourceDirectory?: string;
    projectId?: string;
  }) => void;
}

// A terminal launch sends argv, not a message: there is nothing to attach and
// no draft to persist, so the composer's attachment and draft seams are inert.
const NO_TERMINAL_ATTACHMENTS: UserComposerAttachment[] = [];
function noopChangeAttachments() {}
function noopClearDraft() {}
// The terminal composer preserves and locks its prompt, so a failed launch has nothing to restore.
function noopRestoreFailedSend() {}
const getTerminalDraftRevision = () => 0;

const PROJECT_PICK_ACTIONS = ["paseo/workspace.project.pick", "paseo/workspace.new"] as const;

interface WorkspaceIsolationState {
  isolation: "local" | "worktree";
  setIsolation: (value: "local" | "worktree") => void;
  /** What the workspace is created as. An existing worktree is a local workspace at its path. */
  effectiveIsolation: "local" | "worktree";
  /** The Isolation field's choice. */
  choice: IsolationChoice;
  /** The worktree an Existing worktree workspace is created in. */
  existingWorktreePath: string | null;
  /** Where the workspace works: the existing worktree, else the project directory. */
  workingDirectory: string | null;
  canCreateWorktree: boolean;
  showRefPicker: boolean;
}

// Preserve the user's worktree choice while route metadata is provisional. Once
// the authoritative placement arrives, unsupported projects fall back to local.
function useWorkspaceIsolation(input: {
  setup: NewWorkspaceSetup;
  supportsMultiplicity: boolean;
  canCreateWorktree: boolean;
  existingWorktrees: readonly ExistingWorktree[];
  projectDirectory: string | null;
}): WorkspaceIsolationState {
  const { setup, supportsMultiplicity, canCreateWorktree, existingWorktrees } = input;
  // The last isolation choice is remembered alongside the other New Workspace
  // form preferences (provider, model, mode). A manual in-screen pick overrides
  // the remembered default until the screen remounts.
  const { preferences } = useFormPreferences();
  const { manualIsolation, existingWorktreePath: chosenPath } = useNewWorkspaceSetupState(setup);
  const isolation = manualIsolation ?? preferences.isolation ?? "local";
  // A worktree that left the list (removed since it was chosen) is no choice.
  const existingWorktreePath =
    canCreateWorktree && existingWorktrees.some((worktree) => worktree.path === chosenPath)
      ? chosenPath
      : null;
  const isWorktree = isolation === "worktree" && canCreateWorktree && !existingWorktreePath;
  const worktreeChoice = isWorktree ? "worktree" : "local";

  return {
    isolation,
    setIsolation: setup.chooseIsolation,
    effectiveIsolation: isWorktree ? "worktree" : "local",
    choice: existingWorktreePath ? "existing" : worktreeChoice,
    existingWorktreePath,
    workingDirectory: existingWorktreePath ?? input.projectDirectory,
    canCreateWorktree,
    showRefPicker: !supportsMultiplicity || isWorktree,
  };
}

/** Create's checkout request, with the model's refusal said in the user's language. */
function checkoutRequestOrExplain(
  resolve: () => PickerCheckoutRequest | undefined,
  t: TFunction,
): PickerCheckoutRequest | undefined {
  try {
    return resolve();
  } catch (error) {
    if (!(error instanceof BranchInWorktreeError)) throw error;
    const branch = error.branchName;
    throw new Error(
      error.worktree.containsCwd
        ? t("newWorkspace.errors.branchInProjectDirectory", { branch })
        : t("newWorkspace.errors.branchInWorktree", {
            branch,
            path: shortenPath(error.worktree.path),
          }),
      { cause: error },
    );
  }
}

function normalizeBranchDetails(
  data: { branchDetails?: BranchPickerDetail[]; branches?: string[] } | undefined,
): BranchPickerDetail[] {
  const details = data?.branchDetails;
  if (details && details.length > 0) return details;
  const names = data?.branches ?? [];
  return names.map((name) => ({ name, committerDate: 0 }));
}

/**
 * "background" means the user left the New workspace screen mid-creation, so nothing navigated
 * and the screen — if still mounted under another route — has to drop its pending state itself.
 */
type SubmitOutcome = "navigated" | "background";

interface SubmitDraftInput {
  clearConsumedDraft: () => void;
  agentCreation?: {
    result: Promise<AgentSnapshotPayload>;
  };
  serverId: string;
  draftKey: string;
  draftId?: string;
  draftContextScopeKey: string | null;
  initialSetup?: WorkspaceDraftTabSetup;
  workspaceId: string;
  workspaceDirectory: string;
  text: string;
  attachments: ComposerAttachment[];
  provider: AgentProvider;
  composerState: NewWorkspaceComposerState;
  supportsForgeSearch: boolean;
  resolveClient: () => DaemonClient;
  isStillOnCreateScreen: () => boolean;
}

type NewWorkspaceComposerState = NonNullable<
  ReturnType<typeof useAgentInputDraft>["composerState"]
>;

interface WorkspaceDraftSubmissionConfig {
  cwd: string;
  provider: AgentProvider;
  modeId: string | null;
  model: string | null;
  thinkingOptionId: string | null;
  providerOptions: Record<string, unknown> | undefined;
  systemPrompt: string | null;
  target: WorkspaceTabTarget;
}

interface WorkspaceCreationResult {
  workspace: ReturnType<typeof normalizeWorkspaceDescriptor>;
  agent?: AgentSnapshotPayload;
}

async function createMultiplicityWorkspace(input: {
  idempotencyKey: string;
  launchTarget: LaunchTarget;
  worktreeSlug: string;
  client: NonNullable<ReturnType<typeof useHostRuntimeClient>>;
  isolation: "local" | "worktree";
  project: HostProjectListItem;
  sourceDirectory: string;
  checkoutRequest: PickerCheckoutRequest | undefined;
  /** Names the new branch of a worktree cut from a branch. */
  branchName: string | null;
  /** Stored on the created workspace. */
  metadata: Readonly<Record<string, JsonValue>>;
  withInitialAgent: boolean;
  agent?: CreateWorkspaceRequestOptions["agent"];
  onEvent?: (snapshot: CreationSnapshot) => void;
  prompt: string;
  attachments: AgentAttachment[];
  mergeWorkspaces: (
    serverId: string,
    workspaces: ReturnType<typeof normalizeWorkspaceDescriptor>[],
  ) => void;
  serverId: string;
  createFailedMessage: string;
}): Promise<WorkspaceCreationResult> {
  const projectId = getHostProjectId(input.project, input.serverId);
  if (!projectId) throw new Error("Project is not available on the selected host");
  const isWorktree = input.isolation === "worktree";
  const firstAgentContext = buildFirstAgentContext({
    prompt: input.prompt,
    attachments: input.attachments,
  });
  const request: Omit<CreateWorkspaceRequestOptions, "idempotencyKey" | "onEvent"> = {
    agent: input.agent,
    source: isWorktree
      ? {
          kind: "worktree",
          cwd: input.sourceDirectory,
          projectId,
          worktreeSlug: input.worktreeSlug,
          ...input.checkoutRequest,
          ...(input.branchName && startsNewBranch(input.checkoutRequest)
            ? { branchName: input.branchName }
            : {}),
        }
      : {
          kind: "directory",
          path: input.sourceDirectory,
          projectId,
        },
    ...(firstAgentContext ? { firstAgentContext } : {}),
    ...(Object.keys(input.metadata).length > 0 ? { metadata: { ...input.metadata } } : {}),
  };
  const payload = await input.client.createWorkspace({
    ...request,
    idempotencyKey: draftCreationKey(input.idempotencyKey, {
      request,
      launchTarget: input.launchTarget,
    }),
    onEvent: input.onEvent,
  });
  if (payload.errorCode === REPOSITORY_HAS_NO_COMMITS) {
    throw new RepositoryHasNoCommitsError(payload.error ?? input.createFailedMessage);
  }
  if (payload.error || !payload.workspace) {
    throw new Error(payload.error ?? input.createFailedMessage);
  }
  const normalizedWorkspace = normalizeWorkspaceDescriptor(payload.workspace);
  const workspaceForInitialMerge = input.withInitialAgent
    ? { ...normalizedWorkspace, status: "running" as const, statusEnteredAt: new Date() }
    : normalizedWorkspace;
  input.mergeWorkspaces(input.serverId, [workspaceForInitialMerge]);
  return { workspace: normalizedWorkspace, agent: payload.agent };
}

interface CreateChatAgentInput {
  payload: MessagePayload;
  composerState: ReturnType<typeof useAgentInputDraft>["composerState"];
  forkDraftSetup?: PendingWorkspaceDraftSetup | null;
  ensureWorkspace: (input: {
    cwd: string;
    prompt: string;
    attachments: AgentAttachment[];
    withInitialAgent: boolean;
    agent?: CreateWorkspaceRequestOptions["agent"];
    onEvent?: (snapshot: CreationSnapshot) => void;
  }) => Promise<WorkspaceCreationResult>;
  serverId: string;
  draftKey: string;
  clearDraft: (lifecycle: "sent" | "abandoned") => void;
  draftId?: string;
  draftContextScopeKey: string | null;
  supportsForgeSearch: boolean;
  resolveClient: () => DaemonClient;
  isStillOnCreateScreen: () => boolean;
  /** Runs once the agent has started, with the workspace it started in. */
  onAgentStarted?: (workspace: { serverId: string; workspaceId: string }) => void;
  labels: {
    composerStateRequired: string;
    selectModel: string;
  };
}

function buildWorkspaceDraftSetupFromComposer(input: {
  cwd: string;
  provider: AgentProvider;
  composerState: NewWorkspaceComposerState;
}): WorkspaceDraftTabSetup {
  return {
    provider: input.provider,
    cwd: input.cwd,
    modeId: input.composerState.effectiveModeId || null,
    model: input.composerState.effectiveModelId || null,
    thinkingOptionId: input.composerState.effectiveThinkingOptionId || null,
    providerOptions: input.composerState.providerOptions ?? {},
    ...(input.composerState.selectedSystemPrompt
      ? { systemPrompt: input.composerState.selectedSystemPrompt }
      : {}),
  };
}

function buildWorkspaceDraftSetupForCreatedWorkspace(input: {
  forkDraftSetup: PendingWorkspaceDraftSetup | null | undefined;
  workspaceDirectory: string;
  provider: AgentProvider;
  composerState: NewWorkspaceComposerState;
}): WorkspaceDraftTabSetup | undefined {
  if (!input.forkDraftSetup) {
    return undefined;
  }
  return buildWorkspaceDraftSetupFromComposer({
    cwd: remapDraftCwdToWorkspace({
      cwd: input.forkDraftSetup.setup.cwd,
      sourceDirectory: input.forkDraftSetup.sourceDirectory,
      workspaceDirectory: input.workspaceDirectory,
    }),
    provider: input.provider,
    composerState: input.composerState,
  });
}

function buildComposerInitialValues(input: {
  initialSetup?: WorkspaceDraftTabSetup | null;
}): CreateAgentInitialValues | undefined {
  if (input.initialSetup) {
    return {
      provider: input.initialSetup.provider,
      modeId: input.initialSetup.modeId,
      model: input.initialSetup.model,
      thinkingOptionId: input.initialSetup.thinkingOptionId,
      systemPrompt: input.initialSetup.systemPrompt,
    };
  }
  return undefined;
}

const pendingWorkspaceSubmissions = new Map<string, Promise<SubmitOutcome>>();
function runCreateChatAgent(input: CreateChatAgentInput): Promise<SubmitOutcome> {
  const key = JSON.stringify([input.serverId, input.draftId]);
  const pending = pendingWorkspaceSubmissions.get(key);
  if (pending) return pending;
  const submission = Promise.resolve().then(() => createWorkspaceChatAgent(input));
  pendingWorkspaceSubmissions.set(key, submission);
  void submission.finally(() => pendingWorkspaceSubmissions.delete(key)).catch(() => undefined);
  return submission;
}

async function createWorkspaceChatAgent(input: CreateChatAgentInput): Promise<SubmitOutcome> {
  const { payload, composerState, ensureWorkspace, serverId } = input;
  const clearConsumedDraft = captureWorkspaceDraftCleanup(input);
  const { text, attachments, cwd } = payload;
  if (!composerState) {
    throw new Error(input.labels.composerStateRequired);
  }
  const provider = composerState.selectedProvider;
  if (!provider) {
    throw new Error(input.labels.selectModel);
  }
  const attachmentSubmitFormat = resolveComposerAttachmentSubmitFormat({
    supportsForgeAttachments: input.supportsForgeSearch,
  });
  const { attachments: reviewAttachments } = splitComposerAttachmentsForSubmit(attachments, {
    format: attachmentSubmitFormat,
  });
  const workspaceNamingAttachments = getWorkspaceNamingAttachments(reviewAttachments);
  const wirePayload = splitComposerAttachmentsForSubmit(attachments, {
    format: attachmentSubmitFormat,
  });
  const imagePayload =
    wirePayload.images.length > 0
      ? await prepareImageAttachmentsForSend({
          client: input.resolveClient(),
          images: wirePayload.images,
        })
      : {};
  // FSH: a fork from another host carries its chat's images, read from the source host.
  const historyImages = await readForkHistoryImages({
    source: input.forkDraftSetup?.forkSource,
    serverId,
    attachments: wirePayload.attachments,
    readFile: resolveForkSourceReadFile(input.forkDraftSetup),
  });
  const images = [...(imagePayload.images ?? []), ...historyImages];
  const mergedAttachments = [
    ...(wirePayload.attachments ?? []),
    ...(imagePayload.attachments ?? []),
  ];
  let navigated = false;
  const delivery: { outcome: SubmitOutcome } = { outcome: "background" };
  const initialAgent: NonNullable<CreateWorkspaceRequestOptions["agent"]> = {
    config: {
      provider,
      cwd,
      modeId: composerState.effectiveModeId || undefined,
      model: composerState.effectiveModelId || undefined,
      thinkingOptionId: composerState.effectiveThinkingOptionId || undefined,
      providerOptions: composerState.providerOptions,
      ...(composerState.selectedSystemPrompt
        ? { systemPrompt: composerState.selectedSystemPrompt }
        : {}),
    },
    ...(Object.keys(composerState.metadata).length > 0 ? { metadata: composerState.metadata } : {}),
    initialPrompt: text,
    clientMessageId: `${input.draftId}:initial-message`,
    ...(images.length > 0 ? { images } : {}),
    attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
  };
  // Assigned inside `execute`; the cast keeps TS from narrowing it to null at the read below.
  let created = null as { workspaceId: string; agentId: string } | null;
  const execute = async (): Promise<AgentSnapshotPayload> => {
    const { workspace: createdWorkspace, agent } = await ensureWorkspace({
      cwd,
      prompt: text,
      attachments: workspaceNamingAttachments,
      withInitialAgent: true,
      agent: initialAgent,
      onEvent: (snapshot) => {
        if (!snapshot.workspace || navigated) return;
        navigated = true;
        if (!input.isStillOnCreateScreen()) return;
        const workspace = normalizeWorkspaceDescriptor(snapshot.workspace);
        getHostRuntimeStore().acceptWorkspaceSnapshots(serverId, [
          { ...workspace, status: "running" },
        ]);
        const initialSetup = buildWorkspaceDraftSetupForCreatedWorkspace({
          forkDraftSetup: input.forkDraftSetup,
          workspaceDirectory: workspace.workspaceDirectory,
          provider,
          composerState,
        });
        delivery.outcome = submitWorkspaceDraft({
          clearConsumedDraft,
          draftKey: input.draftKey,
          draftContextScopeKey: input.draftContextScopeKey,
          resolveClient: input.resolveClient,
          isStillOnCreateScreen: input.isStillOnCreateScreen,
          serverId,
          draftId: input.draftId,
          initialSetup,
          workspaceId: workspace.id,
          workspaceDirectory: workspace.workspaceDirectory,
          text,
          attachments,
          provider,
          composerState,
          supportsForgeSearch: input.supportsForgeSearch,
          agentCreation,
        });
      },
    });
    if (!agent) throw new Error("Workspace creation returned no agent");
    created = { workspaceId: createdWorkspace.id, agentId: agent.id };
    return agent;
  };
  // A retry after a failed agent start belongs to the ready workspace's draft, not to this creation.
  const agentCreation = { result: Promise.resolve().then(() => execute()) };
  try {
    await agentCreation.result;
  } catch (error) {
    // Once handed off to the workspace draft tab, that tab owns surfacing agent startup errors.
    if (delivery.outcome === "navigated") return delivery.outcome;
    throw error;
  }
  if (created) reportChatAgentStarted(input, created);
  if (delivery.outcome === "background") clearConsumedDraft();
  return delivery.outcome;
}

function reportChatAgentStarted(
  input: CreateChatAgentInput,
  created: { workspaceId: string; agentId: string },
): void {
  const { serverId } = input;
  input.onAgentStarted?.({ serverId, workspaceId: created.workspaceId });
  input.forkDraftSetup?.onAgentStarted?.({ serverId, ...created });
}

function resolveForkSourceReadFile(forkDraftSetup: PendingWorkspaceDraftSetup | null | undefined) {
  const sourceServerId = forkDraftSetup?.forkSource?.serverId;
  const client = sourceServerId ? getHostRuntimeStore().getClient(sourceServerId) : null;
  if (!client) return null;
  return (cwd: string, path: string, maxBytes: number) =>
    client.readFile(cwd, path, undefined, maxBytes);
}

/** A fork's agent setup for the picked host: another host gets a provider and model it has. */
function useForkSetupForHost(input: {
  forkDraftSetup: PendingWorkspaceDraftSetup | null | undefined;
  serverId: string;
  cwd: string | null;
}): WorkspaceDraftTabSetup | undefined {
  const { forkDraftSetup, serverId } = input;
  const source = forkDraftSetup?.forkSource;
  const { entries } = useProvidersSnapshot(serverId, {
    cwd: input.cwd,
    enabled: isForkSourceOnOtherHost(source, serverId),
  });
  return useMemo(
    () =>
      forkDraftSetup
        ? resolveForkSetupForHost({ setup: forkDraftSetup.setup, source, serverId, entries })
        : undefined,
    [entries, forkDraftSetup, serverId, source],
  );
}

function buildComposerConfig(input: {
  serverId: string;
  workspaceDirectory: string | null;
  sourceDirectory: string | null;
  initialSetup?: WorkspaceDraftTabSetup | null;
}): Parameters<typeof useAgentInputDraft>[0]["composer"] {
  const { serverId, workspaceDirectory, sourceDirectory, initialSetup } = input;
  const workingDir = workspaceDirectory || sourceDirectory || undefined;
  return {
    initialServerId: serverId || null,
    initialValues: buildComposerInitialValues({ initialSetup }),
    initialProviderOptions: initialSetup?.providerOptions,
    context: "new-workspace" as const,
    isVisible: true,
    lockedWorkingDir: workingDir,
  };
}

function usePendingWorkspaceDraftSetup(
  draftId: string | undefined,
): PendingWorkspaceDraftSetup | null {
  const normalizedDraftId = draftId?.trim() ?? "";
  return useWorkspaceDraftSubmissionStore((state) => {
    if (!normalizedDraftId) {
      return null;
    }
    return state.setupByDraftId[normalizedDraftId] ?? null;
  });
}

function resolveWorkspaceDraftSubmissionConfig(input: {
  draftId: string;
  workspaceDirectory: string;
  provider: AgentProvider;
  composerState: NewWorkspaceComposerState;
  initialSetup?: WorkspaceDraftTabSetup;
}): WorkspaceDraftSubmissionConfig {
  const { draftId, workspaceDirectory, provider, composerState, initialSetup } = input;
  if (initialSetup) {
    return {
      cwd: initialSetup.cwd,
      provider: initialSetup.provider,
      modeId: initialSetup.modeId,
      model: initialSetup.model,
      thinkingOptionId: initialSetup.thinkingOptionId,
      providerOptions: initialSetup.providerOptions,
      systemPrompt: initialSetup.systemPrompt ?? null,
      target: { kind: "draft", draftId, setup: initialSetup },
    };
  }
  return {
    cwd: workspaceDirectory,
    provider,
    modeId: composerState.effectiveModeId || null,
    model: composerState.effectiveModelId || null,
    thinkingOptionId: composerState.effectiveThinkingOptionId || null,
    providerOptions: composerState.providerOptions,
    systemPrompt: composerState.selectedSystemPrompt || null,
    target: { kind: "draft", draftId },
  };
}

function submitWorkspaceDraft(input: SubmitDraftInput): SubmitOutcome {
  const {
    serverId,
    draftId: draftIdInput,
    workspaceId,
    workspaceDirectory,
    text,
    attachments,
    provider,
    composerState,
    initialSetup,
  } = input;
  const draftId = draftIdInput?.trim() || generateDraftId();
  const clientMessageId = `${draftId}:initial-message`;
  const timestamp = Date.now();
  const wirePayload = splitComposerAttachmentsForSubmit(attachments, {
    format: resolveComposerAttachmentSubmitFormat({
      supportsForgeAttachments: input.supportsForgeSearch,
    }),
  });
  const submission = resolveWorkspaceDraftSubmissionConfig({
    draftId,
    workspaceDirectory,
    provider,
    composerState,
    initialSetup,
  });
  const started = useCreateFlowStore.getState().trySetPending({
    serverId,
    draftId,
    workspaceId,
    agentId: null,
    clientMessageId,
    text: text.trim(),
    timestamp,
    ...(wirePayload.images.length > 0 ? { images: wirePayload.images } : {}),
    ...(wirePayload.attachments.length > 0 ? { attachments: wirePayload.attachments } : {}),
  });
  if (!started) return "navigated";
  useWorkspaceDraftSubmissionStore.getState().setPending({
    serverId,
    workspaceId,
    draftId,
    text: text.trim(),
    attachments,
    cwd: submission.cwd,
    provider: submission.provider,
    clientMessageId,
    timestamp,
    ...(submission.modeId ? { modeId: submission.modeId } : {}),
    ...(submission.model ? { model: submission.model } : {}),
    ...(submission.thinkingOptionId ? { thinkingOptionId: submission.thinkingOptionId } : {}),
    ...(submission.providerOptions ? { providerOptions: submission.providerOptions } : {}),
    ...(submission.systemPrompt ? { systemPrompt: submission.systemPrompt } : {}),
    allowEmptyText: true,
    agentCreation: input.agentCreation,
  });
  handOffDraftMetadata({ serverId, draftId, metadata: composerState.metadata });
  navigateToWorkspace({
    serverId,
    workspaceId,
    target: submission.target,
  });
  return "navigated";
}

function useNewWorkspaceHostSelector(input: {
  initialServerId: string;
  allServerIds: string[];
  projects: HostProjectListItem[];
  lastActiveProject: HostProjectListItem | null;
  hostConnectionStatusByServerId: ReadonlyMap<string, HostRuntimeConnectionStatus>;
  workspaceMultiplicityByServerId: ReadonlyMap<string, boolean>;
}) {
  const routeServerId = input.initialServerId.trim();
  const defaultServerId = useMemo(
    () =>
      resolveNewWorkspaceInitialServerId({
        allServerIds: input.allServerIds,
        routeServerId: input.initialServerId,
        lastActiveProject: input.lastActiveProject,
        projects: input.projects,
        hostConnectionStatusByServerId: input.hostConnectionStatusByServerId,
        workspaceMultiplicityByServerId: input.workspaceMultiplicityByServerId,
      }),
    [
      input.allServerIds,
      input.hostConnectionStatusByServerId,
      input.initialServerId,
      input.lastActiveProject,
      input.projects,
      input.workspaceMultiplicityByServerId,
    ],
  );
  const [automaticSelection, setAutomaticSelection] = useState(() => ({
    routeServerId,
    serverId: defaultServerId,
  }));
  const [manualSelection, setManualSelection] = useState<{
    routeServerId: string;
    serverId: string;
  } | null>(null);
  const [hostPickerOpen, setHostPickerOpen] = useState(false);

  useEffect(() => {
    setAutomaticSelection((current) => {
      const nextServerId =
        current.routeServerId === routeServerId
          ? resolveNewWorkspaceAutomaticServerId({
              allServerIds: input.allServerIds,
              routeServerId: input.initialServerId,
              lastActiveProject: input.lastActiveProject,
              projects: input.projects,
              hostConnectionStatusByServerId: input.hostConnectionStatusByServerId,
              workspaceMultiplicityByServerId: input.workspaceMultiplicityByServerId,
              currentServerId: current.serverId,
              nextServerId: defaultServerId,
            })
          : defaultServerId;

      if (current.routeServerId === routeServerId && current.serverId === nextServerId) {
        return current;
      }

      return { routeServerId, serverId: nextServerId };
    });
  }, [
    defaultServerId,
    input.allServerIds,
    input.hostConnectionStatusByServerId,
    input.initialServerId,
    input.lastActiveProject,
    input.projects,
    input.workspaceMultiplicityByServerId,
    routeServerId,
  ]);

  const automaticServerId =
    automaticSelection.routeServerId === routeServerId &&
    input.allServerIds.includes(automaticSelection.serverId)
      ? automaticSelection.serverId
      : defaultServerId;
  const selectedServerId =
    manualSelection?.routeServerId === routeServerId &&
    input.allServerIds.includes(manualSelection.serverId)
      ? manualSelection.serverId
      : automaticServerId;

  const handleSelectHost = useCallback(
    (id: string) => {
      setManualSelection({ routeServerId, serverId: id });
      setHostPickerOpen(false);
    },
    [routeServerId],
  );

  const handleHostPickerOpenChange = useCallback((open: boolean) => {
    setHostPickerOpen(open);
  }, []);

  const openHostPicker = useCallback(() => {
    setHostPickerOpen(true);
  }, []);

  return {
    selectedServerId,
    hostPickerOpen,
    handleSelectHost,
    handleHostPickerOpenChange,
    openHostPicker,
  };
}

interface NewWorkspaceInitialContextState {
  allHosts: HostProfile[];
  selectedServerId: string;
  hostPickerOpen: boolean;
  handleSelectHost: (id: string) => void;
  handleHostPickerOpenChange: (open: boolean) => void;
  openHostPicker: () => void;
  projects: HostProjectListItem[];
  routeProject: HostProjectListItem | null;
  routeProjectContextViewKey: string | null;
  lastActiveProject: HostProjectListItem | null;
}

function useNewWorkspaceInitialContext({
  serverId,
  sourceDirectory: sourceDirectoryProp,
  projectId,
  displayName: displayNameProp,
}: NewWorkspaceScreenProps): NewWorkspaceInitialContextState {
  const allHosts = useHosts();
  const allServerIds = useMemo(() => allHosts.map((h) => h.serverId), [allHosts]);
  const projects = useHostProjects(allServerIds);
  const routeDisplayName = displayNameProp?.trim() ?? "";
  const routePlacement = useMemo(
    () =>
      hostProjectFromRoute({
        serverId,
        projectId,
        displayName: routeDisplayName,
        sourceDirectory: sourceDirectoryProp,
      }),
    [projectId, routeDisplayName, serverId, sourceDirectoryProp],
  );
  const routeProject = useMemo(() => {
    if (!routePlacement) return null;
    return (
      resolveHostProjectCandidate({
        candidate: routePlacement,
        projects,
        serverId,
      }) ?? routePlacement
    );
  }, [projects, routePlacement, serverId]);
  const lastWorkspaceSelection = useLastWorkspaceSelection();
  const lastWorkspaceServerId = useMemo(
    () =>
      lastWorkspaceSelection && allServerIds.includes(lastWorkspaceSelection.serverId)
        ? lastWorkspaceSelection.serverId
        : null,
    [allServerIds, lastWorkspaceSelection],
  );
  const lastWorkspaceId = lastWorkspaceServerId ? lastWorkspaceSelection!.workspaceId : null;
  const lastWorkspace = useWorkspace(lastWorkspaceServerId, lastWorkspaceId);
  const lastActiveProject = useMemo(
    () =>
      lastWorkspaceServerId
        ? hostProjectFromWorkspace({ serverId: lastWorkspaceServerId, workspace: lastWorkspace })
        : null,
    [lastWorkspace, lastWorkspaceServerId],
  );
  const hostConnectionStatusByServerId = useHostRuntimeConnectionStatuses(allServerIds);
  const workspaceMultiplicityByServerId = useHostFeatureMap(allServerIds, "workspaceMultiplicity");
  const {
    selectedServerId,
    hostPickerOpen,
    handleSelectHost,
    handleHostPickerOpenChange,
    openHostPicker,
  } = useNewWorkspaceHostSelector({
    initialServerId: serverId,
    allServerIds,
    projects,
    lastActiveProject,
    hostConnectionStatusByServerId,
    workspaceMultiplicityByServerId,
  });

  return {
    allHosts,
    selectedServerId,
    hostPickerOpen,
    handleSelectHost,
    handleHostPickerOpenChange,
    openHostPicker,
    projects,
    routeProject,
    routeProjectContextViewKey: routePlacement?.viewKey ?? null,
    lastActiveProject,
  };
}

export function NewWorkspaceScreen({
  serverId,
  sourceDirectory: sourceDirectoryProp,
  projectId,
  displayName: displayNameProp,
  draftId,
  onStartAnother,
}: NewWorkspaceScreenProps) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const toast = useToast();
  const composerEditing = useNewWorkspaceComposerEditing();
  const { leaveFullscreen } = composerEditing;
  const mergeWorkspaces = useCallback(
    (targetServerId: string, workspaces: Iterable<WorkspaceDescriptor>) => {
      getHostRuntimeStore().acceptWorkspaceSnapshots(targetServerId, Array.from(workspaces));
    },
    [],
  );
  const {
    allHosts,
    selectedServerId,
    hostPickerOpen,
    handleSelectHost,
    handleHostPickerOpenChange,
    openHostPicker,
    projects,
    routeProject,
    routeProjectContextViewKey,
    lastActiveProject,
  } = useNewWorkspaceInitialContext({
    serverId,
    sourceDirectory: sourceDirectoryProp,
    projectId,
    displayName: displayNameProp,
  });
  // COMPAT(workspaceMultiplicity): added in v0.1.97, drop the gate when floor >= v0.1.97
  const supportsWorkspaceMultiplicity = useHostFeature(selectedServerId, "workspaceMultiplicity");
  const supportsForgeSearch = useHostFeature(selectedServerId, "forgeSearch");
  const supportsInitialBranch = useHostFeature(selectedServerId, "checkoutCreateInitialBranch");
  const [emptyRepositoryRequest, setEmptyRepositoryRequest] =
    useState<InitialBranchSheetRequest | null>(null);
  const askEmptyRepository = useCallback(
    (prompt: EmptyRepositoryPrompt) =>
      new Promise<EmptyRepositoryChoice>((resolve) => {
        setEmptyRepositoryRequest({
          ...prompt,
          resolve: (choice) => {
            setEmptyRepositoryRequest(null);
            resolve(choice);
          },
        });
      }),
    [],
  );
  const [creationIdentity] = useState(() => ({
    draftId: draftId ?? generateDraftId(),
    worktreeSlug: createNameId(),
  }));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [creationResult, setCreationResult] = useState<
    WorkspaceCreationResult | { workspace: null }
  >({ workspace: null });
  const [pendingAction, setPendingAction] = useState<"chat" | "empty" | "terminal" | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const openAddProjectPicker = useOpenAddProject();
  const [isolationPickerOpen, setIsolationPickerOpen] = useState(false);
  const [pickerSearchQuery, setPickerSearchQuery] = useState("");
  const [debouncedPickerSearchQuery, setDebouncedPickerSearchQuery] = useState("");
  const pickerAnchorRef = useRef<View>(null);
  const projectPickerAnchorRef = useRef<View>(null);
  const isolationPickerAnchorRef = useRef<View>(null);
  const hostPickerAnchorRef = useRef<View | null>(null);
  const isDraftHandoffActive = useIsNewWorkspaceDraftHandoffActive({ draftId, selectedServerId });
  const isScreenPresent = useNewWorkspaceScreenPresence();
  // Set by "Start another": the in-flight creation must not navigate once the user moved on.
  const detachedRef = useRef(false);
  const isStillOnCreateScreen = useCallback(
    () => !detachedRef.current && isScreenPresent(),
    [isScreenPresent],
  );
  const isScreenFocused = useIsFocused();

  // Launch target: what the composer submits to (chat agent, or a terminal
  // profile). Mirrors useWorkspaceIsolation's pattern below: the derived
  // value reads live from preferences until the user manually picks
  // something in this screen, so the async preferences load doesn't race a
  // frozen useState initializer.
  const { preferences: formPreferences, updatePreferences: updateFormPreferences } =
    useFormPreferences();
  const { config: daemonConfig } = useDaemonConfig(selectedServerId);
  const terminalProfiles: readonly TerminalProfile[] = useMemo(
    () => resolveTerminalProfiles(daemonConfig?.terminalProfiles),
    [daemonConfig?.terminalProfiles],
  );
  // Manual selection wins once the user picks something; until then the target
  // reads live from preferences so the async load can't race a frozen
  // initializer. Both go through `resolveLaunchTarget`, so a profile deleted
  // daemon-side falls back to chat rather than leaving a dead selection.
  const [manualLaunchTarget, setManualLaunchTarget] = useState<LaunchTarget | null>(null);
  const launchTarget = useMemo(
    () => resolveLaunchTarget(manualLaunchTarget ?? formPreferences.launchTarget, terminalProfiles),
    [manualLaunchTarget, formPreferences.launchTarget, terminalProfiles],
  );
  const [terminalPromptText, setTerminalPromptText] = useState("");
  const {
    isTerminalLaunch,
    selectedTerminalProfile,
    terminalTakesPrompt,
    terminalComposerValue,
    terminalPlaceholder,
    terminalSubmitLabel,
    launchFocusKey,
  } = useTerminalComposerState({ launchTarget, terminalProfiles, terminalPromptText });
  const terminalTextSource = useMemo(
    () => ({
      getSnapshot: () => terminalComposerValue,
      subscribe: (_listener: () => void) => () => {},
    }),
    [terminalComposerValue],
  );
  const terminalTextReplacement = useMemo(
    () => ({ kind: "replace" as const, key: launchFocusKey, text: terminalComposerValue }),
    [launchFocusKey, terminalComposerValue],
  );

  useEffect(() => {
    const trimmed = pickerSearchQuery.trim();
    if (!trimmed) {
      setDebouncedPickerSearchQuery("");
      return;
    }
    const timer = setTimeout(() => setDebouncedPickerSearchQuery(trimmed), 180);
    return () => clearTimeout(timer);
  }, [pickerSearchQuery]);

  const { workspace } = creationResult;
  const client = useHostRuntimeClient(selectedServerId);
  const isConnected = useHostRuntimeIsConnected(selectedServerId);
  const forkDraftSetup = usePendingWorkspaceDraftSetup(draftId);
  const archiveForkSourceSwitch = useArchiveForkSourceSwitch({
    draftId,
    forkDraftSetup,
    toast,
    isTerminalLaunch,
  });
  const {
    selectedProject,
    selectedSourceDirectory,
    projectPickerOptions,
    projectByOptionId,
    recentProjectChoices,
    pinnedProjectChoices,
    selectedProjectOptionId,
    projectTriggerLabel,
    handleSelectProjectOption: selectProjectOption,
  } = useNewWorkspaceProjectPicker({
    selectedServerId,
    projects,
    routeProject,
    routeProjectContextViewKey,
    lastActiveProject,
    allowAllProjects: supportsWorkspaceMultiplicity,
    routeProjectOnly: isForkSourceOnOtherHost(forkDraftSetup?.forkSource, selectedServerId),
  });
  const projectIconTargets = useMemo(
    () => buildNewWorkspaceProjectIconTargets(projects, selectedServerId),
    [projects, selectedServerId],
  );

  const projectIconDataByProjectViewKey = useProjectIcons({
    projects: projectIconTargets,
  });
  // Set when a failed creation's prompt could not go back into the shared draft.
  const [ownDraftId, setOwnDraftId] = useState<string | null>(null);
  const openDraftId = ownDraftId ?? draftId;
  const draftKey = buildNewWorkspaceDraftKey(openDraftId);
  const draftContextScopeKey = useDraftWorkspaceAttachmentScopeKey(draftId);
  const visibleDraftContextScopeKeys = useMemo(
    () => resolveVisibleDraftContextScopeKeys({ isDraftHandoffActive, draftContextScopeKey }),
    [draftContextScopeKey, isDraftHandoffActive],
  );
  const forkSetup = useForkSetupForHost({
    forkDraftSetup,
    serverId: selectedServerId,
    cwd: selectedSourceDirectory,
  });
  const chatDraft = useAgentInputDraft({
    draftKey,
    composer: buildComposerConfig({
      serverId: selectedServerId,
      workspaceDirectory: workspace?.workspaceDirectory ?? null,
      sourceDirectory: selectedSourceDirectory,
      initialSetup: forkSetup,
    }),
  });
  const composerState = chatDraft.composerState;
  useRecordNewWorkspaceDraft({
    draftKey,
    draftId: openDraftId,
    serverId: selectedServerId,
    sourceDirectory: selectedSourceDirectory,
    project: selectedProject,
    routeProjectName: displayNameProp,
    forkSetup: forkDraftSetup,
  });
  const supportsWorktreeList = useHostFeature(selectedServerId, "checkoutWorktreeList");
  const projectWorktrees = useProjectWorktrees({
    client,
    serverId: selectedServerId,
    cwd: selectedSourceDirectory,
    enabled: supportsWorktreeList && isConnected,
  });
  const { setup, pluginProject, canCreateWorktree, isPending } = usePluginSetup({
    serverId: selectedServerId,
    project: selectedProject,
    worktrees: projectWorktrees,
    supportsMultiplicity: supportsWorkspaceMultiplicity,
    pendingAction,
    isDraftHandoffActive,
    updatePreferences: updateFormPreferences,
    setAttachments: chatDraft.setAttachments,
  });
  const dispatchPickerSelection = setup.dispatchPicker;
  const setupState = useNewWorkspaceSetupState(setup);
  const selectedItem = setupState.pickerSelection.selectedItem;
  const supportsRefActions = useHostFeature(selectedServerId, "worktreeRefActions");
  const { refActions } = setupState;
  const refActionFor = useMemo(
    () => ({
      branch: refActionOf({ refActions, supportsRefActions, kind: "branch" }),
      "github-pr": refActionOf({ refActions, supportsRefActions, kind: "github-pr" }),
    }),
    [refActions, supportsRefActions],
  );
  const existingWorktrees = useExistingWorktrees(projectWorktrees);

  const handleForgeChangeRequestDetected = useCallback(() => {
    dispatchPickerSelection({ type: "pr-detected" });
  }, [dispatchPickerSelection]);

  const handleForgeChangeRequestAutoAttach = useCallback(
    (item: ForgeSearchItem) => {
      dispatchPickerSelection({
        type: "pr-added",
        item: { kind: "github-pr", item },
      });
    },
    [dispatchPickerSelection],
  );

  const withConnectedClient = useCallback(() => {
    const connectedClient = getHostRuntimeStore().getClient(selectedServerId);
    if (!connectedClient?.isConnected) {
      throw new Error(t("newWorkspace.errors.hostDisconnected"));
    }
    return connectedClient;
  }, [selectedServerId, t]);

  const clientReady = isConnected && Boolean(client);

  const { status: checkoutStatus } = useCheckoutStatusQuery({
    serverId: selectedServerId,
    cwd: selectedSourceDirectory ?? "",
  });

  const {
    effectiveIsolation,
    setIsolation,
    showRefPicker,
    choice,
    existingWorktreePath,
    workingDirectory,
  } = useWorkspaceIsolation({
    setup,
    supportsMultiplicity: supportsWorkspaceMultiplicity,
    canCreateWorktree,
    existingWorktrees,
    projectDirectory: selectedSourceDirectory,
  });

  const {
    branchDetails,
    prItems,
    changeRequestContext,
    isBranchesLoading,
    isBranchesFetching,
    isPrsFetching,
  } = useRefPickerQueries({
    client,
    clientReady,
    serverId: selectedServerId,
    sourceDirectory: selectedSourceDirectory,
    pickerOpen,
    showRefPicker,
    isScreenFocused,
    debouncedSearchQuery: debouncedPickerSearchQuery,
    supportsForgeSearch,
    selectedItem,
    withConnectedClient,
  });

  const workspaceStart = forkDraftSetup ? "fork" : "fresh";
  const baseItem = useMemo(
    () =>
      selectedItem ??
      (checkoutStatus ? defaultBasePickerItem(checkoutStatus, workspaceStart) : null),
    [checkoutStatus, selectedItem, workspaceStart],
  );
  const { options, itemById, selectedOptionId }: PickerOptionData = useMemo(
    () =>
      buildPickerOptionData({
        branchDetails,
        prItems,
        baseItem,
      }),
    [baseItem, branchDetails, prItems],
  );
  const triggerLabel = useMemo(() => {
    const displayItem = itemById.get(selectedOptionId);
    return displayItem ? pickerItemLabel(displayItem) : "main";
  }, [itemById, selectedOptionId]);
  const selectPickerItem = useCallback(
    (item: PickerItem) => {
      setup.chooseRef(item);
      setPickerOpen(false);
    },
    [setup],
  );

  const pluginScreen = useMemo<NewWorkspaceItemsScreen>(
    () => ({ project: pluginProject, isolation: effectiveIsolation, baseItem, locked: isPending }),
    [baseItem, effectiveIsolation, isPending, pluginProject],
  );

  const handleSelectOption = useCallback(
    (id: string) => {
      const item = itemById.get(id);
      if (!item) return;
      selectPickerItem(item);
    },
    [itemById, selectPickerItem],
  );

  const clearPickerSelectionForTargetChange = useCallback(
    (currentTargetId: string, nextTargetId: string) => {
      const nextAttachments = clearPickerPrAttachmentForTargetChange({
        attachments: chatDraft.attachments,
        currentTargetId,
        nextTargetId,
      });
      if (nextAttachments === chatDraft.attachments) return;
      chatDraft.setAttachments(nextAttachments);
      dispatchPickerSelection({ type: "target-changed" });
    },
    [chatDraft, dispatchPickerSelection],
  );

  const handleSelectProjectOption = useCallback(
    (id: string) => {
      // selectProjectOption enforces selectability (worktree-only when
      // multiplicity is off, any project when it's on); don't re-gate here on
      // canCreateWorktree or non-git projects become unselectable.
      selectProjectOption(id);
      setProjectPickerOpen(false);
      clearPickerSelectionForTargetChange(selectedProjectOptionId, id);
    },
    [clearPickerSelectionForTargetChange, selectProjectOption, selectedProjectOptionId],
  );

  const handleSelectWorkspaceHost = useCallback(
    (id: string) => {
      handleSelectHost(id);
      clearPickerSelectionForTargetChange(selectedServerId, id);
    },
    [clearPickerSelectionForTargetChange, handleSelectHost, selectedServerId],
  );

  const handleAddProject = useCallback(() => {
    setProjectPickerOpen(false);
    openAddProjectPicker(selectedServerId);
  }, [openAddProjectPicker, selectedServerId]);

  const handleAddHost = useAddHost();

  const openPicker = useCallback(() => {
    setPickerOpen(true);
  }, []);

  const openProjectPicker = useCallback(() => {
    setProjectPickerOpen(true);
  }, []);

  // On this screen, both project-pick and new-workspace open the chooser. The
  // screen's scope takes them ahead of global new-workspace navigation, which
  // would drop the draft.
  const actionScope = useActionScope("paseo/new-workspace", { active: isScreenFocused });
  useActionHandler(PROJECT_PICK_ACTIONS, openProjectPicker, {
    scope: actionScope,
    enabled: isStillOnCreateScreen,
  });

  const openIsolationPicker = useCallback(() => {
    setIsolationPickerOpen(true);
  }, []);

  const handleIsolationPickerOpenChange = useCallback((nextOpen: boolean) => {
    setIsolationPickerOpen(nextOpen);
  }, []);

  const handleClearDraft = useCallback(() => {
    // No-op: submitting already moved the prompt out of the draft, and a failure puts it back.
  }, []);

  const handlePickerOpenChange = useCallback((nextOpen: boolean) => {
    setPickerOpen(nextOpen);
    if (!nextOpen) {
      setPickerSearchQuery("");
    }
  }, []);

  const handleProjectPickerOpenChange = useCallback((nextOpen: boolean) => {
    setProjectPickerOpen(nextOpen);
  }, []);

  const ensureWorkspace = useCallback(
    async (input: {
      cwd: string;
      prompt: string;
      attachments: AgentAttachment[];
      withInitialAgent: boolean;
      agent?: CreateWorkspaceRequestOptions["agent"];
      onEvent?: (snapshot: CreationSnapshot) => void;
    }) => {
      if (creationResult.workspace) {
        return creationResult;
      }
      if (!selectedProject) {
        throw new Error("Choose a project");
      }
      if (!selectedSourceDirectory || !workingDirectory) {
        throw new Error("Choose a host for this project");
      }
      const connectedClient = withConnectedClient();
      const createsWorktree = !supportsWorkspaceMultiplicity || effectiveIsolation === "worktree";
      // FSH: creation doesn't wait on checkout status, which can take minutes on a busy daemon.
      // With nothing picked and no status yet, a bare branch-off lets the daemon resolve the same
      // default base `defaultBasePickerItem` describes. A fork starts from the source agent's
      // branch, which only the status names, so it still waits.
      const checkoutStatusForCreate =
        createsWorktree && !checkoutStatus && !selectedItem && workspaceStart === "fork"
          ? await ensureCheckoutStatus({
              queryClient,
              client: connectedClient,
              serverId: selectedServerId,
              cwd: selectedSourceDirectory,
            })
          : checkoutStatus;
      const createBaseItem =
        selectedItem ??
        (checkoutStatusForCreate
          ? defaultBasePickerItem(checkoutStatusForCreate, workspaceStart)
          : null);
      let checkoutRequest: PickerCheckoutRequest | { action: "branch-off" } | undefined;
      if (createsWorktree) {
        checkoutRequest = createBaseItem
          ? checkoutRequestOrExplain(() => setup.checkoutRequestFor(createBaseItem), t)
          : { action: "branch-off" as const };
      }
      const sourceDirectory = workingDirectory;
      const create = (isolation: "local" | "worktree") =>
        createMultiplicityWorkspace({
          // The worktree attempt is a different request, so the local fallback needs its own key.
          idempotencyKey:
            isolation === "local" && createsWorktree
              ? `${creationIdentity.draftId}:local`
              : creationIdentity.draftId,
          launchTarget,
          worktreeSlug: creationIdentity.worktreeSlug,
          client: connectedClient,
          isolation,
          project: selectedProject,
          sourceDirectory,
          checkoutRequest: isolation === "worktree" ? checkoutRequest : undefined,
          branchName: setup.getSnapshot().branch,
          metadata: setup.getSnapshot().metadata,
          withInitialAgent: input.withInitialAgent,
          prompt: input.prompt,
          attachments: input.attachments,
          agent: input.agent,
          onEvent: input.onEvent,
          mergeWorkspaces,
          serverId: selectedServerId,
          createFailedMessage: t("newWorkspace.errors.createWorktreeFailed"),
        });
      const isolation = createsWorktree ? "worktree" : "local";
      let normalizedWorkspace: WorkspaceCreationResult;
      try {
        normalizedWorkspace = await create(isolation);
      } catch (error) {
        if (!(error instanceof RepositoryHasNoCommitsError) || !supportsInitialBranch) {
          throw error;
        }
        const emptyRepositoryChoice = await resolveEmptyRepository({
          client: connectedClient,
          cwd: sourceDirectory,
          ask: askEmptyRepository,
        });
        if (emptyRepositoryChoice === "cancelled") {
          throw error;
        }
        normalizedWorkspace = await create(
          emptyRepositoryChoice === "local" ? "local" : "worktree",
        );
      }
      setCreationResult(normalizedWorkspace);
      return normalizedWorkspace;
    },
    [
      checkoutStatus,
      creationIdentity,
      creationResult,
      effectiveIsolation,
      launchTarget,
      mergeWorkspaces,
      queryClient,
      selectedItem,
      selectedProject,
      selectedServerId,
      selectedSourceDirectory,
      setup,
      askEmptyRepository,
      supportsInitialBranch,
      supportsWorkspaceMultiplicity,
      t,
      withConnectedClient,
      workingDirectory,
      workspaceStart,
    ],
  );

  // Listed under Drafts right away: this screen may sit behind another New workspace screen, or be gone.
  const switchToOwnDraft = useCallback(
    (nextDraftId: string) => {
      recordNewWorkspaceDraft({
        draftKey: buildNewWorkspaceDraftKey(nextDraftId),
        draftId: nextDraftId,
        serverId: selectedServerId,
        sourceDirectory: selectedSourceDirectory,
        project: selectedProject,
        routeProjectName: displayNameProp,
        forkSetup: forkDraftSetup,
      });
      setOwnDraftId(nextDraftId);
    },
    [displayNameProp, forkDraftSetup, selectedProject, selectedServerId, selectedSourceDirectory],
  );
  const { setTakenPrompt, returnInputToDraft, giveBackTakenPrompt, composerInput } = useTakenPrompt(
    chatDraft,
    switchToOwnDraft,
  );

  const handleSubmitNewWorkspace = useCallback(
    async (payload: MessagePayload) => {
      // Before the first await: until then another New workspace screen can submit the prompt too.
      const isEmpty = isEmptyWorkspaceSubmission(payload);
      const taken = isEmpty
        ? null
        : takeWorkspacePrompt({ draftKey, text: payload.text, clearDraft: chatDraft.clear });
      setTakenPrompt(taken);
      try {
        setErrorMessage(null);
        await composerState?.persistFormPreferences();
        await updateFormPreferences({ launchTarget });
        if (isEmpty) {
          setPendingAction("empty");
          let outcome: SubmitOutcome = "background";
          await runCreateEmptyWorkspace({
            payload,
            ensureWorkspace: async (request) => (await ensureWorkspace(request)).workspace,
            serverId: selectedServerId,
            navigate: (targetServerId, workspaceId) => {
              if (!isStillOnCreateScreen()) {
                return;
              }
              outcome = "navigated";
              leaveFullscreen();
              navigateToWorkspace({ serverId: targetServerId, workspaceId });
            },
          });
          // Nothing navigated, so this screen may still be mounted under another route. Release
          // the pending lock it would otherwise keep forever.
          if (outcome === "background") {
            setPendingAction(null);
          }
          return;
        }

        setPendingAction("chat");
        const outcome = await runCreateChatAgent({
          payload,
          composerState,
          forkDraftSetup,
          ensureWorkspace,
          serverId: selectedServerId,
          clearDraft: chatDraft.clear,
          draftKey,
          draftId: creationIdentity.draftId,
          draftContextScopeKey,
          supportsForgeSearch,
          resolveClient: withConnectedClient,
          isStillOnCreateScreen,
          onAgentStarted: archiveForkSourceSwitch.onAgentStarted,
          labels: {
            composerStateRequired: t("newWorkspace.errors.composerStateRequired"),
            selectModel: t("newWorkspace.errors.selectModel"),
          },
        });
        if (outcome === "background") {
          setPendingAction(null);
          returnInputToDraft();
        }
      } catch (error) {
        const message = toErrorMessage(error);
        if (taken) giveBackTakenPrompt(taken);
        setPendingAction(null);
        setErrorMessage(message);
        if (!isStillOnCreateScreen()) {
          toast.error(message);
        }
      } finally {
        taken?.release();
      }
    },
    [
      archiveForkSourceSwitch.onAgentStarted,
      composerState,
      draftContextScopeKey,
      creationIdentity,
      chatDraft.clear,
      draftKey,
      giveBackTakenPrompt,
      returnInputToDraft,
      setTakenPrompt,
      ensureWorkspace,
      forkDraftSetup,
      isStillOnCreateScreen,
      launchTarget,
      leaveFullscreen,
      selectedServerId,
      supportsForgeSearch,
      t,
      toast,
      updateFormPreferences,
      withConnectedClient,
    ],
  );

  const handleSubmitTerminalLaunch = useCallback(async () => {
    try {
      setErrorMessage(null);
      await updateFormPreferences({ launchTarget });
      setPendingAction("terminal");
      let outcome: SubmitOutcome = "background";
      await runCreateTerminalWorkspace({
        cwd: workingDirectory ?? "",
        prompt: terminalPromptText,
        profile: selectedTerminalProfile,
        profileName: selectedTerminalProfile?.name,
        ensureWorkspace: async (request) => (await ensureWorkspace(request)).workspace,
        createTerminal: async (input) => {
          const connectedClient = withConnectedClient();
          const createdTerminal = await connectedClient.createTerminal(
            input.workspaceDirectory,
            input.name,
            undefined,
            {
              command: input.command,
              args: input.args,
              workspaceId: input.workspaceId,
              defaultColors: getActiveTerminalDefaultColors(),
            },
          );
          const terminal = createdTerminal.terminal;
          if (!terminal) {
            throw new Error(createdTerminal.error ?? t("newWorkspace.errors.createWorktreeFailed"));
          }
          queryClient.setQueryData<ListTerminalsPayload>(
            buildTerminalsQueryKey(selectedServerId, input.workspaceDirectory, input.workspaceId),
            (current) =>
              upsertCreatedTerminalPayload({
                current,
                terminal,
                workspaceDirectory: input.workspaceDirectory,
              }),
          );
          return { terminalId: terminal.id };
        },
        sendTerminalInput: (terminalId, data) => {
          withConnectedClient().sendTerminalInput(terminalId, { type: "input", data });
        },
        serverId: selectedServerId,
        // The terminal is spawned and fed its command before this runs, so skipping the
        // navigation costs nothing: it is standalone, and `reconcileTabs` auto-opens standalone
        // terminals when the workspace is next visited.
        navigate: (targetServerId, workspaceId, target) => {
          if (!isStillOnCreateScreen()) {
            return;
          }
          outcome = "navigated";
          leaveFullscreen();
          navigateToWorkspace({ serverId: targetServerId, workspaceId, target });
        },
      });
      if (outcome === "background") {
        setPendingAction(null);
      }
    } catch (error) {
      const message = toErrorMessage(error);
      setPendingAction(null);
      setErrorMessage(message);
      if (!isStillOnCreateScreen()) {
        toast.error(message);
      }
    }
  }, [
    ensureWorkspace,
    isStillOnCreateScreen,
    launchTarget,
    queryClient,
    selectedServerId,
    selectedTerminalProfile,
    t,
    terminalPromptText,
    toast,
    leaveFullscreen,
    updateFormPreferences,
    withConnectedClient,
    workingDirectory,
  ]);

  const handleStartAnother = useStartAnother({
    onStartAnother,
    detachedRef,
    pendingAction,
    creationDraftId: creationIdentity.draftId,
    draftKey,
    clearDraft: chatDraft.clear,
    draftContextScopeKey,
    leaveFullscreen,
    selectedServerId,
    selectedSourceDirectory,
    selectedProject,
  });

  const agentControlsWithDisabled = useMemo(
    () =>
      composerState
        ? {
            ...composerState.agentControls,
            disabled: isPending,
          }
        : undefined,
    [composerState, isPending],
  );

  // The prompt is where the user types; when a field's picker closes, focus returns there rather
  // than to whatever had focus when the picker opened. A terminal profile that takes no prompt
  // shows a read-only command preview, so its pickers keep returning focus to their field.
  const composerFocusRef = useRef<{ focus: () => void } | null>(null);
  const handleComposerFocusInput = useCallback((focus: () => void) => {
    composerFocusRef.current = { focus };
  }, []);

  const formStack = useNewWorkspaceForm({
    isCompact,
    isPending,
    restoreFocusRef: terminalTakesPrompt ? composerFocusRef : undefined,
    pluginItems: (
      <PluginNewWorkspaceItems serverId={selectedServerId} screen={pluginScreen} setup={setup} />
    ),
    project: {
      anchorRef: projectPickerAnchorRef,
      open: openProjectPicker,
      openState: projectPickerOpen,
      onOpenChange: handleProjectPickerOpenChange,
      options: projectPickerOptions,
      projectByOptionId,
      iconDataByProjectViewKey: projectIconDataByProjectViewKey,
      selectedProject,
      selectedOptionId: selectedProjectOptionId,
      triggerLabel: projectTriggerLabel,
      selectedServerId,
      supportsWorkspaceMultiplicity,
      onSelect: handleSelectProjectOption,
      onAddProject: handleAddProject,
    },
    host: {
      anchorRef: hostPickerAnchorRef,
      open: openHostPicker,
      openState: hostPickerOpen,
      onOpenChange: handleHostPickerOpenChange,
      allHosts,
      selectedServerId,
      onSelect: handleSelectWorkspaceHost,
      onAddHost: handleAddHost,
    },
    isolation: {
      anchorRef: isolationPickerAnchorRef,
      open: openIsolationPicker,
      openState: isolationPickerOpen,
      onOpenChange: handleIsolationPickerOpenChange,
      choice,
      canCreateWorktree,
      onSelect: setIsolation,
      existingWorktrees,
      existingWorktreePath,
      onChooseExistingWorktree: setup.chooseExistingWorktree,
    },
    base: {
      anchorRef: pickerAnchorRef,
      open: openPicker,
      openState: pickerOpen,
      onOpenChange: handlePickerOpenChange,
      selectedSourceDirectory,
      selectedItem,
      triggerLabel,
      options,
      itemById,
      selectedOptionId,
      onSelect: handleSelectOption,
      setSearchQuery: setPickerSearchQuery,
      isBranchesLoading,
      isBranchesFetching,
      isPrsFetching,
      showRefPicker,
      worktrees: projectWorktrees,
      actionFor: refActionFor,
      onActionChange: setup.chooseRefAction,
      canChooseAction: supportsRefActions,
      changeRequestContext,
    },
    launch: {
      serverId: selectedServerId,
      target: launchTarget,
      onChange: setManualLaunchTarget,
      profiles: terminalProfiles,
      disabled: isPending,
    },
  });

  const chatComposerState = chatDraft.composerState;
  // A card picks its project and the setup its last agent ran with, which the card shows.
  const handleSelectRecentProject = useCallback(
    (recent: RecentProjectChoice) => {
      handleSelectProjectOption(recent.optionId);
      const agentSetup = recent.agentSetup;
      if (agentSetup) {
        chatComposerState?.applyAgentSetup({
          provider: agentSetup.provider,
          modelId: agentSetup.modelId,
          modeId: agentSetup.modeId,
          thinkingOptionId: agentSetup.thinkingOptionId,
          options: agentSetup.featureValues,
          systemPrompt: "",
        });
      }
    },
    [chatComposerState, handleSelectProjectOption],
  );
  const recentProjects = useMemo(
    () => (
      <RecentProjectCards
        layout={isCompact ? "scroll" : "grid"}
        serverId={selectedServerId}
        choices={recentProjectChoices}
        iconDataByProjectViewKey={projectIconDataByProjectViewKey}
        selectedOptionId={selectedProjectOptionId}
        disabled={isPending}
        onSelect={handleSelectRecentProject}
        style={isCompact ? styles.compactRecentProjects : styles.wideRecentProjects}
      />
    ),
    [
      handleSelectRecentProject,
      isCompact,
      isPending,
      projectIconDataByProjectViewKey,
      recentProjectChoices,
      selectedProjectOptionId,
      selectedServerId,
    ],
  );
  const pinnedProjects = useMemo(
    () => (
      <RecentProjectCards
        kind="pinned"
        layout={isCompact ? "scroll" : "grid"}
        serverId={selectedServerId}
        choices={pinnedProjectChoices}
        iconDataByProjectViewKey={projectIconDataByProjectViewKey}
        selectedOptionId={selectedProjectOptionId}
        disabled={isPending}
        onSelect={handleSelectRecentProject}
        style={isCompact ? styles.compactRecentProjects : styles.widePinnedProjects}
      />
    ),
    [
      handleSelectRecentProject,
      isCompact,
      isPending,
      pinnedProjectChoices,
      projectIconDataByProjectViewKey,
      selectedProjectOptionId,
      selectedServerId,
    ],
  );

  const importSession = useImportSession({ serverId: selectedServerId, newWorkspace: true });

  const isComposerFullscreen = composerEditing.isFullscreen(isTerminalLaunch);
  const composer = isTerminalLaunch ? (
    <Composer
      key="terminal"
      inputMode="terminal"
      editingSession={composerEditing.terminal}
      readOnly={!terminalTakesPrompt}
      placeholder={terminalPlaceholder}
      submitLabel={terminalSubmitLabel}
      agentId={draftKey}
      serverId={selectedServerId}
      isPaneFocused={isScreenFocused}
      onSubmitMessage={handleSubmitTerminalLaunch}
      allowEmptySubmit={true}
      submitButtonAccessibilityLabel={t("newWorkspace.launch.submit")}
      submitButtonTestID="new-workspace-launch-submit"
      isSubmitLoading={isPending}
      submitBehavior="preserve-and-lock"
      blurOnSubmit={true}
      textSource={terminalTextSource}
      onChangeText={setTerminalPromptText}
      restoreFailedSend={noopRestoreFailedSend}
      textReplacement={terminalTextReplacement}
      attachments={NO_TERMINAL_ATTACHMENTS}
      onChangeAttachments={noopChangeAttachments}
      cwd={workingDirectory ?? ""}
      getDraftRevision={getTerminalDraftRevision}
      clearDraft={noopClearDraft}
      autoFocus={terminalTakesPrompt}
      autoFocusKey={launchFocusKey}
      onFocusInput={handleComposerFocusInput}
      error={errorMessage}
    />
  ) : (
    <Composer
      key="chat"
      editingSession={composerEditing.chat}
      agentId={draftKey}
      serverId={selectedServerId}
      isPaneFocused={isScreenFocused}
      onSubmitMessage={handleSubmitNewWorkspace}
      allowEmptySubmit={true}
      submitButtonAccessibilityLabel={t("newWorkspace.create")}
      submitButtonTestID="workspace-create-submit"
      submitIcon="return"
      isSubmitLoading={isPending}
      waitForForgeAutoAttachOnSubmit
      submitBehavior="preserve-and-lock"
      blurOnSubmit={true}
      textSource={composerInput.textSource}
      onChangeText={chatDraft.editText}
      restoreFailedSend={chatDraft.restoreFailedSend}
      textReplacement={chatDraft.textReplacement}
      attachments={composerInput.attachments}
      attachmentScopeKeys={visibleDraftContextScopeKeys}
      onChangeAttachments={chatDraft.setAttachments}
      onForgeChangeRequestDetected={handleForgeChangeRequestDetected}
      onForgeChangeRequestAutoAttach={handleForgeChangeRequestAutoAttach}
      cwd={workingDirectory ?? ""}
      getDraftRevision={chatDraft.getRevision}
      clearDraft={handleClearDraft}
      autoFocus
      autoFocusKey={launchFocusKey}
      onFocusInput={handleComposerFocusInput}
      commandDraft={composerState?.commandDraft}
      agentControls={agentControlsWithDisabled}
      error={errorMessage}
    />
  );
  return (
    <FileDropZone style={styles.container}>
      <NewWorkspaceLayout
        isCompact={isCompact}
        fullscreen={isComposerFullscreen}
        title={t("newWorkspace.title")}
        recentProjects={recentProjects}
        pinnedProjects={pinnedProjects}
        formStack={formStack}
        onImportSession={importSession.open}
      >
        {composer}
        <ArchiveForkSourceSwitch
          compact={isCompact}
          value={archiveForkSourceSwitch.value}
          onValueChange={archiveForkSourceSwitch.onValueChange}
          disabled={isPending}
        />
        <StartAnotherButton compact={isCompact} onPress={handleStartAnother} />
      </NewWorkspaceLayout>
      {importSession.sheet}
      <InitialBranchSheet request={emptyRepositoryRequest} />
    </FileDropZone>
  );
}

/**
 * Archive the original workspace, for a fork's draft: off until turned on for this draft. Once
 * the fork's agent starts, archives the workspace the chat was forked from.
 */
function useArchiveForkSourceSwitch(input: {
  draftId: string | undefined;
  forkDraftSetup: PendingWorkspaceDraftSetup | null | undefined;
  toast: ToastApi;
  /** A terminal launch starts no agent, so there is nothing to archive after. */
  isTerminalLaunch: boolean;
}) {
  const { draftId, toast } = input;
  const source = input.forkDraftSetup?.forkSource ?? null;
  const { t } = useTranslation();
  const [onForDraftId, setOnForDraftId] = useState<string | null>(null);
  const value = source != null && draftId != null && onForDraftId === draftId;
  const onValueChange = useCallback(
    (next: boolean) => setOnForDraftId(next ? (draftId ?? null) : null),
    [draftId],
  );
  const onAgentStarted = useCallback(
    (created: { serverId: string; workspaceId: string }) => {
      if (!value || !source) return;
      void archiveForkSource({
        source,
        created,
        toast,
        failureMessage: (reason) => t("newWorkspace.archiveForkSource.failed", { reason }),
        hostDisconnectedMessage: t("sidebar.workspace.toasts.hostDisconnected"),
      });
    },
    [source, t, toast, value],
  );
  return {
    value,
    onValueChange: source && draftId && !input.isTerminalLaunch ? onValueChange : null,
    onAgentStarted: value ? onAgentStarted : undefined,
  };
}

/**
 * The prompt a running creation took from the draft. The locked composer shows it while the draft
 * is empty, and the input goes back to the draft once the creation lets go of it.
 */
function useTakenPrompt(chatDraft: AgentInputDraft, switchToOwnDraft: (draftId: string) => void) {
  const [takenPrompt, setTakenPrompt] = useState<TakenWorkspacePrompt | null>(null);
  const { replaceText, textSource, attachments } = chatDraft;
  // The input keeps showing what it last displayed until told otherwise.
  const returnInputToDraft = useCallback(() => {
    setTakenPrompt(null);
    replaceText(textSource.getSnapshot());
  }, [replaceText, textSource]);
  // Another screen typed a newer prompt into the shared draft: this screen keeps the failed one, on
  // a draft of its own, editable. Switching draft keys shows that draft's text in the input.
  const giveBackTakenPrompt = useCallback(
    (taken: TakenWorkspacePrompt) => {
      const ownDraftId = taken.giveBack();
      if (ownDraftId == null) {
        returnInputToDraft();
        return;
      }
      setTakenPrompt(null);
      switchToOwnDraft(ownDraftId);
    },
    [returnInputToDraft, switchToOwnDraft],
  );
  const composerInput = useMemo(
    (): { textSource: ComposerTextSource; attachments: UserComposerAttachment[] } =>
      takenPrompt
        ? {
            textSource: { getSnapshot: () => takenPrompt.text, subscribe: () => () => {} },
            attachments: takenPrompt.attachments,
          }
        : { textSource, attachments },
    [attachments, takenPrompt, textSource],
  );
  return { setTakenPrompt, returnInputToDraft, giveBackTakenPrompt, composerInput };
}

/**
 * The setup model, built with what the screen has this render so a plugin item's mount effect can
 * already run commands, and kept current on every commit.
 */
function usePluginSetup(input: {
  serverId: string;
  project: Parameters<typeof getHostProjectId>[0] | null;
  worktrees: SetupInputs["worktrees"];
  supportsMultiplicity: boolean;
  pendingAction: Parameters<typeof isNewWorkspacePending>[0]["pendingAction"];
  isDraftHandoffActive: boolean;
  updatePreferences: ReturnType<typeof useFormPreferences>["updatePreferences"];
  setAttachments: ReturnType<typeof useAgentInputDraft>["setAttachments"];
}) {
  const {
    serverId,
    project,
    worktrees,
    supportsMultiplicity,
    pendingAction,
    isDraftHandoffActive,
    updatePreferences,
    setAttachments,
  } = input;
  const worktreeSupport = project
    ? getWorktreeSupportForHostProject({ project, serverId })
    : "unsupported";
  const canCreateWorktree = supportsMultiplicity && worktreeSupport !== "unsupported";
  const locked = isNewWorkspacePending({ pendingAction, isDraftHandoffActive });
  const supportsMetadata = useHostFeature(serverId, "entityMetadata");
  const projectId = project ? getHostProjectId(project, serverId) : null;
  const projectName = project?.projectName ?? null;
  const pluginProject = useMemo(
    () => (projectId && projectName ? { id: projectId, name: projectName } : null),
    [projectId, projectName],
  );
  const supportsRefActions = useHostFeature(serverId, "worktreeRefActions");
  const inputs: SetupInputs = {
    serverId,
    locked,
    project: pluginProject,
    canCreateWorktree,
    supportsMetadata,
    supportsRefActions,
    worktrees,
  };
  // Both are stable for the life of the screen: preferences write through the query client, and
  // the draft is keyed per mount. A command and a pick run the same effects.
  const [setup] = useState(() =>
    createNewWorkspaceSetup(inputs, {
      persistIsolation: (isolation) => void updatePreferences({ isolation }),
      syncBaseAttachment: (item) =>
        setAttachments((attachments) => syncPickerPrAttachment({ attachments, item })),
    }),
  );
  useLayoutEffect(() => setup.syncInputs(inputs));
  return { setup, pluginProject, canCreateWorktree, isPending: locked };
}

/**
 * "Start another" while a creation is in flight: detach it so it finishes in the background
 * without navigating, drop the draft's setup and context the creation already carries, and remount
 * a fresh form. Null while idle.
 */
function useStartAnother(input: {
  onStartAnother: NewWorkspaceScreenProps["onStartAnother"];
  detachedRef: { current: boolean };
  pendingAction: "chat" | "empty" | "terminal" | null;
  creationDraftId: string;
  draftKey: string;
  clearDraft: (lifecycle: "sent" | "abandoned") => void;
  draftContextScopeKey: string;
  leaveFullscreen: () => void;
  selectedServerId: string;
  selectedSourceDirectory: string | null;
  selectedProject: HostProjectListItem | null;
}): (() => void) | null {
  const {
    onStartAnother,
    detachedRef,
    pendingAction,
    creationDraftId,
    draftKey,
    clearDraft,
    draftContextScopeKey,
    leaveFullscreen,
    selectedServerId,
    selectedSourceDirectory,
    selectedProject,
  } = input;
  const handle = useCallback(() => {
    if (!onStartAnother) return;
    detachedRef.current = true;
    if (pendingAction === "chat") {
      captureWorkspaceDraftCleanup({
        draftId: creationDraftId,
        draftKey,
        clearDraft,
        draftContextScopeKey,
      })();
    }
    leaveFullscreen();
    onStartAnother({
      serverId: selectedServerId,
      sourceDirectory: selectedSourceDirectory ?? undefined,
      projectId: selectedProject
        ? (getHostProjectId(selectedProject, selectedServerId) ?? undefined)
        : undefined,
    });
  }, [
    clearDraft,
    creationDraftId,
    detachedRef,
    draftContextScopeKey,
    draftKey,
    leaveFullscreen,
    onStartAnother,
    pendingAction,
    selectedProject,
    selectedServerId,
    selectedSourceDirectory,
  ]);
  return pendingAction && onStartAnother ? handle : null;
}

/** Terminal and chat launches edit in separate sessions; the screen follows the mounted one. */
function useNewWorkspaceComposerEditing() {
  const terminal = useComposerEditingSession("terminal");
  const chat = useComposerEditingSession("chat");
  const isTerminalFullscreen = useComposerFullscreen(terminal);
  const isChatFullscreen = useComposerFullscreen(chat);
  // The sessions outlive the screen (its draft keeps them), so a launch that leaves
  // the screen also leaves fullscreen; the next draft starts inline.
  const leaveFullscreen = useCallback(() => {
    terminal.setFullscreen(false);
    chat.setFullscreen(false);
  }, [chat, terminal]);
  return {
    terminal,
    chat,
    leaveFullscreen,
    isFullscreen: (isTerminalLaunch: boolean) =>
      isTerminalLaunch ? isTerminalFullscreen : isChatFullscreen,
  };
}

function NewWorkspaceLayout({
  isCompact,
  fullscreen,
  title,
  recentProjects,
  pinnedProjects,
  formStack,
  onImportSession,
  children,
}: {
  isCompact: boolean;
  /** The composer covers the screen; the header leaves and the dock fills the content. */
  fullscreen: boolean;
  title: string;
  /** Recent project cards: under the composer when wide, above the fields when compact. */
  recentProjects: ReactNode;
  /** Pinned project cards: at the top, above the title when wide and the recent row when compact. */
  pinnedProjects: ReactNode;
  formStack: ReactNode;
  onImportSession: () => void;
  children: ReactNode;
}) {
  // In the header on compact layouts, under the composer otherwise.
  const importSessionButton = <ImportSessionButton compact={isCompact} onPress={onImportSession} />;
  // Compact has no title: the fields name themselves. The free space above pushes them down onto
  // the composer, where the thumb is.
  const setupFields = isCompact ? (
    <>
      <View style={styles.compactSetupSpace} pointerEvents="none" />
      {pinnedProjects}
      {recentProjects}
      {formStack}
    </>
  ) : (
    <>
      {fullscreen ? null : pinnedProjects}
      <View style={styles.composerTitleContainer} pointerEvents="none">
        <Text style={styles.composerTitle}>{title}</Text>
      </View>
      {formStack}
    </>
  );
  return (
    <>
      {fullscreen ? null : (
        <MenuHeader
          borderless
          testID="new-workspace-header"
          rightContent={isCompact ? importSessionButton : undefined}
        />
      )}
      <View style={styles.content}>
        <TitlebarDragRegion />
        <ComposerDock centered={!isCompact} fullscreen={fullscreen}>
          {setupFields}
          <>
            {children}
            {isCompact || fullscreen ? null : importSessionButton}
            {isCompact || fullscreen ? null : recentProjects}
          </>
        </ComposerDock>
      </View>
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface0,
    userSelect: "none",
  },
  content: {
    position: "relative",
    flex: 1,
  },
  compactSetupSpace: {
    flex: 1,
  },
  composerTitleContainer: {
    marginBottom: theme.spacing[8],
    paddingLeft: theme.spacing[6],
    paddingRight: theme.spacing[4],
  },
  // On the composer's inset, like the Import session pill above it.
  wideRecentProjects: {
    marginTop: theme.spacing[8],
    paddingHorizontal: theme.spacing[4],
  },
  // Above the title, on the same inset as the recent cards under the composer.
  widePinnedProjects: {
    marginBottom: theme.spacing[8],
    paddingHorizontal: theme.spacing[4],
  },
  // On the compact fields' inset; the cards' row bleeds back out to the screen edges.
  compactRecentProjects: {
    marginBottom: theme.spacing[4],
    paddingHorizontal: theme.spacing[4],
  },
  composerTitle: {
    fontSize: theme.fontSize["2xl"],
    fontWeight: theme.fontWeight.normal,
    color: theme.colors.foreground,
  },
}));

/**
 * The ref picker's branch, change-request, and forge-wording queries. Default branch suggestions
 * and forge wording warm while the picker trigger is visible so the first open paints settled;
 * change-request search stays gated on opening the picker.
 */
function useRefPickerQueries(input: {
  client: ReturnType<typeof useHostRuntimeClient>;
  clientReady: boolean;
  serverId: string;
  sourceDirectory: string | null;
  pickerOpen: boolean;
  showRefPicker: boolean;
  isScreenFocused: boolean;
  debouncedSearchQuery: string;
  supportsForgeSearch: boolean;
  selectedItem: PickerItem | null;
  withConnectedClient: () => DaemonClient;
}) {
  const {
    client,
    clientReady,
    serverId,
    sourceDirectory,
    pickerOpen,
    showRefPicker,
    isScreenFocused,
    debouncedSearchQuery,
    supportsForgeSearch,
    selectedItem,
    withConnectedClient,
  } = input;
  const hasDirectory = sourceDirectory !== null;
  const pickerQueryEnabled = pickerOpen && clientReady && hasDirectory;
  const warmEnabled = showRefPicker && isScreenFocused && clientReady && hasDirectory;
  const branchSuggestionsEnabled =
    (pickerOpen || (warmEnabled && debouncedSearchQuery === "")) && clientReady && hasDirectory;

  const branchSuggestionsQuery = useQuery({
    queryKey: ["branch-suggestions", serverId, sourceDirectory, debouncedSearchQuery],
    queryFn: async () => {
      if (!sourceDirectory) {
        throw new Error("Choose a project");
      }
      const connectedClient = withConnectedClient();
      return connectedClient.getBranchSuggestions({
        cwd: sourceDirectory,
        query: debouncedSearchQuery || undefined,
        limit: 20,
      });
    },
    // Keep the previous result while typing a search query in the same project so rows do not
    // blank out mid-search, without carrying branches across project or host switches.
    placeholderData: (previousData, previousQuery) => {
      const prevKey = previousQuery?.queryKey;
      if (Array.isArray(prevKey) && prevKey[1] === serverId && prevKey[2] === sourceDirectory) {
        return previousData;
      }
      return undefined;
    },
    enabled: branchSuggestionsEnabled,
    staleTime: 15_000,
  });

  const changeRequestContext = useChangeRequestContext({
    serverId,
    cwd: sourceDirectory,
    pickerOpen: pickerQueryEnabled || warmEnabled,
    selectedItem,
  });

  const githubPrSearchQuery = useForgeSearchQuery({
    client,
    serverId,
    cwd: sourceDirectory ?? "",
    query: debouncedSearchQuery,
    kinds: ["change_request"],
    supportsForgeSearch,
    enabled: pickerQueryEnabled,
  });

  const branchDetails = useMemo(
    () => normalizeBranchDetails(branchSuggestionsQuery.data),
    [branchSuggestionsQuery.data],
  );
  const forgeSearchAuthenticated =
    !githubPrSearchQuery.data || githubPrSearchQuery.data.authState === "authenticated";
  const prItems: ForgeSearchItem[] = useMemo(() => {
    if (!forgeSearchAuthenticated) return [];
    return githubPrSearchQuery.data?.items ?? [];
  }, [forgeSearchAuthenticated, githubPrSearchQuery.data?.items]);

  return {
    branchDetails,
    prItems,
    changeRequestContext,
    isBranchesLoading:
      branchSuggestionsQuery.data === undefined && branchSuggestionsQuery.isFetching,
    isBranchesFetching: branchSuggestionsQuery.isFetching,
    isPrsFetching: githubPrSearchQuery.isFetching,
  };
}

/**
 * The project's forge names its change requests: pull requests, or merge requests on GitLab.
 * The forge is looked up while the ref picker is shown or a change request is chosen.
 */
function useChangeRequestContext(input: {
  serverId: string;
  cwd: string | null;
  pickerOpen: boolean;
  selectedItem: PickerItem | null;
}): "mr" | undefined {
  const { forge } = useCheckoutPrStatusQuery({
    serverId: input.serverId,
    cwd: input.cwd ?? "",
    enabled: input.pickerOpen || input.selectedItem?.kind === "github-pr",
  });
  return getForgePresentation(forge).changeRequestContext;
}
