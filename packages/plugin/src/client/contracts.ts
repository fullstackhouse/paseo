import type { PluginActionContribution, PluginKeybindingContribution } from "./actions.js";
import type { WorkspaceRef, AgentRef, ProjectRef, TerminalRef } from "../refs.js";
import type { PluginText } from "../text.js";
import type { ComponentType, ReactNode } from "react";
import type { PluginPaseoApi } from "./reference-api.js";
import type { AgentTimelineItem, JsonValue } from "@getpaseo/protocol/agent-types";
import type { ZodType, input as ZodInput, output as ZodOutput } from "zod";
import type { PluginFile } from "./file.js";
import type { PluginPanelTargetParams, PluginWorkspaceLayout } from "./workspace-layout.js";
import type {
  PluginAttachmentActionContribution,
  PluginComposer,
  PluginComposerItemContribution,
  PluginComposerSelector,
} from "./composer.js";
import type { PluginNewWorkspaceItemContribution } from "./new-workspace.js";
import type {
  PluginRpcContract,
  PluginSubscribeOptions,
  PluginSubscriptionContract,
  PluginSubscriptionHandle,
  PluginWireInput,
} from "../rpc.js";
import type {
  PluginButtonRegistration,
  PluginHeaderButtonContribution,
  PluginComposerPillContribution,
} from "./buttons.js";
import type {
  PluginTheme,
  PluginWorkspaceSnapshot,
  PluginAgentSnapshot,
  PluginThemeContribution,
  PluginAttachmentSourceContribution,
  PluginTimelineTransformResult,
  PluginCleanup,
} from "../contracts.js";
import type { PluginIconProps, PluginSerializableIcon } from "../icons.js";
import type { PluginNotificationOpenHandler } from "./notifications.js";

export interface PluginHostProps {
  theme: PluginTheme;
  host: {
    id: string;
    label: string;
  };
  layout: {
    compact: boolean;
    platform: "ios" | "android" | "web";
  };
}

export interface PluginHostNavigationActions {
  readonly openAgent: (input: {
    readonly agentId: string;
    readonly serverId?: string;
    /** Select only the destination host in the sidebar and clear project/label filters. */
    readonly focusHost?: boolean;
    /**
     * Scrolls the chat to the timeline entry at this position: `seq` is an entry's `seqStart` from a
     * projected timeline fetch (`agents.ref(id).timeline.refetch()` on the plugin server). Ignored
     * when `epoch` is not the chat's current epoch, on native, and by older hosts; the chat then
     * opens at its tail.
     */
    readonly timelinePosition?: AgentTimelinePosition;
  }) => void;
  readonly openWorkspace: (input: {
    readonly workspaceId: string;
    readonly serverId?: string;
    /** Select only the destination host in the sidebar and clear project/label filters. */
    readonly focusHost?: boolean;
  }) => void;
}

export interface PluginNavigableHostProps extends PluginHostProps {
  /** Client-owned navigation. Undefined on older hosts; hide dependent affordances when absent. */
  readonly navigation?: PluginHostNavigationActions & {
    /** This client supports the focusHost option on agent/workspace navigation. */
    readonly supportsFocusHost?: boolean;
    /** Present only on Electron. The browser runs locally; serverId selects workspace ownership. */
    readonly openBrowser?: (input: {
      readonly url: string;
      readonly workspaceId: string;
      readonly serverId?: string;
    }) => void;
    /**
     * Opens a screen another plugin added with `addScreen`. Throws when that plugin or screen is
     * not on the host. Undefined on older hosts.
     */
    readonly openPluginScreen?: (input: PluginScreenTarget) => void;
    /** Whether `openPluginScreen` would open that screen now. Undefined on older hosts. */
    readonly hasPluginScreen?: (input: Omit<PluginScreenTarget, "params">) => boolean;
  };
}

/** A position in an agent's timeline. */
export interface AgentTimelinePosition {
  readonly epoch: string;
  readonly seq: number;
}

/**
 * A screen of any plugin on a host; `serverId` defaults to the rendering host. Without `serverId`, a screen the
 * rendering host lacks opens from another online host that has it; `workspaceId` still names the rendering host's.
 */
export interface PluginScreenTarget {
  readonly pluginId: string;
  readonly screenId: string;
  readonly params?: PluginScreenParams;
  readonly serverId?: string;
  /** Opens the screen as a tab in this workspace instead of over the app. Older hosts ignore it. */
  readonly workspaceId?: string;
  /** The host of `workspaceId`; defaults to `serverId`, else the rendering host. Older hosts ignore it. */
  readonly workspaceServerId?: string;
  /**
   * Where the `workspaceId` tab opens: `"workspace"` (default) or `"explorer"`, the sidebar beside
   * the conversation. Ignored without `workspaceId`. Older hosts ignore it and use the workspace.
   * On compact layouts the screen opens in a bottom sheet over the current tab, whatever this says.
   */
  readonly location?: PluginPanelLocation;
}

/** String keys and values: params travel in the screen's URL. */
export type PluginScreenParams = Record<string, string>;

export interface PluginOpenScreenInput {
  screenId: string;
  params?: PluginScreenParams;
  /** Opens the screen as a tab in this workspace instead of over the app. Older hosts ignore it. */
  workspaceId?: string;
  /** The host of `workspaceId`; defaults to the plugin's host. Older hosts ignore it. */
  workspaceServerId?: string;
  /**
   * Where the `workspaceId` tab opens: `"workspace"` (default) or `"explorer"`, the sidebar beside
   * the conversation. Ignored without `workspaceId`. Older hosts ignore it and use the workspace.
   * On compact layouts the screen opens in a bottom sheet over the current tab, whatever this says.
   */
  location?: PluginPanelLocation;
}

export interface PluginScreenLocation {
  screenId: string;
  params: PluginScreenParams;
}

export interface PluginSurfaceProps extends PluginNavigableHostProps {}

/** A title the open screen sets for itself, e.g. once it has loaded what its params point at. */
export interface PluginScreenRuntimeTitle {
  label: string;
  /** Longer text for the tab's tooltip; `label` when omitted. */
  tooltip?: string;
}

