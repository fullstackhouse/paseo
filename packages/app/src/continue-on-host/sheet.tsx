import equal from "fast-deep-equal";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Folder } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { useStoreWithEqualityFn } from "zustand/traditional";
import type { AgentProvider } from "@getpaseo/protocol/agent-types";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { CombinedModelSelector } from "@/components/combined-model-selector";
import { HostStatusDotSlot } from "@/components/hosts/host-picker";
import { useProviderIcon } from "@/components/provider-icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ComboboxItem } from "@/components/ui/combobox";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  SelectField,
  SelectFieldTrigger,
  type SelectFieldDisplay,
  type SelectFieldOption,
  type SelectFieldRenderOptionInput,
} from "@/components/ui/select-field";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { buildSelectableProviderSelectorProviders } from "@/provider-selection/provider-selection";
import {
  getHostRuntimeStore,
  useHostRuntimeConnectionStatuses,
  useHosts,
} from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { normalizeAgentSnapshot } from "@/utils/agent-snapshots";
import { runAfterNextRouteChange } from "@/navigation/workspace-route-navigation";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { useToast } from "@/contexts/toast-context";
import type { ToastApi } from "@/components/toast-host";
import { toErrorMessage } from "@/utils/error-messages";
import { applyLegacyDaemonWorkspaceOwnership } from "@/workspace/legacy-daemon-workspaces";
import { archiveWorkspaceRecord } from "@/workspace/use-workspace-archive";
import { archiveMovedSource } from "./archive-source";
import {
  CONTEXT_CHAR_LIMIT,
  openContinueForm,
  type ContinueFormModel,
  type ContinueFormState,
  type ContinueHost,
  type ContinueHostInput,
  type ContinueProject,
  type ContinueProjectsLoad,
  type ContinueSource,
  type ContinueWhere,
} from "./form-model";
import { readHistoryImages } from "./history-images";
import { buildContinueWorkspaceOptions, runContinueStart } from "./start";
import { useContinueOnHostStore } from "./store";

const KEY_CONFLICT_ERROR = /_request_key_conflict$/;
const LOADING_PROJECTS: ContinueProjectsLoad = { status: "loading" };

/** Mounted once at the app root; opens when Fork or Move to another host… fills the store. */
export function ContinueOnHostSheet(): ReactElement | null {
  const sheet = useContinueOnHostStore((state) => state.sheet);
  const close = useContinueOnHostStore((state) => state.close);
  const dismiss = useContinueOnHostStore((state) => state.dismiss);
  if (!sheet) return null;
  return (
    <OpenContinueSheet
      key={sheet.openId}
      source={sheet.source}
      visible={sheet.visible}
      onClose={close}
      onDismiss={dismiss}
    />
  );
}

function useHostInputs(): ContinueHostInput[] {
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  const statuses = useHostRuntimeConnectionStatuses(serverIds);
  const keyedCreate = useStoreWithEqualityFn(
    useSessionStore,
    (state) =>
      serverIds.map(
        (serverId) =>
          state.sessions[serverId]?.serverInfo?.features?.workspaceRequestReceipts === true,
      ),
    equal,
  );
  return useMemo(
    () =>
      hosts.map((host, index) => ({
        serverId: host.serverId,
        label: host.label,
        isOnline: statuses.get(host.serverId) === "online",
        supportsKeyedCreate: keyedCreate[index] === true,
      })),
    [hosts, keyedCreate, statuses],
  );
}

function selectProjectsLoad(
  serverId: string | null,
): (state: ReturnType<typeof useSessionStore.getState>) => ContinueProjectsLoad {
  return (state) => {
    const session = serverId ? state.sessions[serverId] : undefined;
    if (!session?.hasHydratedWorkspaces) return LOADING_PROJECTS;
    const projects: ContinueProject[] = Array.from(session.projects.values(), (project) => ({
      projectId: project.projectId,
      projectKey: project.projectKey ?? null,
      label: project.projectDisplayName,
      rootPath: project.projectRootPath,
      isGit: project.projectKind === "git",
    }));
    projects.sort((left, right) => left.label.localeCompare(right.label));
    return { status: "loaded", projects };
  };
}

function useContinueFormModel(input: {
  source: ContinueSource;
  hosts: ContinueHostInput[];
}): ContinueFormModel {
  const [model] = useState(() =>
    openContinueForm({
      source: input.source,
      hosts: input.hosts,
      rememberedServerId:
        useContinueOnHostStore.getState().lastHostBySource[input.source.serverId] ?? null,
    }),
  );
  useEffect(() => {
    model.applyHosts(input.hosts);
  }, [model, input.hosts]);
  return model;
}

