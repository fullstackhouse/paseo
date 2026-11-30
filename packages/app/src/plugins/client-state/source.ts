import { i18n } from "@/i18n/i18next";
import type { PluginClientSnapshot, PluginClientStateSource } from "@getpaseo/plugin/client/host";
import type { PluginProjectCategoriesSnapshot, PluginTerminalSnapshot } from "@getpaseo/plugin";
import { projectCategoryOf, resolveProjectCategorySelection } from "@/projects/categories/model";
import { useProjectCategoriesStore } from "@/projects/categories/store";
import { resolveProjectViewKeys } from "@/projects/workspace-structure";
import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useSessionStore, type SessionState } from "@/stores/session-store";
import { normalizeWorkspaceOpaqueId } from "@/utils/workspace-identity";
import { connectedPluginHosts } from "./connected-hosts";
import { pluginTerminals } from "./terminals";
import { entityRefs } from "./refs";
import {
  createPluginAgentSnapshot,
  createPluginProjectSnapshot,
  createPluginWorkspaceSnapshot,
} from "./snapshots";

export interface PluginConnectedHostsSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): readonly string[];
}

export interface PluginTerminalsSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): readonly PluginTerminalSnapshot[];
  getErrors?(): ReadonlyMap<string, Error>;
}

const emptyTerminals: readonly PluginTerminalSnapshot[] = Object.freeze([]);
const listeners = new Set<() => void>();
let releaseStores: (() => void) | null = null;

// Every plugin host shares one subscription to each app store.
function subscribeStores(listener: () => void): () => void {
  if (!releaseStores) {
    const notify = () => {
      for (const subscriber of listeners) subscriber();
    };
    i18n.on("languageChanged", notify);
    const releaseSession = useSessionStore.subscribe((state) => {
      for (const hostId of hostProjections.keys()) {
        if (!state.sessions[hostId]) hostProjections.delete(hostId);
      }
      notify();
    });
    const releaseCreate = useCreateFlowStore.subscribe(notify);
    const releaseCategories = useProjectCategoriesStore.subscribe(notify);
    releaseStores = () => {
      i18n.off("languageChanged", notify);
      releaseSession();
      releaseCreate();
      releaseCategories();
    };
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && releaseStores) {
      releaseStores();
      releaseStores = null;
      hostProjections.clear();
      viewKeysCache = null;
    }
  };
}

interface HostProjection {
  language: string;
  workspaces: SessionState["workspaces"];
  agents: SessionState["agents"];
  projects: SessionState["projects"];
  activity: SessionState["workspaceAgentActivity"];
  pending: ReturnType<typeof useCreateFlowStore.getState>["pendingByDraftId"];
  viewKeys: ReadonlyMap<string, string> | undefined;
  categories: CategoryAssignments;
  snapshot: Omit<PluginClientSnapshot, "terminals">;
  workspaceById: Map<string, PluginClientSnapshot["workspaces"][number]>;
  agentById: Map<string, PluginClientSnapshot["agents"][number]>;
  projectById: Map<string, PluginClientSnapshot["projects"][number]>;
}
const hostProjections = new Map<string, HostProjection>();

type CategoryAssignments = Pick<
  ReturnType<typeof useProjectCategoriesStore.getState>,
  "categories" | "assignments"
>;

let viewKeysCache: {
  projects: readonly SessionState["projects"][];
  byHost: Map<string, Map<string, string>>;
} | null = null;

/**
 * Categories are stored by sidebar view key, which can depend on every host's projects, so the
 * keys are resolved across all sessions the way the sidebar resolves them.
 */
function projectViewKeys(hostId: string): ReadonlyMap<string, string> | undefined {
  const sessions = Object.entries(useSessionStore.getState().sessions).map(
    ([serverId, session]) => ({ serverId, projects: session.projects }),
  );
  const projects = sessions.map((session) => session.projects);
  if (!viewKeysCache || !sameSequence(viewKeysCache.projects, projects)) {
    viewKeysCache = {
      projects,
      byHost: resolveProjectViewKeys(
        sessions.map(({ serverId, projects: map }) => ({ serverId, projects: map.values() })),
      ),
    };
  }
  return viewKeysCache.byHost.get(hostId);
}