export interface PluginScreenProps extends PluginSurfaceProps {
  /** The params the screen was opened with; `{}` when none. */
  params: PluginScreenParams;
  openScreen(input: PluginOpenScreenInput): void;
  /**
   * Replaces the registered title in the screen's header and workspace tab; null restores it.
   * A tab remembers the title across reloads. Undefined on older hosts.
   */
  setTitle?: (title: PluginScreenRuntimeTitle | null) => void;
  /**
   * Puts `node` in the screen's header, before the close button; `null` clears it. Call it from an
   * effect, not while rendering, and clear it on unmount. The node renders under the plugin's
   * installation, but outside the screen, so pass it the screen's state through props, not context.
   * A throw hides the node, not the screen. Undefined where there is no Paseo header (a workspace
   * tab) and on older hosts: draw the controls in the body there.
   */
  setHeaderActions?: (node: ReactNode | null) => void;
}

export interface PluginPopoverProps extends PluginHostProps {
  close(): void;
  openScreen(input: PluginOpenScreenInput): void;
}

/**
 * What a composer pill item's popover receives: the base popover props plus the workspace and
 * agent of the pill that opened it. A component typed `PluginPopoverProps` still fits.
 */
export interface PluginComposerPillPopoverProps extends PluginPopoverProps {
  workspaceId: string;
  agentId: string;
}

export interface PluginComposerPillItemProps extends PluginHostProps {
  workspaceId: string;
  agentId: string;
  openScreen(input: PluginOpenScreenInput): void;
  /** Anchored to the pill on wide layouts; a bottom sheet on compact layouts. */
  openPopover(Content: ComponentType<PluginComposerPillPopoverProps>): void;
}

/**
 * A pill above an agent's composer, mounted for visible agent tabs on the plugin's host.
 * Render `ComposerPill` from `@getpaseo/plugin/client/ui`, or `null` when there is nothing to show.
 */
export interface PluginComposerPillItemContribution<Text extends PluginText = string> {
  id: string;
  /** Default accessible label and compact sheet title for ComposerPill. */
  title: Text;
  Component: ComponentType<PluginComposerPillItemProps>;
}

export interface PluginSidebarItemProps extends PluginHostProps {
  /** This plugin's screen open on this item's host, with its params, else null. */
  currentScreen: PluginScreenLocation | null;
  openScreen(input: PluginOpenScreenInput): void;
  /** Anchored to the item on wide layouts; a bottom sheet on compact layouts. */
  openPopover(Content: ComponentType<PluginPopoverProps>): void;
}

export interface PluginSidebarItemContribution<Text extends PluginText = string> {
  id: string;
  /** Settings row label, accessibility label, and default label for SidebarRow. */
  title: Text;
  Component: ComponentType<PluginSidebarItemProps>;
}

/**
 * What the New workspace screen starts with when a plugin opens a project. Everything is optional;
 * what is left out keeps the screen's own defaults. Nothing is sent: the user reviews and submits.
 */
export interface PluginProjectOpenOptions {
  /** Text put in the composer, with the cursor after it. */
  prompt?: string;
  /** The agent provider to select, by id as agents report it (`claude`, `codex`, …). */
  provider?: string;
  /** A model of `provider`; ignored without `provider`. */
  model?: string;
  /** A mode of `provider`; ignored without `provider`. */
  mode?: string;
}

export interface PluginSidebarViewProps extends Pick<PluginHostProps, "theme" | "layout"> {
  active: { workspace: WorkspaceRef | null; agent: AgentRef | null };
  navigation: {
    openWorkspace(ref: WorkspaceRef): void;
    openAgent(ref: AgentRef): void;
    openTerminal(ref: TerminalRef): void;
    /** Opens New workspace in the project; `options` prefills it. */
    openProject(ref: ProjectRef, options?: PluginProjectOpenOptions): void;
  };
  dismiss(): void;
}

export interface PluginSidebarViewContribution<Text extends PluginText = string> {
  id: string;
  title: Text;
  description?: Text;
  Component: ComponentType<PluginSidebarViewProps>;
}

/** Scoped to this plugin's own registered sidebar view IDs plus `"default"`. */
export interface PluginSidebarViewController {
  isActive(viewId: string): boolean;
  select(viewId: string): Promise<void>;
  selectDefault(): Promise<void>;
  toggle(viewId: string): Promise<void>;
  subscribe(listener: () => void): PluginCleanup;
}

export interface PluginWorkspaceRowBadgeItemProps extends PluginHostProps {
  workspaceId: string;
}

/**
 * Part of the line under a workspace's title in the sidebar, on every workspace of the plugin's host.
 * Render `WorkspaceRowBadge`, or nothing when there is nothing to say about this workspace.
 */
export interface PluginWorkspaceRowBadgeItemContribution<Text extends PluginText = string> {
  id: string;
  /** The item's toggle in the sidebar's Show menu. */
  title: Text;
  icon: PluginIcon;
  Component: ComponentType<PluginWorkspaceRowBadgeItemProps>;
}