function useDestinationInputs(model: ContinueFormModel, state: ContinueFormState) {
  const serverId = state.selectedServerId;
  const projects = useStoreWithEqualityFn(
    useSessionStore,
    useMemo(() => selectProjectsLoad(serverId), [serverId]),
    equal,
  );
  useEffect(() => {
    if (serverId) model.applyProjects(serverId, projects);
  }, [model, projects, serverId]);

  const snapshot = useProvidersSnapshot(serverId, {
    cwd: state.project?.rootPath ?? null,
    enabled: Boolean(serverId),
  });
  useEffect(() => {
    if (serverId && snapshot.entries) model.applyProviderSnapshot(serverId, snapshot.entries);
  }, [model, serverId, snapshot.entries]);
  return snapshot;
}

function describeFailure(input: {
  reason: string;
  host: string;
  t: ReturnType<typeof useTranslation>["t"];
}): string {
  const reason = KEY_CONFLICT_ERROR.test(input.reason)
    ? input.t("continueOnHost.reasonAlreadyStarted")
    : input.reason;
  return input.t("continueOnHost.failed", { host: input.host, reason });
}

/** Runs after the sheet closes, so failures surface as a toast on the new agent. */
function archiveSourceAfterMove(input: {
  source: ContinueSource;
  destinationLabel: string;
  toast: ToastApi;
  t: ReturnType<typeof useTranslation>["t"];
}): void {
  const { source, toast, t } = input;
  if (source.intent !== "move") return;
  const reportFailure = (reason: string) =>
    toast.error(
      t("continueOnHost.archiveFailed", {
        host: input.destinationLabel,
        source: source.hostLabel,
        reason,
      }),
    );
  const client = getHostRuntimeStore().getClient(source.serverId);
  if (!client) {
    reportFailure(t("sidebar.workspace.toasts.hostDisconnected"));
    return;
  }
  void archiveMovedSource(source, {
    archiveWorkspace: (workspace) => archiveWorkspaceRecord({ client, workspace, toast }),
    archiveAgent: async (agentId) => {
      await client.archiveAgent(agentId);
    },
  }).catch((error: unknown) => reportFailure(toErrorMessage(error)));
}