let categoriesSnapshot: {
  source: ReturnType<typeof useProjectCategoriesStore.getState>["categories"];
  snapshot: PluginProjectCategoriesSnapshot;
} | null = null;

function readProjectCategories(): PluginProjectCategoriesSnapshot {
  const state = useProjectCategoriesStore.getState();
  const selection = resolveProjectCategorySelection(state);
  if (
    categoriesSnapshot?.source === state.categories &&
    categoriesSnapshot.snapshot.selection === selection
  )
    return categoriesSnapshot.snapshot;
  const snapshot = Object.freeze({
    categories: Object.freeze(
      state.categories.map((category) => Object.freeze({ id: category.id, name: category.name })),
    ),
    selection,
  });
  categoriesSnapshot = { source: state.categories, snapshot };
  return snapshot;
}

function projectHost(hostId: string): HostProjection | null {
  const session = useSessionStore.getState().sessions[hostId];
  if (!session) {
    hostProjections.delete(hostId);
    return null;
  }
  const pending = useCreateFlowStore.getState().pendingByDraftId;
  const viewKeys = projectViewKeys(hostId);
  const categoriesState = useProjectCategoriesStore.getState();
  const previous = hostProjections.get(hostId);
  const unchanged =
    previous &&
    previous.language === i18n.language &&
    previous.workspaces === session.workspaces &&
    previous.agents === session.agents &&
    previous.projects === session.projects &&
    previous.activity === session.workspaceAgentActivity &&
    previous.pending === pending &&
    previous.viewKeys === viewKeys &&
    previous.categories.categories === categoriesState.categories &&
    previous.categories.assignments === categoriesState.assignments;
  if (unchanged) return previous;
  const workspaces = Array.from(session.workspaces.values(), (workspace) => {
    const activity = session.workspaceAgentActivity.get(workspace.id);
    const root = activity ? session.agents.get(activity.agentId) : undefined;
    return createPluginWorkspaceSnapshot(workspace, hostId, {
      pendingCreateAttempts: pending,
      workspaceAgentActivity: session.workspaceAgentActivity,
      parentAgent: root ? createPluginAgentSnapshot(root, workspace.id).parentAgent : null,
    });
  });
  const agents: PluginClientSnapshot["agents"][number][] = [];
  for (const agent of session.agents.values()) {
    const workspaceId = normalizeWorkspaceOpaqueId(agent.workspaceId);
    if (!workspaceId || agent.archivedAt) continue;
    agents.push(createPluginAgentSnapshot(agent, workspaceId));
  }
  const projects = Array.from(session.projects.values(), (project) => {
    const viewKey = viewKeys?.get(project.projectId);
    const category = viewKey ? projectCategoryOf(categoriesState, viewKey) : null;
    return createPluginProjectSnapshot(project, hostId, category);
  });
  const projection: HostProjection = {
    language: i18n.language,
    workspaces: session.workspaces,
    agents: session.agents,
    projects: session.projects,
    activity: session.workspaceAgentActivity,
    pending,
    viewKeys,
    categories: {
      categories: categoriesState.categories,
      assignments: categoriesState.assignments,
    },
    snapshot: {
      workspaces: Object.freeze(workspaces),
      agents: Object.freeze(agents),
      projects: Object.freeze(projects),
    },
    workspaceById: new Map(workspaces.map((workspace) => [workspace.id, workspace])),
    agentById: new Map(agents.map((agent) => [agent.id, agent])),
    projectById: new Map(projects.map((project) => [project.ref.id, project])),
  };
  hostProjections.set(hostId, projection);
  return projection;
}