/** What a plugin knows about one workspace, for the host's workspace summary and attention. */
export interface PluginWorkspaceSummaryItemState {
  /** Short text such as "2 waiting on you"; the item's title is shown when omitted. */
  label?: string;
  count?: number;
  /** True while something in this workspace waits on the human. */
  needsYou?: boolean;
  /**
   * Identifies what currently needs the human, such as the newest ask's id. Change it when a new
   * thing arrives: the host treats an unseen key as new attention.
   */
  key?: string;
  /** A workspace panel of this plugin to open in Explorer when the item needs the human. */
  panelId?: string;
  /**
   * Where the workspace's work stands, as its agent reported it. FSH-only: the sidebar groups an
   * idle workspace by this (and by `needsYou`) instead of by whether its last turn was read. `null` clears it.
   */
  workState?: PluginWorkspaceWorkState | null;
  /**
   * The workspace's status as its agent reported it, shown as the Overview's Status card.
   * FSH-only. `null` clears it.
   */
  status?: PluginWorkspaceStatus | null;
  /**
   * The things in this workspace that wait on the human, one Overview row each. FSH-only. An empty
   * list says this plugin has nothing waiting here.
   */
  entries?: PluginWorkspaceSummaryEntry[];
  /**
   * Things this plugin's agents have taken on but not finished, one Overview In progress row each.
   * FSH-only. An empty list says there are none. Like `entries`, the host renders an open row with
   * `EntryComponent`.
   */
  inProgress?: PluginWorkspaceInProgressEntry[];
  /**
   * The pull requests the workspace's work lives in, listed at the end of the Overview for
   * information. Replaces the host's own branch PR there; an empty list says there are none.
   * FSH-only. Publish it on its own item, without `status`, and set `entries: []` beside it:
   * hosts that don't know this field otherwise list the item as a one-line fact.
   */
  pullRequests?: PluginWorkspacePullRequest[];
  /** True while `pullRequests` couldn't be refreshed (the forge is unreachable); the rows keep their last facts. */
  pullRequestsStale?: boolean;
  /**
   * Every agent's status card in the workspace, as facts. FSH-only. The host decides from them
   * whether the workspace needs you, works, or is blocked or done (docs/workspace-attention.md),
   * and ignores this item's `needsYou` and `workState`. An empty list says there are no cards.
   */
  cards?: PluginWorkspaceAgentCard[];
}

/** One agent's status card, as facts the host decides workspace attention from. FSH-only. */
export interface PluginWorkspaceAgentCard {
  agentId: string;
  state: "working" | "waiting_on_you" | "blocked" | "done";
  /** A turn started after the card was written: the human replied, or a child reported back. */
  answered?: boolean;
  /** When the card was last written, in epoch milliseconds. */
  updatedAt: number;
  /** The agent, its background work, or a descendant agent is live right now. */
  live?: boolean;
  /** When live work was last seen for this agent, in epoch milliseconds. */
  lastLiveAt?: number;
  /**
   * What the card says. Overview shows it in place of the workspace's newest `status` when it was
   * opened for this agent (`paseo/overview` with `agentId`).
   */
  status?: PluginWorkspaceStatus;
  /** Descendant agents live in other workspaces, for an idle agent with a waiting card. `<serverId>:<agentId>` names one on a connected host. */
  liveChildren?: string[];
}

/** One pull request on the Overview. Pressing it opens `url`, or the PR tab for the branch's own PR. */
export interface PluginWorkspacePullRequest {
  /** Stable id, such as the PR's URL. */
  id: string;
  number: number;
  title: string;
  url: string;
  /** The repository's name, only for a PR outside the workspace's repository: shown as `repo#58`. */
  repo?: string;
  state: "open" | "draft" | "merged" | "closed";
  /** The most urgent fact, such as "2 failing" or "changes requested"; the state is shown when omitted. */
  facts?: string;
  /** Colors the row's facts. */
  tone?: "success" | "warning" | "danger" | "muted";
}

/**
 * `waiting`: on the human. `blocked`: on something else (other workspaces, a reviewer, CI); grouped
 * under Blocked, not needs you. Hosts without `blocked` drop it, leaving the workspace to its turn state.
 */
export type PluginWorkspaceWorkState = "waiting" | "blocked" | "working" | "done";

export interface PluginWorkspaceStatus {
  state: "working" | "waiting_on_you" | "blocked" | "done";
  /** True once an agent turn started after the status was written: the human already replied. */
  answered?: boolean;
  /** The whole job and its overall progress, shown above the Status card. Survives turn-level updates. */
  goal?: string;
  summary: string;
  /** What the agent is doing right now. */
  now?: string;
  /** When the status was last written, in epoch milliseconds. */
  updatedAt: number;
  /**
   * What a blocked workspace waits on, listed under the Status card. FSH-only; older hosts drop it.
   * Send it only while `state` is `blocked`.
   */
  blockedBy?: PluginWorkspaceBlocker[];
  /** The job's results, counted. FSH-only; older hosts drop it. */
  progress?: PluginWorkspaceProgress;
  /** Finished steps in the agent's own words, newest last; shown until it lists milestones. FSH-only. */
  done?: string[];
  /** What is left in the agent's own words, next first; shown until it lists milestones. FSH-only. */
  next?: string[];
}

/** One result of the job the human would recognise. */
export interface PluginWorkspaceMilestone {
  /** Stable across updates, so a milestone can be renamed or ticked. */
  id: string;
  /** Plain words, without PR or ask numbers. */
  title: string;
  state: "done" | "current" | "left";
  /** A calendar date, `YYYY-MM-DD`. */
  due?: string;
  /** Where the number goes that the title leaves out: a PR, an ask, a ticket. Shown in the history only. */
  ref?: string;
}

export interface PluginWorkspaceProgress {
  done: number;
  /** Absent for work without an end. */
  total?: number;
  /** The first list's total, when it differs. */
  was?: number;
  /** In order. Finished ones may be left out of a long list; `done` and `total` still count them. */
  milestones: PluginWorkspaceMilestone[];
  /** When a milestone was last finished, in epoch milliseconds. */
  lastProgressAt?: number;
}

/** One thing that happened to the job. `at` is in epoch milliseconds. */
export type PluginStatusTimelineEvent =
  /** The first update on record, with the goal as first written. */
  | { kind: "start"; at: number; goal?: string }
  | { kind: "goal"; at: number; goal: string }
  /** `earlier`: already done when first listed, so `at` isn't when it was finished. */
  | { kind: "finished"; at: number; milestone: PluginWorkspaceMilestone; earlier?: boolean }
  | { kind: "reopened"; at: number; milestone: PluginWorkspaceMilestone }
  | { kind: "added" | "dropped"; at: number; milestones: PluginWorkspaceMilestone[] };

export interface PluginStatusHistoryRequest {
  workspaceId: string;
  /** Whose history. Without one, the agent the workspace's milestones come from. */
  agentId?: string;
  /** `before` of the previous page, for older updates. */
  before?: number;
}

export interface PluginStatusUpdate {
  at: number;
  state: PluginWorkspaceStatus["state"];
  summary: string;
}