function OpenContinueSheet({
  source,
  visible,
  onClose,
  onDismiss,
}: {
  source: ContinueSource;
  visible: boolean;
  onClose: () => void;
  onDismiss: () => void;
}): ReactElement {
  const { t } = useTranslation();
  const toast = useToast();
  const isMove = source.intent === "move";
  const hostInputs = useHostInputs();
  const model = useContinueFormModel({ source, hosts: hostInputs });
  const state = useSyncExternalStore(model.subscribe, model.getState, model.getState);
  const providerSnapshot = useDestinationInputs(model, state);
  const destination = state.hosts.find((host) => host.serverId === state.selectedServerId) ?? null;
  const destinationLabel = destination?.label ?? "";
  const isStarting = state.start.kind === "starting";

  const start = useCallback(async () => {
    const current = model.getState();
    const destinationServerId = current.selectedServerId;
    const { project, agent } = current;
    if (!destinationServerId || !project || !agent) return;
    const runtime = getHostRuntimeStore();
    const client = runtime.getSnapshot(destinationServerId)?.client;
    if (!client) return;
    const retry = current.start.kind === "unknown" ? current.pendingRequest : null;
    model.beginStart();
    let request = retry;
    if (!request) {
      const sourceClient = runtime.getSnapshot(source.serverId)?.client;
      const images = sourceClient
        ? await readHistoryImages({
            text: current.context,
            sourceCwd: source.cwd,
            readFile: (cwd, path, maxBytes) =>
              sourceClient.readFile(cwd, path, undefined, maxBytes),
          })
        : [];
      request = {
        destinationServerId,
        options: buildContinueWorkspaceOptions({
          target: {
            source,
            attempt: current.attempt,
            project,
            where: current.where,
            agent,
            context: current.context,
          },
          images,
        }),
      };
    }
    model.holdRequest(request);
    const outcome = await runContinueStart({ client, request });
    if (outcome.kind === "unknown") {
      model.markOutcomeUnknown();
      return;
    }
    if (outcome.kind === "failed") {
      model.failStart(outcome.reason);
      return;
    }
    runtime.acceptWorkspaceSnapshots(destinationServerId, [outcome.workspace]);
    runtime.acceptAgentSnapshot(
      destinationServerId,
      applyLegacyDaemonWorkspaceOwnership({
        serverId: destinationServerId,
        agent: normalizeAgentSnapshot(outcome.agent, destinationServerId),
      }),
    );
    useContinueOnHostStore
      .getState()
      .rememberHost({ sourceServerId: source.serverId, destinationServerId });
    onClose();
    navigateToAgent({ serverId: destinationServerId, agentId: outcome.agent.id });
    // The source workspace screen is still focused; archiving it now would send the app to New
    // workspace instead of the new agent.
    runAfterNextRouteChange(() =>
      archiveSourceAfterMove({
        source,
        destinationLabel:
          current.hosts.find((host) => host.serverId === destinationServerId)?.label ?? "",
        toast,
        t,
      }),
    );
  }, [model, onClose, source, t, toast]);

  const handleStart = useCallback(() => {
    void start();
  }, [start]);

  const header = useMemo<SheetHeader>(
    () => ({ title: t(isMove ? "continueOnHost.moveTitle" : "continueOnHost.title") }),
    [isMove, t],
  );
  const footer = useMemo(
    () => (
      <View style={styles.footer}>
        <Button
          style={styles.footerButton}
          variant="secondary"
          onPress={onClose}
          disabled={isStarting}
          testID="continue-on-host-cancel"
        >
          {t("common.actions.cancel")}
        </Button>
        <Button
          style={styles.footerButton}
          variant="default"
          onPress={handleStart}
          disabled={!state.canStart}
          loading={isStarting}
          testID="continue-on-host-start"
        >
          {t(isMove ? "continueOnHost.move" : "continueOnHost.start")}
        </Button>
      </View>
    ),
    [handleStart, isMove, isStarting, onClose, state.canStart, t],
  );

  return (
    <AdaptiveModalSheet
      header={header}
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      footer={footer}
      testID="continue-on-host-sheet"
    >
      {isMove ? (
        <Alert
          variant="warning"
          description={t("continueOnHost.moveNotice", { host: source.hostLabel })}
          testID="continue-on-host-move-notice"
        />
      ) : null}
      <StartBanner state={state} destinationLabel={destinationLabel} onCheckAgain={handleStart} />
      <HostField model={model} state={state} destination={destination} />
      <ProjectField model={model} state={state} destinationLabel={destinationLabel} />
      {state.project === null || state.project.isGit ? (
        <WhereField model={model} state={state} />
      ) : null}
      <AgentField model={model} state={state} providerSnapshot={providerSnapshot} />
      <ContextField model={model} state={state} />
    </AdaptiveModalSheet>
  );
}

function StartBanner({
  state,
  destinationLabel,
  onCheckAgain,
}: {
  state: ContinueFormState;
  destinationLabel: string;
  onCheckAgain: () => void;
}): ReactElement | null {
  const { t } = useTranslation();
  if (state.start.kind === "failed") {
    return (
      <Alert
        variant="error"
        description={describeFailure({ reason: state.start.reason, host: destinationLabel, t })}
        testID="continue-on-host-failed"
      />
    );
  }
  if (state.start.kind === "unknown") {
    return (
      <Alert
        variant="warning"
        description={t("continueOnHost.unknown", { host: destinationLabel })}
        testID="continue-on-host-unknown"
      >
        <Button
          variant="outline"
          onPress={onCheckAgain}
          disabled={!state.canStart}
          testID="continue-on-host-check-again"
        >
          {t("continueOnHost.checkAgain")}
        </Button>
      </Alert>
    );
  }
  return null;
}

interface FieldProps {
  model: ContinueFormModel;
  state: ContinueFormState;
}

function hostOptionDescription(
  host: ContinueHost,
  t: ReturnType<typeof useTranslation>["t"],
): string | undefined {
  if (host.availability === "offline") return t("continueOnHost.offline");
  if (host.availability === "outdated") return t("continueOnHost.updateHost");
  return undefined;
}