function sameSequence<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** A host scope only resolves legacy string ids. Ref lookups and collections span hosts. */
export function createPluginClientStateSource(
  serverId?: string,
  options: { hosts?: PluginConnectedHostsSource; terminals?: PluginTerminalsSource } = {},
): PluginClientStateSource {
  const terminals = options.terminals ?? pluginTerminals;
  const hosts = options.hosts ?? connectedPluginHosts;
  const subscribers = new Set<() => void>();
  const terminalSubscribers = new Set<() => void>();
  let releaseTerminals: (() => void) | null = null;
  let release: (() => void) | null = null;
  let previousProjections: readonly HostProjection[] = [];
  let previousTerminals = emptyTerminals;
  let previousTerminalErrors: ReadonlyMap<string, Error> | undefined;
  let snapshot: PluginClientSnapshot = {
    workspaces: [],
    agents: [],
    projects: [],
    terminals: emptyTerminals,
  };
  function getSnapshot(): PluginClientSnapshot {
    const ids = hosts.getSnapshot();
    const projections: HostProjection[] = [];
    for (const id of ids) {
      const projection = projectHost(id);
      if (projection) projections.push(projection);
    }
    const terminalSnapshots = terminals.getSnapshot();
    const terminalErrors = terminals.getErrors?.();
    if (
      sameSequence(previousProjections, projections) &&
      previousTerminals === terminalSnapshots &&
      previousTerminalErrors === terminalErrors
    )
      return snapshot;
    previousProjections = projections;
    previousTerminals = terminalSnapshots;
    previousTerminalErrors = terminalErrors;
    snapshot = Object.freeze({
      workspaces: Object.freeze(projections.flatMap((host) => host.snapshot.workspaces)),
      agents: Object.freeze(projections.flatMap((host) => host.snapshot.agents)),
      projects: Object.freeze(projections.flatMap((host) => host.snapshot.projects)),
      terminals: terminalSnapshots,
      terminalErrors,
    });
    return snapshot;
  }
  return {
    subscribe(listener, subscriptionOptions) {
      subscribers.add(listener);
      if (subscriptionOptions?.terminals) {
        terminalSubscribers.add(listener);
        releaseTerminals ??= terminals.subscribe(() => {
          for (const subscriber of terminalSubscribers) subscriber();
        });
      }
      if (!release) {
        const notify = () => {
          for (const subscriber of subscribers) subscriber();
        };
        const releaseStore = subscribeStores(notify);
        const releaseHosts = hosts.subscribe(notify);
        release = () => {
          releaseStore();
          releaseHosts();
        };
      }
      return () => {
        subscribers.delete(listener);
        terminalSubscribers.delete(listener);
        if (terminalSubscribers.size === 0 && releaseTerminals) {
          releaseTerminals();
          releaseTerminals = null;
        }
        if (subscribers.size === 0 && release) {
          release();
          release = null;
          previousProjections = [];
          previousTerminals = emptyTerminals;
          previousTerminalErrors = undefined;
          snapshot = { workspaces: [], agents: [], projects: [], terminals: emptyTerminals };
        }
      };
    },
    getSnapshot,
    getWorkspace(reference) {
      const ref =
        typeof reference === "string" && serverId
          ? entityRefs.workspace(serverId, reference)
          : reference;
      if (typeof ref === "string") return null;
      return projectHost(ref.hostId)?.workspaceById.get(ref.id) ?? null;
    },
    getAgent(reference) {
      const ref =
        typeof reference === "string" && serverId
          ? entityRefs.agent(serverId, reference)
          : reference;
      if (typeof ref === "string") return null;
      const projected = projectHost(ref.hostId)?.agentById.get(ref.id);
      if (projected) return projected;
      const session = useSessionStore.getState().sessions[ref.hostId];
      const detail = session?.agents.get(ref.id) ?? session?.agentDetails.get(ref.id);
      const workspaceId = normalizeWorkspaceOpaqueId(detail?.workspaceId);
      return detail && workspaceId ? createPluginAgentSnapshot(detail, workspaceId) : null;
    },
    getProject: (ref) => projectHost(ref.hostId)?.projectById.get(ref.id) ?? null,
    getProjectCategories: readProjectCategories,
    getTerminal(ref) {
      const error = terminals.getErrors?.().get(ref.hostId);
      if (error) throw error;
      return terminals.getSnapshot().find((terminal) => terminal.ref === ref) ?? null;
    },
  };
}