export interface PluginStatusHistory {
  /** Whose history it is; null when there is none. */
  agentId: string | null;
  /** The whole job, oldest first, on every page. */
  timeline: PluginStatusTimelineEvent[];
  /** The job started before the first update on record. */
  earlierMissing?: boolean;
  /** One page, newest first. */
  updates: PluginStatusUpdate[];
  /** How many older updates there are; pass it back as `before`. Null at the first one. */
  before: number | null;
}

export type PluginStatusHistoryHandler = (
  request: PluginStatusHistoryRequest,
) => Promise<PluginStatusHistory>;

/** One thing a blocked workspace waits on. Pressing it opens `agentId`, else `workspaceId`, else `url`. */
export interface PluginWorkspaceBlocker {
  kind: "pr" | "agent" | "workspace" | "person" | "other";
  /** What it is, such as "#42 Fix the login redirect", an agent's title, or a name. */
  label: string;
  /** Short facts, such as "open · checks failing". */
  detail?: string;
  /** An http(s) link, opened externally. */
  url?: string;
  agentId?: string;
  workspaceId?: string;
  /** The host `agentId` runs on, when not this one. Paseo sets it for children on connected hosts. FSH-only. */
  serverId?: string;
  /** Colors `detail`. */
  tone?: "success" | "warning" | "danger" | "muted";
}

export interface PluginWorkspaceSummaryEntry {
  /** Stable id the user can name, such as "A4". */
  id: string;
  title: string;
  /** A short facts line, such as "Decision · 2 options". */
  detail?: string;
  /** The agent that waits on this, such as the ask's owner. FSH-only. */
  agentId?: string;
}

/** One thing an agent has taken on but not finished, as an Overview In progress row. FSH-only. */
export interface PluginWorkspaceInProgressEntry {
  id: string; // "A158"
  title: string; // "PR #2104 — invoices list"
  /** What it waits on: "CI running", "review requested", "next release". Age only when omitted. */
  waitingOn?: string;
  /** Colors `waitingOn`. */
  tone?: "success" | "warning" | "danger" | "muted";
  /** The agent that holds it; its running turn counts as movement. */
  agentId?: string;
  /** True while something outside the agent will report back, such as a watched open PR. */
  watched?: boolean;
  /** True while a watched entry waits on a person's review rather than on machines (checks, a merge). */
  waitingOnReview?: boolean;
  /** When it last changed, epoch ms: the row's age and its sort key. */
  updatedAt: number;
}

/**
 * One fact about a workspace, set per workspace. The host uses `needsYou` to decide whether entering
 * the workspace opens Explorer, and on which panel.
 */
export interface PluginWorkspaceSummaryItemContribution<
  Text extends PluginText = string,
> extends PluginWorkspaceSummaryItemState {
  id: string;
  workspaceId: string;
  title: Text;
  /**
   * Renders one of `entries` in full where the Overview lists it, so the human can act on it there
   * instead of opening the plugin's panel. Fixed for the item's lifetime. FSH-only.
   */
  EntryComponent?: ComponentType<PluginWorkspaceSummaryEntryProps>;
}

export interface PluginWorkspaceSummaryEntryProps extends PluginNavigableHostProps {
  workspaceId: string;
  /** An `entries[].id` or `inProgress[].id` of this item. */
  entryId: string;
  /** True for the Overview's first move: show it open, with its actions. */
  defaultExpanded: boolean;
  /**
   * Set by hosts that keep one entry open at a time: show the entry open when true, and report
   * toggles through `onExpandedChange` instead of keeping local state. FSH-only.
   */
  expanded?: boolean;
  onExpandedChange?(expanded: boolean): void;
  /**
   * For an `inProgress` entry: nothing moves it (no running turn of its agent, no live background
   * work, not watched, unchanged for 10 minutes), as its In progress row says. FSH-only.
   */
  nothingMoving?: boolean;
}

/** What Overview's Ask for status and Refresh ask for. */
export interface PluginStatusRequest {
  workspaceId: string;
  /** The agent to ask. Without one, every agent of the workspace whose status is missing or behind. */
  agentId?: string;
  /** The human wants the list of milestones in particular. */
  about?: "milestones";
}

export interface PluginStatusRequestResult {
  /** How many agents were asked, now or once their turn ends. 0 says every status is up to date. */
  asked: number;
}

export type PluginStatusRequestHandler = (
  request: PluginStatusRequest,
) => Promise<PluginStatusRequestResult>;

export interface PluginWorkspaceSummaryItemRegistration {
  update(patch: PluginWorkspaceSummaryItemState): void;
  remove(): void;
}

/**
 * A Lucide icon name, inline SVG markup, or a component. Components receive the surface's size
 * and color; buttons widen the props with their host and target context.
 */
export type PluginIcon<Props extends PluginIconProps = PluginIconProps> =
  | PluginSerializableIcon
  | ComponentType<Props>;

export interface PluginProviderIconProps {
  provider: string;
  /** Target host ID. Defaults to the current plugin installation's host. */
  hostId?: string;
  size?: number;
  color?: string;
}

export type PluginPanelLocation = "workspace" | "explorer";

export interface PluginOpenPanelOptions {
  location?: PluginPanelLocation;
}

interface PluginWorkspacePanelBase<Text extends PluginText = string> {
  id: string;
  title: Text;
  icon: PluginIcon;
  locations?: readonly PluginPanelLocation[];
  /**
   * Minimum width in px when shown in desktop Explorer. Ignored on compact/mobile overlays
   * and capped so the main workspace keeps >= 360px.
   */
  minWidth?: number;
}

/**
 * Per-tab handle passed to every panel component.
 *
 * `tab.state` is strictly panel-owned, opaque persisted JSON (unlike `params`, which are sent by
 * whoever opens or retargets the tab). `tab.state` is never passed to `workspaceLayout.open(...)`
 * and is preserved across in-place `params` updates, `revision` bumps, and app reloads.
 *
 * `tab` is a new object when the value of `state` changes, so a component that reads `tab.state`
 * renders again after a write that changes it. Writing a value equal to the current primitive state
 * does not. `setModified`, `setTitle`, and `setState` never change identity: destructure
 * them (`const { setTitle } = tab`) and list them as effect dependencies without re-running the
 * effect on a state write.
 */
