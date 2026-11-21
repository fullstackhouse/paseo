import { ComposerEditingScope } from "@/composer/editing-session";
import React, { useMemo, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import invariant from "tiny-invariant";
import { RenderErrorBoundary } from "@/components/render-error-boundary";
import { RenderErrorFallback } from "@/components/render-error-fallback";
import {
  useSwitchDestination,
  useSwitchDestinationReport,
  type FirstContent,
} from "@/mobile-panels/switch-cover";
import {
  createPaneFocusContextValue,
  PaneFocusProvider,
  PaneProvider,
  type PaneContextValue,
} from "@/panels/pane-context";
import { useStableEvent } from "@/hooks/use-stable-event";
import { getPanelRegistration } from "@/panels/panel-registry";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";
import { RenderProfile } from "@/utils/render-profiler";
import type { WorkspaceFileOpenRequest } from "@/workspace/file-open";
import type { OpenInSidePaneSource } from "@/workspace-tabs/open-beside";
import type { PaneHost } from "@/panels/panel-manifest";
import type { WorkspaceRef } from "@/workspace/ref";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";

export interface WorkspacePaneContentModel {
  key: string;
  Component: ComponentType;
  paneContextValue: PaneContextValue;
}

export interface BuildWorkspacePaneContentModelInput {
  tab: WorkspaceTabDescriptor;
  workspace: WorkspaceRef;
  host: PaneHost;
  readOnly?: boolean;
  onOpenTab: (target: WorkspaceTabDescriptor["target"]) => void;
  onOpenPreferredTarget: (
    target: WorkspaceTabDescriptor["target"],
    source: OpenInSidePaneSource,
  ) => void;
  onOpenTargetToSide?: (target: WorkspaceTabDescriptor["target"]) => void;
  onCloseCurrentTab: () => void;
  onRetargetCurrentTab: (target: WorkspaceTabDescriptor["target"]) => void;
  onSetCurrentTabState: (state: WorkspaceTabDescriptor["state"]) => void;
  onOpenWorkspaceFile: (request: WorkspaceFileOpenRequest) => void;
  onOpenImportSheet: () => void;
}

export function buildWorkspacePaneContentModel({
  tab,
  workspace,
  host,
  readOnly,
  onOpenTab,
  onOpenPreferredTarget,
  onOpenTargetToSide,
  onCloseCurrentTab,
  onRetargetCurrentTab,
  onSetCurrentTabState,
  onOpenWorkspaceFile,
  onOpenImportSheet,
}: BuildWorkspacePaneContentModelInput): WorkspacePaneContentModel {
  const registration = getPanelRegistration(tab.kind);
  invariant(registration, `No panel registration for kind: ${tab.kind}`);
  return {
    key: `${workspace.key}:${tab.tabId}`,
    Component: registration.component,
    paneContextValue: {
      workspace,
      host,
      ...(readOnly ? { readOnly } : {}),
      tabId: tab.tabId,
      target: tab.target,
      state: tab.state,
      openTab: onOpenTab,
      openPreferredTarget: onOpenPreferredTarget,
      openTargetToSide: onOpenTargetToSide,
      closeCurrentTab: onCloseCurrentTab,
      retargetCurrentTab: onRetargetCurrentTab,
      setCurrentTabState: onSetCurrentTabState,
      openFileInWorkspace: onOpenWorkspaceFile,
      openImportSheet: onOpenImportSheet,
    },
  };
}

function ignore() {}

/**
 * An archived workspace's agent, for reading under its recovery banner: the read-only sheet
 * host, and no callback that could open a tab or file in a workspace that isn't there.
 */
export function buildArchivedAgentPreviewContentModel(input: {
  serverId: string;
  workspaceId: string;
  agentId: string;
}): WorkspacePaneContentModel {
  const tabId = `archived-preview:${input.agentId}`;
  return buildWorkspacePaneContentModel({
    tab: { key: tabId, tabId, kind: "agent", target: { kind: "agent", agentId: input.agentId } },
    normalizedServerId: input.serverId,
    normalizedWorkspaceId: input.workspaceId,
    host: "sheet",
    readOnly: true,
    onOpenTab: ignore,
    onOpenPreferredTarget: ignore,
    onCloseCurrentTab: ignore,
    onRetargetCurrentTab: ignore,
    onSetCurrentTabState: ignore,
    onOpenWorkspaceFile: ignore,
    onOpenImportSheet: ignore,
  });
}

export interface WorkspacePaneContentProps {
  content: WorkspacePaneContentModel;
  isWorkspaceFocused: boolean;
  isPaneFocused: boolean;
  onFocusPane?: () => void;
}

function logPanelRenderError(error: unknown, componentStack: string | null | undefined): void {
  console.error("[WorkspacePanel] Render failed", error, componentStack);
}

function renderPanelError(error: string, retry: () => void) {
  return <PanelRenderError error={error} onRetry={retry} />;
}

const PANEL_ERROR_CONTENT: FirstContent = { kind: "usable", view: "error" };

function PanelRenderError({ error, onRetry }: { error: string; onRetry: () => void }) {
  const { t } = useTranslation();
  const switchDestination = useSwitchDestination();
  useSwitchDestinationReport(switchDestination, PANEL_ERROR_CONTENT);
  return (
    <RenderErrorFallback
      title={t("panels.renderError.title")}
      error={error}
      onRetry={onRetry}
      style={styles.renderError}
      testID="panel-render-error"
      retryTestID="panel-render-error-retry"
    />
  );
}

/**
 * Mounts one panel with its pane context. A render error stays inside the panel, so every host
 * (explorer, split pane, compact center, sheet) keeps the rest of the app alive.
 */
export function WorkspacePaneContent({
  content,
  isWorkspaceFocused,
  isPaneFocused,
  onFocusPane,
}: WorkspacePaneContentProps) {
  const { Component, key, paneContextValue } = content;
  // Each tab reads only its own revision, so opening one file doesn't re-render every tab.
  const panelRevision = useWorkspaceLayoutStore(
    (state) =>
      state.panelRevisionByWorkspace[paneContextValue.workspace.key]?.[paneContextValue.tabId] ?? 0,
  );
  const openTab = useStableEvent(paneContextValue.openTab);
  const openPreferredTarget = useStableEvent(paneContextValue.openPreferredTarget);
  const openTargetToSide = useStableEvent(paneContextValue.openTargetToSide ?? (() => undefined));
  const closeCurrentTab = useStableEvent(paneContextValue.closeCurrentTab);
  const retargetCurrentTab = useStableEvent(paneContextValue.retargetCurrentTab);
  const setCurrentTabState = useStableEvent(paneContextValue.setCurrentTabState);
  const openFileInWorkspace = useStableEvent(paneContextValue.openFileInWorkspace);
  const openImportSheet = useStableEvent(paneContextValue.openImportSheet);
  const stablePaneContextValue = useMemo(
    () => ({
      workspace: paneContextValue.workspace,
      host: paneContextValue.host,
      readOnly: paneContextValue.readOnly,
      tabId: paneContextValue.tabId,
      target: paneContextValue.target,
      state: paneContextValue.state,
      panelRevision,
      openTab,
      openPreferredTarget,
      openTargetToSide: paneContextValue.openTargetToSide ? openTargetToSide : undefined,
      closeCurrentTab,
      retargetCurrentTab,
      setCurrentTabState,
      openFileInWorkspace,
      openImportSheet,
    }),
    [
      closeCurrentTab,
      openFileInWorkspace,
      openImportSheet,
      openTab,
      openPreferredTarget,
      openTargetToSide,
      paneContextValue.readOnly,
      paneContextValue.workspace,
      panelRevision,
      paneContextValue.tabId,
      paneContextValue.target,
      paneContextValue.state,
      paneContextValue.host,
      paneContextValue.openTargetToSide,
      retargetCurrentTab,
      setCurrentTabState,
    ],
  );
  const paneFocusValue = useMemo(
    () =>
      createPaneFocusContextValue({
        isWorkspaceFocused,
        isPaneFocused,
        onFocusPane,
      }),
    [isPaneFocused, isWorkspaceFocused, onFocusPane],
  );

  return (
    <RenderProfile
      id={`WorkspacePaneContent:${paneContextValue.target.kind}:${paneContextValue.tabId}`}
    >
      <PaneProvider value={stablePaneContextValue}>
        <PaneFocusProvider value={paneFocusValue}>
          <ComposerEditingScope
            tabId={paneContextValue.tabId}
            targetKey={JSON.stringify(paneContextValue.target)}
          >
            <RenderErrorBoundary
              resetKeys={[key, paneContextValue.target, paneContextValue.state]}
              onError={logPanelRenderError}
              renderError={renderPanelError}
            >
              <Component key={key} />
            </RenderErrorBoundary>
          </ComposerEditingScope>
        </PaneFocusProvider>
      </PaneProvider>
    </RenderProfile>
  );
}

const styles = StyleSheet.create((theme) => ({
  renderError: {
    padding: theme.spacing[4],
  },
}));
