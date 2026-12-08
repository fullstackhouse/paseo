import type { CreateWorkspaceRequestOptions } from "@getpaseo/client/internal/daemon-client";
import type { AgentProvider, ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import { MAX_FORK_CONTEXT_CHARS } from "@getpaseo/protocol/fork-context-limits";
import { filterSelectableModels, findModelByReference } from "@/provider-selection/model-catalog";
import { resolveDefaultModelId } from "@/provider-selection/resolve-agent-form";

/** The longest history the daemon hands over, plus room for the ask typed under it. */
export const CONTEXT_CHAR_LIMIT = MAX_FORK_CONTEXT_CHARS + 10_000;
const CONTEXT_WARN_FROM = CONTEXT_CHAR_LIMIT - 5_000;

export interface ContinueBoundary {
  messageId: string | null;
  cursor: { epoch: string; seq: number } | null;
}

/** Fork leaves the source running; Move archives the source's workspace once the new agent starts. */
export type ContinueIntent = "fork" | "move";

/** What the sheet continues: the source agent and the context it hands over. */
export interface ContinueSource {
  intent: ContinueIntent;
  serverId: string;
  hostLabel: string;
  agentId: string;
  /** Move archives this workspace, or only the agent when it has none. */
  workspaceId: string | null;
  cwd: string;
  provider: AgentProvider | null;
  model: string | null;
  /** The source workspace's project key; `remote:` keys name a git remote. */
  projectKey: string | null;
  boundary: ContinueBoundary;
  context: string;
  /** Title of the chat history attachment the context came in. */
  contextTitle: string | null;
}

export type ContinueHostAvailability = "online" | "offline" | "outdated";

export interface ContinueHost {
  serverId: string;
  label: string;
  availability: ContinueHostAvailability;
}

export interface ContinueHostInput {
  serverId: string;
  label: string;
  isOnline: boolean;
  supportsKeyedCreate: boolean;
}

export interface ContinueProject {
  projectId: string;
  projectKey: string | null;
  label: string;
  rootPath: string;
  isGit: boolean;
}

export type ContinueProjectsLoad =
  | { status: "loading" }
  | { status: "loaded"; projects: ContinueProject[] };

export type ContinueWhere = "worktree" | "main";

export interface ContinueAgentChoice {
  provider: AgentProvider;
  model: string;
}

export type ContextTone = "ok" | "warn" | "over";

export type ContinueStartState =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "failed"; reason: string }
  | { kind: "unknown" };

/** One start, frozen: Check again resends it unchanged, so the destination dedupes it. */
export interface ContinueStartRequest {
  destinationServerId: string;
  options: CreateWorkspaceRequestOptions;
}

export interface ContinueFormState {
  source: ContinueSource;
  hosts: ContinueHost[];
  selectedServerId: string | null;
  projects: ContinueProjectsLoad;
  project: ContinueProject | null;
  where: ContinueWhere;
  agent: ContinueAgentChoice | null;
  context: string;
  contextTone: ContextTone;
  start: ContinueStartState;
  /** The request in flight or of unknown outcome; cleared by a definite failure. */
  pendingRequest: ContinueStartRequest | null;
  /** Bumped after a definite failure, so the next start may differ from the failed one. */
  attempt: number;
  /** Fields can't change while a start is in flight or its outcome is unknown. */
  locked: boolean;
  canStart: boolean;
}

export interface ContinueFormModel {
  getState: () => ContinueFormState;
  subscribe: (listener: () => void) => () => void;
  applyHosts: (hosts: readonly ContinueHostInput[]) => void;
  applyProjects: (serverId: string, load: ContinueProjectsLoad) => void;
  applyProviderSnapshot: (serverId: string, entries: readonly ProviderSnapshotEntry[]) => void;
  setHost: (serverId: string) => void;
  setProject: (projectId: string) => void;
  setWhere: (where: ContinueWhere) => void;
  setAgent: (choice: ContinueAgentChoice) => void;
  setContext: (text: string) => void;
  beginStart: () => void;
  holdRequest: (request: ContinueStartRequest) => void;
  failStart: (reason: string) => void;
  markOutcomeUnknown: () => void;
}