export interface PluginTab {
  /** This tab in its workspace's layout, as `useWorkspaceLayout` reads and arranges it. */
  readonly id: string;
  /** Shows the tab's unsaved dot and asks before closing. */
  setModified(modified: boolean): void;
  /** Overrides this tab's title while mounted. Pass null or empty string to reset to the static panel title. */
  setTitle(title: string | null): void;
  /**
   * Panel-owned persisted JSON state for this tab instance.
   * Undefined until the panel calls `setState`; validate it with `useTabState`.
   */
  readonly state: unknown;
  /** Replaces this tab's persisted UI state. Callers of `workspaceLayout.open` cannot set it. */
  setState(state: JsonValue): void;
}

/**
 * Props delivered to every workspace, agent, and file panel component.
 *
 * - **`params`**: caller-sent, read-only inputs and retargeting hints validated by the panel's
 *   schema (with host-enforced `agentId` on agent panels).
 * - **`revision`**: increments every time `workspaceLayout.open` delivers or re-sends `params` to
 *   this tab (via `"reveal"` or `"background"`), even when `params` values did not change.
 * - **`tab`**: handle for panel-owned persisted UI state (`tab.state` / `tab.setState`), dirty
 *   status (`tab.setModified`), and layout tab ID (`tab.id`).
 */
export interface PluginPanelProps<Params> extends PluginNavigableHostProps {
  workspaceId: string;
  /** Caller-sent, read-only inputs and retargeting hints for what this tab should show. */
  readonly params: Readonly<Params>;
  /** Increments on each `workspaceLayout.open` targeting this tab so repeated hints are observable. */
  revision: number;
  /** Per-tab handle for panel-owned persisted UI state and unsaved-work status. */
  tab: PluginTab;
  openScreen(input: PluginOpenScreenInput): void;
}
/** Zod schema accepted by `addWorkspacePanel` and `addAgentPanel` for flat primitive `params`. */
export type PluginPanelParamsSchema = ZodType<PluginPanelTargetParams>;
export interface PluginWorkspacePanelParams {}
export interface PluginAgentPanelParams {
  readonly agentId: string;
}
export interface PluginFilePanelParams {
  readonly path: string;
  readonly lineStart?: number;
  readonly lineEnd?: number;
}
export interface PluginWorkspacePanelProps<
  Params = PluginWorkspacePanelParams,
> extends PluginPanelProps<Params> {
  // COMPAT(pluginPanelFlatProps): added in v0.13.0, remove after 2027-04-23
  /** @deprecated Use the panel registration to select the context. */
  context: "workspace";
}
export interface PluginAgentPanelProps<
  Params = PluginWorkspacePanelParams,
> extends PluginPanelProps<PluginAgentPanelParams & Params> {
  // COMPAT(pluginPanelFlatProps): added in v0.13.0, remove after 2027-04-23
  /** @deprecated Use the panel registration to select the context. */
  context: "agent";
  // COMPAT(pluginPanelFlatProps): added in v0.13.0, remove after 2027-04-23
  /** @deprecated Read `params.agentId`. */
  agentId: string;
}
export interface PluginFilePanelProps extends PluginPanelProps<PluginFilePanelParams> {
  file: PluginFile;
}

export interface PluginFilePanelContribution<Text extends PluginText = string> {
  id: string;
  title: Text;
  icon: PluginIcon;
  /** Extensions without the dot, case-insensitive, and exact filenames. */
  files: { extensions: readonly string[]; filenames?: readonly string[] };
  /**
   * Minimum width in px when shown in desktop Explorer. Ignored on compact/mobile overlays
   * and capped so the main workspace keeps >= 360px.
   */
  minWidth?: number;
  Component: ComponentType<PluginFilePanelProps>;
}

export interface PluginClientOpenPanelOptions extends PluginOpenPanelOptions {
  workspaceId: string;
  agentId?: string;
}

// COMPAT(pluginSidebarAliases): added in v0.11.0, remove after 2027-03-29
interface PluginClientContextAliases {
  /** @deprecated Use `addScreen`. */
  addSurface(id: string, Component: ComponentType<PluginSurfaceProps>): PluginCleanup;
  /** @deprecated Use `addSidebarHeaderItem`. */
  addSidebarItem(contribution: PluginSidebarContribution<PluginText>): PluginCleanup;
}

