import { getParentAddressFromLabels } from "@getpaseo/protocol/agent-labels";
import { countedBackgroundWork } from "@getpaseo/protocol/agent-state-bucket";
import { i18n } from "@/i18n/i18next";
import type {
  PluginAgentSnapshot,
  PluginWorkspaceSnapshot,
  PluginProjectSnapshot,
} from "@getpaseo/plugin";
import type { ProjectCategory } from "@/projects/categories/model";
import { parseProjectKeyRemote } from "@/projects/project-key-remote";
import type { Agent, WorkspaceDescriptor, ProjectDescriptor } from "@/stores/session-store";
import { cloneAndFreeze } from "../freeze";

import { entityRefs } from "./refs";
import { deriveEffectiveWorkspaceStatus } from "@/workspace-status";

interface CachedWorkspace {
  language: string;
  snapshot: PluginWorkspaceSnapshot;
}
const workspaceSnapshots = new WeakMap<WorkspaceDescriptor, Map<string, CachedWorkspace>>();
const agentSnapshots = new WeakMap<Agent, Map<string, PluginAgentSnapshot>>();

function readCachedWorkspaceSnapshot(
  workspace: WorkspaceDescriptor,
  hostId: string,
  current: Pick<PluginWorkspaceSnapshot, "indicator" | "indicatorLabel" | "parentAgent">,
): PluginWorkspaceSnapshot | null {
  const cached = workspaceSnapshots.get(workspace)?.get(hostId);
  if (!cached || cached.language !== i18n.language) return null;
  const { snapshot } = cached;
  const matches =
    snapshot.indicator === current.indicator &&
    snapshot.indicatorLabel === current.indicatorLabel &&
    snapshot.parentAgent === current.parentAgent;
  return matches ? snapshot : null;
}

export function createPluginWorkspaceSnapshot(
  workspace: WorkspaceDescriptor,
  hostId: string,
  context: Omit<Parameters<typeof deriveEffectiveWorkspaceStatus>[0], "workspace" | "serverId"> & {
    parentAgent?: PluginWorkspaceSnapshot["parentAgent"];
  } = {},
): PluginWorkspaceSnapshot {
  const bucket = deriveEffectiveWorkspaceStatus({
    ...context,
    workspace,
    serverId: hostId,
  }).status;
  // FSH: the plugin contract has no "blocked"; plugins read it as waiting, labelled Blocked.
  const indicator = bucket === "blocked" ? "waiting" : bucket;
  const parentAgent = context.parentAgent ?? null;
  const cached = readCachedWorkspaceSnapshot(workspace, hostId, {
    indicator,
    indicatorLabel: i18n.t(indicatorLabelKeys[bucket]),
    parentAgent,
  });
  if (cached) return cached;
  const diffStat = workspace.diffStat ? Object.freeze({ ...workspace.diffStat }) : null;
  const snapshot = Object.freeze({
    ref: entityRefs.workspace(hostId, workspace.id),
    hostId,
    project: workspace.projectId ? entityRefs.project(hostId, workspace.projectId) : null,
    pinnedAt: workspace.pinnedAt ?? null,
    labels: Object.freeze([...(workspace.labels ?? [])]),
    background: workspace.background ?? false,
    branch: workspace.gitRuntime?.currentBranch ?? null,
    createdAt: serializeTimestamp(workspace.createdAt),
    lastPromptAt: serializeTimestamp(workspace.lastUserMessageAt),
    parentAgent,
    parentWorkspace: workspace.parentWorkspaceId
      ? entityRefs.workspace(hostId, workspace.parentWorkspaceId)
      : null,
    indicator,
    indicatorLabel: i18n.t(indicatorLabelKeys[bucket]),
    id: workspace.id,
    projectId: workspace.projectId,
    projectDisplayName: workspace.projectDisplayName,
    projectRootPath: workspace.projectRootPath,
    directory: workspace.workspaceDirectory,
    projectKind: workspace.projectKind,
    kind: workspace.workspaceKind,
    name: workspace.name,
    title: workspace.title ?? null,
    status: workspace.status,
    statusEnteredAt: serializeTimestamp(workspace.statusEnteredAt),
    archivingAt: workspace.archivingAt,
    snoozedAt: workspace.snoozedAt ?? null,
    snoozedUntil: workspace.snoozedUntil ?? null,
    diffStat,
    metadata: cloneAndFreeze(workspace.metadata ?? {}),
  });
  const byHost = workspaceSnapshots.get(workspace) ?? new Map<string, CachedWorkspace>();
  byHost.set(hostId, { language: i18n.language, snapshot });
  workspaceSnapshots.set(workspace, byHost);
  return snapshot;
}