function HostField({
  model,
  state,
  destination,
}: FieldProps & { destination: ContinueHost | null }): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const options = useMemo<SelectFieldOption<string>[]>(
    () =>
      state.hosts.map((host) => ({
        id: host.serverId,
        value: host.serverId,
        label: host.label,
        description: hostOptionDescription(host, t),
        testID: `continue-on-host-host-${host.serverId}`,
      })),
    [state.hosts, t],
  );
  const disabledIds = useMemo(
    () =>
      new Set(
        state.hosts.filter((host) => host.availability !== "online").map((host) => host.serverId),
      ),
    [state.hosts],
  );
  const renderOption = useCallback(
    (input: SelectFieldRenderOptionInput<string>) => (
      <HostOption {...input} disabled={disabledIds.has(input.option.value)} />
    ),
    [disabledIds],
  );
  const display = useMemo<SelectFieldDisplay | null>(
    () => (destination ? { label: destination.label } : null),
    [destination],
  );
  const triggerLeading = useMemo(
    () => (destination ? <HostStatusDotSlot serverId={destination.serverId} /> : null),
    [destination],
  );
  const error =
    destination && destination.availability !== "online"
      ? hostUnavailableMessage(destination, t)
      : null;
  return (
    <SelectField
      label={t("continueOnHost.host")}
      value={state.selectedServerId}
      selectedDisplay={display}
      options={options}
      onChange={model.setHost}
      placeholder={t("continueOnHost.chooseHost")}
      emptyText={t("continueOnHost.noHosts")}
      disabled={state.locked}
      error={error}
      searchable={false}
      title={t("continueOnHost.host")}
      size={isCompact ? "md" : "sm"}
      triggerLeading={triggerLeading}
      triggerTestID="continue-on-host-host-trigger"
      renderOption={renderOption}
    />
  );
}

function hostUnavailableMessage(
  host: ContinueHost,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  return host.availability === "offline"
    ? t("continueOnHost.hostOffline", { host: host.label })
    : t("continueOnHost.updateHost");
}

function HostOption({
  option,
  selected,
  active,
  onPress,
  disabled,
}: SelectFieldRenderOptionInput<string> & { disabled: boolean }): ReactElement {
  const leadingSlot = useMemo(() => <HostStatusDotSlot serverId={option.value} />, [option.value]);
  return (
    <ComboboxItem
      testID={option.testID}
      label={option.label}
      description={option.description}
      selected={selected}
      active={active}
      disabled={disabled}
      onPress={onPress}
      leadingSlot={leadingSlot}
    />
  );
}

function ProjectField({
  model,
  state,
  destinationLabel,
}: FieldProps & { destinationLabel: string }): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const isEmpty = state.projects.status === "loaded" && state.projects.projects.length === 0;
  const options = useMemo<SelectFieldOption<string>[]>(
    () =>
      state.projects.status === "loaded"
        ? state.projects.projects.map((project) => ({
            id: project.projectId,
            value: project.projectId,
            label: project.label,
            testID: `continue-on-host-project-${project.projectId}`,
          }))
        : [],
    [state.projects],
  );
  const display = useMemo<SelectFieldDisplay | null>(
    () => (state.project ? { label: state.project.label } : null),
    [state.project],
  );
  const triggerLeading = useMemo(() => <Folder size={16} color={styles.icon.color} />, []);
  return (
    <SelectField
      label={t("continueOnHost.project")}
      value={state.project?.projectId ?? null}
      selectedDisplay={display}
      options={options}
      onChange={model.setProject}
      placeholder={isEmpty ? t("continueOnHost.noProjects") : t("continueOnHost.chooseProject")}
      emptyText={t("continueOnHost.noProjects")}
      loading={state.selectedServerId !== null && state.projects.status === "loading"}
      disabled={state.locked || isEmpty || state.selectedServerId === null}
      hint={isEmpty ? t("continueOnHost.addProjectFirst", { host: destinationLabel }) : undefined}
      searchable={options.length > 6}
      searchPlaceholder={t("continueOnHost.searchProjects")}
      title={t("continueOnHost.project")}
      size={isCompact ? "md" : "sm"}
      triggerLeading={triggerLeading}
      triggerTestID="continue-on-host-project-trigger"
    />
  );
}

function WhereField({ model, state }: FieldProps): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const options = useMemo(
    () => [
      {
        value: "worktree" as const,
        label: t("continueOnHost.newWorktree"),
        disabled: state.locked,
        testID: "continue-on-host-where-worktree",
      },
      {
        value: "main" as const,
        label: t("continueOnHost.mainCheckout"),
        disabled: state.locked,
        testID: "continue-on-host-where-main",
      },
    ],
    [state.locked, t],
  );
  const handleChange = useCallback((value: ContinueWhere) => model.setWhere(value), [model]);
  return (
    <Field label={t("continueOnHost.where")}>
      <SegmentedControl
        options={options}
        value={state.where}
        onValueChange={handleChange}
        size={isCompact ? "md" : "sm"}
        testID="continue-on-host-where"
      />
    </Field>
  );
}