export interface PluginClientContext extends PluginCommandCapabilities, PluginClientContextAliases {
  readonly i18n: import("./translations.js").PluginI18n;
  /** Controller for this plugin's registered sidebar views and `"default"`. */
  readonly sidebarView: PluginSidebarViewController;
  /** Play a base64-encoded audio file on this client; resolves when playback ends. */
  playAudio(source: { base64: string; mimeType: string }): Promise<void>;
  addSettingsScreen(contribution: PluginSettingsScreenContribution<PluginText>): PluginCleanup;
  addScreen(contribution: PluginScreenContribution<PluginText>): PluginCleanup;
  addSidebarView(contribution: PluginSidebarViewContribution<PluginText>): PluginCleanup;
  addSidebarHeaderItem(contribution: PluginSidebarItemContribution<PluginText>): PluginCleanup;
  addSidebarFooterIcon(contribution: PluginSidebarItemContribution<PluginText>): PluginCleanup;
  addSidebarFooterItem(contribution: PluginSidebarItemContribution<PluginText>): PluginCleanup;
  /**
   * Registers an agent-scoped workspace panel.
   *
   * - **`params`**: optional Zod schema for extra flat `string | number | undefined` fields
   *   alongside required, host-enforced `agentId: string`. When omitted, `params` is `{ agentId }`.
   * - **`identity(params)`**: optional tab-coalescing key over `{ agentId, ...extra }`. Omit to
   *   keep one tab per `agentId`; return a key so tabs with different keys open separately while
   *   same-key opens update `params` in place, bump `revision`, and preserve `tab.state`.
   */
  addAgentPanel<Schema extends PluginPanelParamsSchema>(
    contribution: PluginAgentPanelContribution<PluginText, Schema>,
  ): PluginCleanup;
  /**
   * Registers an agent-scoped workspace panel receiving `{ agentId }` in `params`.
   */
  addAgentPanel(contribution: PluginAgentPanelContribution<PluginText>): PluginCleanup;
  addWorkspaceRowBadgeItem(
    contribution: PluginWorkspaceRowBadgeItemContribution<PluginText>,
  ): PluginCleanup;
  /** Set what this plugin knows about one workspace; see `PluginWorkspaceSummaryItemContribution`. */
  addWorkspaceSummaryItem(
    contribution: PluginWorkspaceSummaryItemContribution<PluginText>,
  ): PluginWorkspaceSummaryItemRegistration;
  /**
   * Asks agents for a status when the human presses Ask for status or Refresh in Overview; one
   * handler per host, the newest wins. FSH-only: undefined on other apps, which also can't open
   * `paseo/overview`.
   */
  addStatusRequestHandler?(handler: PluginStatusRequestHandler): PluginCleanup;
  /**
   * Tells how a job got where it is, for Overview's **From start to finish**; one handler per host,
   * the newest wins. FSH-only: undefined on other apps.
   */
  addStatusHistoryHandler?(handler: PluginStatusHistoryHandler): PluginCleanup;
  /** Opens the Workspaces screen: every workspace on every host. FSH-only: undefined on other apps. */
  openWorkspaces?(): void;
  /**
   * Registers a workspace-scoped panel.
   *
   * - **`params`**: optional Zod schema for caller-sent, read-only flat `string | number | undefined`
   *   inputs/hints. Panels whose schema rejects `{}` are omitted from parameterless UI tab launchers.
   * - **`identity(params)`**: optional tab-coalescing key. Omit to keep one tab per workspace;
   *   provide a key so tabs with different keys open separately while same-key opens update
   *   `params` in place, bump `revision`, and preserve `tab.state`.
   */
  addWorkspacePanel<Schema extends PluginPanelParamsSchema>(
    contribution: PluginWorkspacePanelContribution<PluginText, Schema>,
  ): PluginCleanup;
  /**
   * Registers a workspace-scoped panel receiving `{}` in `params`.
   */
  addWorkspacePanel(contribution: PluginWorkspacePanelContribution<PluginText>): PluginCleanup;
  /** Adds an action the user can run by keybinding or Command Center; see `useActionHandler`. */
  addAction(contribution: PluginActionContribution<PluginText>): PluginCleanup;
  /** Adds keys that run one of this plugin's actions. Users can change them in Settings. */
  addKeybinding(contribution: PluginKeybindingContribution): PluginCleanup;
  addCommandCenterItem(
    contribution: PluginCommandCenterItemContribution<PluginText> | PluginCommandCenterActionItem,
  ): PluginCleanup;
  addSlashCommand(contribution: PluginClientSlashCommandContribution<PluginText>): PluginCleanup;
  addLinkHandler(contribution: PluginLinkHandlerContribution<PluginText>): PluginCleanup;
  addHeaderButton(
    contribution: PluginHeaderButtonContribution<PluginText>,
  ): PluginButtonRegistration<PluginText>;
  addComposerPill(
    contribution: PluginComposerPillContribution<PluginText>,
  ): PluginButtonRegistration<PluginText>;
  addComposerPillItem(contribution: PluginComposerPillItemContribution<PluginText>): PluginCleanup;
  addAttachmentSource(contribution: PluginAttachmentSourceContribution<PluginText>): PluginCleanup;
  /** Undefined on apps older than the export; check before calling and fall back to a composer item. */
  addAttachmentAction?(contribution: PluginAttachmentActionContribution<PluginText>): PluginCleanup;
  addComposerItem(contribution: PluginComposerItemContribution): PluginCleanup;
  addNewWorkspaceItem(contribution: PluginNewWorkspaceItemContribution): PluginCleanup;
  addTheme(contribution: PluginThemeContribution<PluginText>): PluginCleanup;
  addFilePanel(contribution: PluginFilePanelContribution<PluginText>): PluginCleanup;
  addChatFooterItem(contribution: PluginChatFooterItemContribution): PluginCleanup;
  addTimelineTransformer<ItemType extends AgentTimelineItem["type"]>(
    contribution: PluginTimelineTransformerContribution<ItemType>,
  ): PluginCleanup;
  addTimelineRenderer<Schema extends ZodType>(
    contribution: PluginTimelineRendererContribution<Schema>,
  ): PluginCleanup;
  onNotificationOpen(handler: PluginNotificationOpenHandler): PluginCleanup;
  /**
   * A handle on a workspace's panes and tabs on this client, for any workspace of the plugin's
   * host. Components use `useWorkspaceLayout`, which returns the same handle.
   */
  workspaceLayout(workspaceId: string): PluginWorkspaceLayout;
  // COMPAT(pluginOpenPanel): added in v0.18.3, remove after 2027-05-01
  /**
   * @deprecated Use `workspaceLayout(workspaceId).open({ panelId }, { placement })`, then
   * `navigation.openWorkspace` when the user is somewhere else.
   */
  openPanel(id: string, options: PluginClientOpenPanelOptions): void;
  /**
   * Subscribes to a plugin subscription on this client's host. Paseo re-subscribes after a
   * reconnect and releases what is left when the plugin stops.
   */
  subscribe<InputSchema extends ZodType, EventSchema extends ZodType>(
    contract: PluginSubscriptionContract<InputSchema, EventSchema>,
    input: PluginWireInput<ZodInput<InputSchema>>,
    onEvent: (event: ZodOutput<EventSchema>) => void,
    options?: PluginSubscribeOptions,
  ): PluginSubscriptionHandle;
}

export type PluginClientContribution = (client: PluginClientContext) => PluginCleanup;

export type PluginWorkspacePanelContribution<
  Text extends PluginText = string,
  Schema extends PluginPanelParamsSchema | undefined = undefined,