export function createPluginAgentSnapshot(agent: Agent, workspaceId: string): PluginAgentSnapshot {
  const cached = agentSnapshots.get(agent)?.get(workspaceId);
  if (cached) return cached;
  const parent = getParentAddressFromLabels(agent.labels, agent.serverId);
  const snapshot = Object.freeze({
    ref: entityRefs.agent(agent.serverId, agent.id),
    hostId: agent.serverId,
    workspace: entityRefs.workspace(agent.serverId, workspaceId),
    parentAgent: parent ? entityRefs.agent(parent.serverId, parent.agentId) : null,
    id: agent.id,
    workspaceId,
    provider: agent.provider,
    status: agent.status,
    backgroundWork: Object.freeze({ count: countedBackgroundWork(agent.backgroundWork) }),
    background: agent.background ?? false,
    createdAt: agent.createdAt.toISOString(),
    updatedAt: agent.updatedAt.toISOString(),
    lastActivityAt: agent.lastActivityAt.toISOString(),
    title: agent.title,
    cwd: agent.cwd,
    model: agent.model,
    currentModeId: agent.currentModeId,
    thinkingOptionId: agent.thinkingOptionId ?? null,
    requiresAttention: agent.requiresAttention ?? false,
    attentionReason: agent.attentionReason ?? null,
    parentAgentId: agent.parentAgentId,
    labels: Object.freeze({ ...agent.labels }),
    metadata: cloneAndFreeze(agent.metadata ?? {}),
  });
  const byWorkspace = agentSnapshots.get(agent) ?? new Map<string, PluginAgentSnapshot>();
  byWorkspace.set(workspaceId, snapshot);
  agentSnapshots.set(agent, byWorkspace);
  return snapshot;
}

const indicatorLabelKeys = {
  needs_input: "sidebar.statusBucket.needsInput",
  failed: "sidebar.statusBucket.failed",
  running: "sidebar.statusBucket.working",
  waiting: "sidebar.statusBucket.waiting",
  attention: "sidebar.statusBucket.readyToReview",
  done: "sidebar.statusBucket.done",
  blocked: "sidebar.statusBucket.blocked",
} as const;
interface CachedProject {
  category: ProjectCategory | null;
  snapshot: PluginProjectSnapshot;
}
const projectSnapshots = new WeakMap<ProjectDescriptor, Map<string, CachedProject>>();

/** `category` is the store's own object, so an unchanged category keeps the snapshot. */
export function createPluginProjectSnapshot(
  project: ProjectDescriptor,
  hostId: string,
  category: ProjectCategory | null,
): PluginProjectSnapshot {
  const cached = projectSnapshots.get(project)?.get(hostId);
  if (cached && cached.category === category) return cached.snapshot;
  const snapshot = Object.freeze({
    ref: entityRefs.project(hostId, project.projectId),
    hostId,
    displayName: project.projectCustomName ?? project.projectDisplayName,
    rootPath: project.projectRootPath,
    kind: project.projectKind,
    iconRevision: project.projectCustomIconRevision ?? project.projectIconRevision ?? null,
    category: category ? Object.freeze({ id: category.id, name: category.name }) : null,
    remote: freezeRemote(parseProjectKeyRemote(project.projectKey)),
  });
  const byHost = projectSnapshots.get(project) ?? new Map<string, CachedProject>();
  byHost.set(hostId, { category, snapshot });
  projectSnapshots.set(project, byHost);
  return snapshot;
}

function freezeRemote(remote: ReturnType<typeof parseProjectKeyRemote>) {
  return remote ? Object.freeze({ host: remote.host, path: remote.path }) : null;
}

function serializeTimestamp(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}