export interface ContinueFormSnapshot {
  source: ContinueSource;
  hosts: readonly ContinueHostInput[];
  rememberedServerId: string | null;
}

/** Move to another host… only makes sense with somewhere else to go. */
export function canForkOnAnotherHost(hostCount: number): boolean {
  return hostCount >= 2;
}

/**
 * Fork in a new workspace drafts on the source host. Picking another host there continues in the
 * sheet, which finds the project by remote, a model that host has, and carries the history images.
 * Once the chat history is removed from the draft it is a plain new workspace.
 */
export function resolveForkHostHandoff(input: {
  source: ContinueSource | null | undefined;
  pickedServerId: string;
  hasChatHistory: boolean;
}): ContinueSource | null {
  const { source } = input;
  if (!source || !input.hasChatHistory || input.pickedServerId === source.serverId) return null;
  return source;
}

/** Every host but the source, offline and too-old ones listed but not selectable. */
export function listDestinationHosts(
  hosts: readonly ContinueHostInput[],
  sourceServerId: string,
): ContinueHost[] {
  return hosts
    .filter((host) => host.serverId !== sourceServerId)
    .map((host) => ({
      serverId: host.serverId,
      label: host.label,
      availability: resolveAvailability(host),
    }));
}

function resolveAvailability(host: ContinueHostInput): ContinueHostAvailability {
  if (!host.isOnline) return "offline";
  return host.supportsKeyedCreate ? "online" : "outdated";
}

/** The host last picked from this source, else the first one that can take the agent. */
export function pickInitialHost(
  hosts: readonly ContinueHost[],
  rememberedServerId: string | null,
): string | null {
  const remembered = hosts.find((host) => host.serverId === rememberedServerId);
  if (remembered && remembered.availability === "online") return remembered.serverId;
  return hosts.find((host) => host.availability === "online")?.serverId ?? null;
}

/** The destination project with the source's git remote; nothing when there is no remote match. */
export function pickProject(
  projects: readonly ContinueProject[],
  sourceProjectKey: string | null,
): ContinueProject | null {
  if (!sourceProjectKey?.startsWith("remote:")) return null;
  return projects.find((project) => project.projectKey === sourceProjectKey) ?? null;
}

/**
 * The source's provider and model when the destination has them, else the source provider's
 * default model there, else the destination's first ready provider and its default model.
 * Mode is never chosen here: the destination applies its own default.
 */
export function pickAgent(
  source: { provider: AgentProvider | null; model: string | null },
  entries: readonly ProviderSnapshotEntry[],
): ContinueAgentChoice | null {
  const ready = entries.filter((entry) => entry.enabled && entry.status === "ready");
  const sameProvider = ready.find((entry) => entry.provider === source.provider);
  if (sameProvider) {
    const models = filterSelectableModels(sameProvider.models ?? null);
    const sameModel = findModelByReference(models, source.model ?? "");
    const model = sameModel?.id ?? resolveDefaultModelId(models);
    if (model) return { provider: sameProvider.provider, model };
  }
  for (const entry of ready) {
    const model = resolveDefaultModelId(filterSelectableModels(entry.models ?? null));
    if (model) return { provider: entry.provider, model };
  }
  return null;
}

export function measureContext(text: string): ContextTone {
  if (text.length > CONTEXT_CHAR_LIMIT) return "over";
  return text.length >= CONTEXT_WARN_FROM ? "warn" : "ok";
}

/**
 * The destination dedupes creates by this key, so a retry after a dropped connection finds the
 * agent the first try started. Same source agent, same fork boundary, same attempt: same key.
 */
export function deriveContinueRequestKey(input: {
  sourceServerId: string;
  agentId: string;
  boundary: ContinueBoundary;
  attempt: number;
}): string {
  const { boundary } = input;
  const boundaryToken = boundary.cursor
    ? `cursor:${boundary.cursor.epoch}.${boundary.cursor.seq}`
    : `message:${boundary.messageId ?? "end"}`;
  return [
    "continue-on-host",
    input.sourceServerId,
    input.agentId,
    boundaryToken,
    String(input.attempt),
  ].join(":");
}