> = [Schema] extends [PluginPanelParamsSchema]
  ? PluginWorkspacePanelBase<Text> & {
      // COMPAT(pluginPanelFlatProps): added in v0.13.0, remove after 2027-04-23
      /** @deprecated Omit context. */
      context?: "workspace";
      /**
       * Zod schema validating caller-sent `params` (`Record<string, string | number | undefined>`).
       * Panels that reject `{}` are not offered in parameterless UI tab launchers.
       */
      params: Schema;
      /**
       * Maps validated `params` to a tab-coalescing key. Omit to keep one tab per workspace; any
       * param excluded from the key acts as a retargeting hint that updates `params` and bumps
       * `revision` in place while preserving `tab.state`.
       */
      identity?: (params: Readonly<ZodOutput<Schema>>) => string;
      Component: ComponentType<PluginWorkspacePanelProps<ZodOutput<Schema>>>;
    }
  :
      | (PluginWorkspacePanelBase<Text> & {
          // COMPAT(pluginPanelFlatProps): added in v0.13.0, remove after 2027-04-23
          /** @deprecated Omit context. */
          context?: "workspace";
          params?: undefined;
          /**
           * Maps `params` (`{}`) to a tab-coalescing key. Omit to keep one tab per workspace.
           */
          identity?: (params: Readonly<PluginWorkspacePanelParams>) => string;
          Component: ComponentType<PluginWorkspacePanelProps>;
        })
      | (PluginWorkspacePanelBase<Text> & {
          // COMPAT(pluginAgentPanelAlias): added in v0.13.0, remove after 2027-04-23
          /** @deprecated Register with `addAgentPanel`. */
          context: "agent";
          params?: undefined;
          identity?: undefined;
          Component: ComponentType<PluginAgentPanelProps>;
        });

export type PluginAgentPanelContribution<
  Text extends PluginText = string,
  Schema extends PluginPanelParamsSchema | undefined = undefined,
> = [Schema] extends [PluginPanelParamsSchema]
  ? PluginWorkspacePanelBase<Text> & {
      /**
       * Zod schema for extra caller-sent `params` (`Record<string, string | number | undefined>`)
       * alongside host-enforced `agentId: string`.
       */
      params: Schema;
      /**
       * Maps validated `params` (including `agentId`) to a tab-coalescing key. Omit to keep one
       * tab per `agentId`; any param excluded from the key acts as a retargeting hint that updates
       * `params` and bumps `revision` in place while preserving `tab.state`.
       */
      identity?: (params: Readonly<PluginAgentPanelParams & ZodOutput<Schema>>) => string;
      Component: ComponentType<PluginAgentPanelProps<ZodOutput<Schema>>>;
    }
  : PluginWorkspacePanelBase<Text> & {
      params?: undefined;
      /**
       * Maps `params` (`{ agentId }`) to a tab-coalescing key. Omit to keep one tab per `agentId`.
       */
      identity?: (params: Readonly<PluginAgentPanelParams>) => string;
      Component: ComponentType<PluginAgentPanelProps>;
    };

export interface PluginSettingsScreenContribution<Text extends PluginText = string> {
  id: string;
  title: Text;
  icon: PluginIcon;
  Component: ComponentType<PluginSurfaceProps>;
}

/** The screen header's title: fixed, or derived from the params the screen was opened with. */
export type PluginScreenTitle<Text extends PluginText = string> =
  | Text
  | ((params: PluginScreenParams) => Text);

export interface PluginScreenContribution<Text extends PluginText = string> {
  id: string;
  title: PluginScreenTitle<Text>;
  Component: ComponentType<PluginScreenProps>;
  /**
   * `false` for a screen that shows every host itself. When several hosts have the plugin, Paseo then leaves the
   * host picker out of the header and opens the screen through any host that has it, preferring an online one.
   * Older apps ignore it and keep the picker. Defaults to `true`.
   */
  hostPicker?: boolean;
}

export interface PluginSurfaceContribution {
  id: string;
  Component: ComponentType<PluginSurfaceProps>;
}

/** @deprecated Use `PluginSidebarItemContribution` with `addSidebarHeaderItem`. */
export interface PluginSidebarContribution<Text extends PluginText = string> {
  id: string;
  title: Text;
  icon: PluginIcon;
  surface: string;
}

/** A per-agent surface at the bottom of the scrolling chat, before Paseo's turn status. */
export interface PluginChatFooterItemProps extends PluginHostProps {
  agentId: string;
  openScreen(input: PluginOpenScreenInput): void;
}

export interface PluginChatFooterItemContribution {
  id: string;
  Component: ComponentType<PluginChatFooterItemProps>;
}

export type PluginTimelineTransformerContribution<
  ItemType extends AgentTimelineItem["type"] = AgentTimelineItem["type"],
> = ItemType extends AgentTimelineItem["type"]
  ? {
      id: string;
      query: {
        itemType: ItemType;
      };
      transform(input: {
        item: Extract<AgentTimelineItem, { type: ItemType }>;
        phase: "streaming" | "complete";
      }): PluginTimelineTransformResult | undefined;
    }
  : never;

export interface PluginTimelineItemProps<Data = unknown> extends PluginNavigableHostProps {
  agentId: string;
  /** The agent's workspace, when the host knows it. Pass it to `openPluginScreen` to open a tab there. */
  workspaceId?: string;
  item: {
    type: "plugin";
    kind: string;
    version: number;
    data: Data;
  };
  timestamp: Date;
}

export interface PluginTimelineRendererContribution<Schema extends ZodType = ZodType> {
  kind: string;
  version: number;
  schema: Schema;
  Component: ComponentType<PluginTimelineItemProps<ZodOutput<Schema>>>;
}

export interface PluginCommandCapabilities {
  paseo: PluginPaseoApi;
  rpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
    contract: PluginRpcContract<InputSchema, OutputSchema>,
    input: PluginWireInput<ZodInput<InputSchema>>,
  ): Promise<ZodOutput<OutputSchema>>;
  openScreen(input: PluginOpenScreenInput): void;
  /** The composers `selector` names, whether or not their tabs are open; see `useComposers`. */
  composers(selector: PluginComposerSelector): readonly PluginComposer[];
  /**
   * The `location` values `openScreen` honours for a `workspaceId` tab. Undefined on hosts that ignore
   * `location` and always open the tab in the main pane; check for `"explorer"` before relying on it.
   */
  readonly screenTabLocations?: readonly PluginPanelLocation[];
  /** @deprecated Use `openScreen`. */
  openSurface(id: string): void;
  openSettings(id: string): void;
  /** The desktop app's workspace browsers. Undefined outside the desktop app and on older hosts. */
  readonly browsers?: PluginBrowsers;
}