function AgentField({
  model,
  state,
  providerSnapshot,
}: FieldProps & { providerSnapshot: ReturnType<typeof useProvidersSnapshot> }): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const size = isCompact ? "md" : "sm";
  const selectedProvider = state.agent?.provider ?? null;
  const providers = useMemo(
    () => buildSelectableProviderSelectorProviders(providerSnapshot.entries, { selectedProvider }),
    [providerSnapshot.entries, selectedProvider],
  );
  const providerLabel = providers.find((provider) => provider.id === selectedProvider)?.label;
  const handleSelect = useCallback(
    (provider: AgentProvider, modelId: string) => model.setAgent({ provider, model: modelId }),
    [model],
  );
  const handleOpen = useCallback(() => {
    providerSnapshot.refetchIfStale(selectedProvider);
  }, [providerSnapshot, selectedProvider]);
  const handleRetry = useCallback(
    (provider: AgentProvider) => {
      void providerSnapshot.refresh([provider]);
    },
    [providerSnapshot],
  );
  const leading = useMemo(
    () => <ProviderGlyph provider={selectedProvider} serverId={state.selectedServerId} />,
    [selectedProvider, state.selectedServerId],
  );
  const renderTrigger = useCallback(
    (input: {
      selectedModelLabel: string;
      disabled: boolean;
      isOpen: boolean;
      hovered: boolean;
      pressed: boolean;
    }): ReactNode => {
      const label =
        state.agent && providerLabel
          ? `${providerLabel} · ${input.selectedModelLabel}`
          : input.selectedModelLabel;
      return (
        <SelectFieldTrigger
          label={label}
          isPlaceholder={!state.agent}
          placeholder={label}
          leading={leading}
          disabled={input.disabled}
          active={input.hovered || input.pressed || input.isOpen}
          size={size}
          testID="continue-on-host-agent-trigger"
        />
      );
    },
    [leading, providerLabel, size, state.agent],
  );
  return (
    <Field label={t("continueOnHost.agent")}>
      <CombinedModelSelector
        providers={providers}
        selectedProvider={selectedProvider ?? ""}
        selectedModel={state.agent?.model ?? ""}
        onSelect={handleSelect}
        isLoading={providerSnapshot.isLoading || providerSnapshot.isFetching}
        renderTrigger={renderTrigger}
        triggerFill
        serverId={state.selectedServerId}
        disabled={state.locked || state.selectedServerId === null}
        onOpen={handleOpen}
        onRetryProvider={handleRetry}
        isRetryingProvider={providerSnapshot.isRefreshing}
      />
    </Field>
  );
}

function ProviderGlyph({
  provider,
  serverId,
}: {
  provider: string | null;
  serverId: string | null;
}): ReactElement | null {
  const Icon = useProviderIcon(provider ?? "", serverId);
  if (!provider) return null;
  return <Icon size={16} color={styles.icon.color} />;
}

function ContextField({ model, state }: FieldProps): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const countStyle = useMemo(
    () => [
      styles.count,
      state.contextTone === "warn" ? styles.countWarn : null,
      state.contextTone === "over" ? styles.countOver : null,
    ],
    [state.contextTone],
  );
  const countLabel = t("continueOnHost.count", {
    count: state.context.length.toLocaleString(),
    limit: CONTEXT_CHAR_LIMIT.toLocaleString(),
  });
  const count = useMemo(
    () => (
      <Text style={countStyle} testID="continue-on-host-context-count">
        {countLabel}
      </Text>
    ),
    [countLabel, countStyle],
  );
  return (
    <Field label={t("continueOnHost.from", { host: state.source.hostLabel })} trailing={count}>
      <FormTextInput
        size={isCompact ? "md" : "sm"}
        testID="continue-on-host-context"
        accessibilityLabel={t("continueOnHost.contextLabel")}
        initialValue={state.context}
        onChangeText={model.setContext}
        editable={!state.locked}
        style={CONTEXT_INPUT_STYLE}
        multiline
        textAlignVertical="top"
      />
    </Field>
  );
}

// A plain object: FormTextInput flattens its style to split chrome from text, which a Unistyles
// style doesn't survive on web.
const CONTEXT_INPUT_STYLE = { minHeight: 160, maxHeight: 280 };

const styles = StyleSheet.create((theme) => ({
  footer: {
    flex: 1,
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  footerButton: {
    flex: 1,
  },
  icon: {
    color: theme.colors.foregroundMuted,
  },
  count: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  countWarn: {
    color: theme.colors.statusWarning,
  },
  countOver: {
    color: theme.colors.statusDanger,
  },
}));