function resolveCanStart(state: Omit<ContinueFormState, "canStart" | "locked">): boolean {
  const host = state.hosts.find((entry) => entry.serverId === state.selectedServerId);
  const hasTarget = host?.availability === "online" && state.project !== null;
  const hasContext = state.context.trim().length > 0 && state.contextTone !== "over";
  return hasTarget && state.agent !== null && hasContext && state.start.kind !== "starting";
}

export function openContinueForm(snapshot: ContinueFormSnapshot): ContinueFormModel {
  const listeners = new Set<() => void>();
  let agentPicked = false;
  let projectPicked = false;
  const hosts = listDestinationHosts(snapshot.hosts, snapshot.source.serverId);
  let state = derive({
    source: snapshot.source,
    hosts,
    selectedServerId: pickInitialHost(hosts, snapshot.rememberedServerId),
    projects: { status: "loading" },
    project: null,
    where: "worktree",
    agent: null,
    context: snapshot.source.context,
    contextTone: measureContext(snapshot.source.context),
    start: { kind: "idle" },
    pendingRequest: null,
    attempt: 0,
  });

  function derive(next: Omit<ContinueFormState, "canStart" | "locked">): ContinueFormState {
    const where = next.project && !next.project.isGit ? "main" : next.where;
    const resolved = { ...next, where };
    return {
      ...resolved,
      locked: next.start.kind === "starting" || next.start.kind === "unknown",
      canStart: resolveCanStart(resolved),
    };
  }

  function publish(patch: Partial<Omit<ContinueFormState, "canStart" | "locked">>): void {
    state = derive({ ...state, ...patch });
    for (const listener of listeners) listener();
  }

  function editable(): boolean {
    return !state.locked;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    applyHosts(inputs) {
      const nextHosts = listDestinationHosts(inputs, state.source.serverId);
      const selectedServerId =
        state.selectedServerId ?? pickInitialHost(nextHosts, snapshot.rememberedServerId);
      publish({ hosts: nextHosts, selectedServerId });
    },
    applyProjects(serverId, load) {
      if (serverId !== state.selectedServerId) return;
      const projects = load.status === "loaded" ? load.projects : [];
      const current = projects.find((project) => project.projectId === state.project?.projectId);
      const project = projectPicked
        ? (current ?? null)
        : (current ?? pickProject(projects, state.source.projectKey));
      publish({ projects: load, project });
    },
    applyProviderSnapshot(serverId, entries) {
      if (serverId !== state.selectedServerId || agentPicked) return;
      publish({ agent: pickAgent(state.source, entries) });
    },
    setHost(serverId) {
      if (!editable() || serverId === state.selectedServerId) return;
      agentPicked = false;
      projectPicked = false;
      publish({
        selectedServerId: serverId,
        projects: { status: "loading" },
        project: null,
        agent: null,
        start: { kind: "idle" },
        pendingRequest: null,
      });
    },
    setProject(projectId) {
      if (!editable() || state.projects.status !== "loaded") return;
      const project = state.projects.projects.find((entry) => entry.projectId === projectId);
      if (!project) return;
      projectPicked = true;
      publish({ project });
    },
    setWhere(where) {
      if (!editable()) return;
      publish({ where });
    },
    setAgent(choice) {
      if (!editable()) return;
      agentPicked = true;
      publish({ agent: choice });
    },
    setContext(text) {
      if (!editable()) return;
      publish({ context: text, contextTone: measureContext(text) });
    },
    beginStart() {
      publish({ start: { kind: "starting" } });
    },
    holdRequest(request) {
      publish({ pendingRequest: request });
    },
    failStart(reason) {
      publish({
        start: { kind: "failed", reason },
        pendingRequest: null,
        attempt: state.attempt + 1,
      });
    },
    markOutcomeUnknown() {
      publish({ start: { kind: "unknown" } });
    },
  };
}

/**
 * A fork hands over history only, so the new agent has nothing to act on. End the context with an
 * instruction line for the human to finish (decision A5 on PR #360).
 */
export function withContinuePrompt(history: string, prompt: string): string {
  return `${history.trimEnd()}\n\n${prompt} `;
}