export interface PluginBrowsers {
  /**
   * The browser tab focused in the workspace's layout on this desktop app, or null when the
   * focused tab is not a browser. Explorer panels and the Command Center leave it focused.
   */
  focused(workspaceId: string): Promise<PluginBrowserTab | null>;
}

export interface PluginBrowserTab {
  readonly browserId: string;
  /** The page's URL when `focused` resolved. Match credentials against its origin. */
  readonly url: string;
  readonly title: string;
  /**
   * Types credentials into the page's login form: the username into the text field before the
   * password field, the password into the password field. Either may be missing from the page,
   * as on an identifier-first login; the result says what was typed. Before each field it checks
   * that the page is still on the origin of `url` and rejects without typing more when it is not.
   * A page that navigates between that check and the typing can still receive the text.
   */
  fillLogin(credentials: PluginLoginCredentials): Promise<PluginLoginFillResult>;
}

export interface PluginLoginCredentials {
  /** Null skips the username field. */
  readonly username: string | null;
  readonly password: string;
}

export interface PluginLoginFillResult {
  readonly filled: readonly ("username" | "password")[];
}

export interface PluginGlobalCommandContext extends PluginCommandCapabilities {
  context: "global";
}

export interface PluginWorkspaceCommandContext extends PluginCommandCapabilities {
  context: "workspace";
  workspace: PluginWorkspaceSnapshot;
  /** The panes and tabs of `workspace`. */
  workspaceLayout: PluginWorkspaceLayout;
  // COMPAT(pluginOpenPanel): added in v0.18.3, remove after 2027-05-01
  /** @deprecated Use `workspaceLayout.open({ panelId }, { placement })`. */
  openPanel(id: string, options?: PluginOpenPanelOptions): void;
}

export interface PluginAgentCommandContext extends PluginCommandCapabilities {
  context: "agent";
  workspace: PluginWorkspaceSnapshot;
  agent: PluginAgentSnapshot;
  /** The panes and tabs of `workspace`. */
  workspaceLayout: PluginWorkspaceLayout;
  // COMPAT(pluginOpenPanel): added in v0.18.3, remove after 2027-05-01
  /**
   * @deprecated Use `workspaceLayout.open({ panelId }, { placement })`. An agent panel takes
   * `params: { agentId: agent.id }`.
   */
  openPanel(id: string, options?: PluginOpenPanelOptions): void;
}

interface PluginCommandCenterItemBase<Text extends PluginText = string> {
  id: string;
  title: Text;
  icon: PluginIcon;
  keywords?: readonly string[];
}

/**
 * A Command Center row that runs one of the plugin's actions. It shows the action's title, icon and
 * keys, and appears where the action's `context` can run.
 */
export interface PluginCommandCenterActionItem {
  id: string;
  /** The id of an action this plugin added. */
  action: string;
  keywords?: readonly string[];
}

export type PluginCommandCenterItemContribution<Text extends PluginText = string> =
  | (PluginCommandCenterItemBase<Text> & {
      context: "global";
      onSelect(context: PluginGlobalCommandContext): void | Promise<void>;
    })
  | (PluginCommandCenterItemBase<Text> & {
      context: "workspace";
      onSelect(context: PluginWorkspaceCommandContext): void | Promise<void>;
    })
  | (PluginCommandCenterItemBase<Text> & {
      context: "agent";
      onSelect(context: PluginAgentCommandContext): void | Promise<void>;
    });

export interface PluginLinkHandlerContext extends PluginCommandCapabilities {
  /** The absolute http(s) URL the user opened. `#123` forge shorthand arrives resolved. */
  url: string;
  /** The active workspace when it is on the plugin's host, else null. `sourceWorkspace` covers other hosts. */
  workspaceId: string | null;
  /**
   * The workspace the link was opened from, on any host, or null outside one. Pass its ids to `openScreen` as
   * `workspaceId` and `workspaceServerId` for a tab beside the chat. Undefined on older hosts.
   */
  sourceWorkspace?: { serverId: string; workspaceId: string } | null;
}

/**
 * Opens matching links in Markdown inside Paseo instead of the browser. A click calls `open`;
 * right click or long press shows a menu with this handler's `title`, "Open in browser" and
 * "Copy link". The first installed handler whose `match` returns true wins.
 */
export interface PluginLinkHandlerContribution<Text extends PluginText = string> {
  id: string;
  /** The menu item, for example "Open in Inbox". */
  title: Text;
  icon?: PluginIcon;
  /** Synchronous and side-effect free; called on render and on every press. */
  match(url: string): boolean;
  open(context: PluginLinkHandlerContext): void | Promise<void>;
}

interface PluginClientSlashCommandBase<Text extends PluginText = string> {
  name: string;
  description: Text;
  argumentHint: Text;
}

export type PluginClientSlashCommandContribution<Text extends PluginText = string> =
  | (PluginClientSlashCommandBase<Text> & {
      context: "workspace";
      onSubmit(context: PluginWorkspaceCommandContext & { args: string }): void | Promise<void>;
    })
  | (PluginClientSlashCommandBase<Text> & {
      context: "agent";
      onSubmit(context: PluginAgentCommandContext & { args: string }): void | Promise<void>;
    });

export type SettingsState<Schema extends ZodType> = (
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "invalid"; error: string; revision: string }
  | { status: "ready"; values: ZodOutput<Schema>; revision: string }
) & {
  saving: boolean;
  saveError: string | null;
  /** Save an entire document against the revision currently displayed. Never throws. */
  save(values: ZodOutput<Schema>, revision: string): Promise<boolean>;
  reset(): Promise<boolean>;
  reload(): Promise<void>;
};
