import { formatSystemNotificationPrompt } from "../agent/agent-messages/index.js";
import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { Logger } from "pino";
import type { AgentManager, WaitForAgentResult } from "../agent/agent-manager.js";
import type { AgentSessionConfig } from "../agent/agent-sdk-types.js";
import type { AgentStorage } from "../agent/agent-storage.js";
import { curateAgentActivity } from "../agent/activity-curator.js";
import { ensureAgentLoaded } from "../agent/agent-loading.js";
import { startAgentRun, type AgentRunController } from "../agent/agent-prompt.js";
import { resolveCreateAgentTitles } from "../agent/create-agent-title.js";
import { type BoundCreateAgentCommand, formatProviderModel } from "../agent/create-agent/create.js";
import type { PersistedWorkspaceRecord } from "../workspace-registry.js";
import type { CreatePaseoWorktreeWorkflowResult } from "../worktree-session.js";
import { LiveScheduleRuns } from "./live-runs.js";
import { InvalidScheduleIdError, ScheduleStore } from "./store.js";

export { InvalidScheduleIdError };
import { computeNextRunAt, validateScheduleCadence } from "./cron.js";
import {
  leaveProfile,
  patchLeavesProfile,
  resolveProfileConfig,
  resolveProfileTarget,
  showProfileConfig,
  withCurrentProfile,
} from "./profile-config.js";
import { foldFeatureValues } from "../agent/option-controls.js";
import type { AgentPermissionRequest } from "@getpaseo/protocol/agent-types";
import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import type {
  CreateScheduleInput,
  ScheduleExecutionResult,
  ScheduleRun,
  ScheduleRunAttentionInput,
  ScheduleTarget,
  StoredSchedule,
  UpdateScheduleInput,
  UpdateScheduleNewAgentConfig,
} from "@getpaseo/protocol/schedule/types";
import type { FirstAgentContext } from "@getpaseo/protocol/messages";

const SCHEDULE_TICK_INTERVAL_MS = 1000;
/**
 * How long an agent must have nothing left to wait on before its run ends. Finished work leaves the
 * agent's list a moment before the message that wakes the agent is queued.
 */
const WORK_END_GRACE_MS = 5_000;
/** A run stops waiting on work that started no turn for this long, such as a dev server. */
const BACKGROUND_WORK_LIMIT_MS = 24 * 60 * 60 * 1000;
const INTERRUPTED_RUN_MESSAGE = "Daemon restarted before the scheduled run completed";

// A run failed because its target no longer exists: the agent was deleted or
// archived, or a new-agent cwd was removed. These are permanent, so the schedule
// is completed instead of retried until it burns down to its expiry.
export class ScheduleTargetGoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleTargetGoneError";
  }
}

// The run's agent was archived by the time its turn settled, as when you archive its workspace
// mid-run, so its failure needs nothing from you.
class ScheduleRunArchivedError extends Error {
  constructor() {
    super("Archived before the scheduled run finished");
    this.name = "ScheduleRunArchivedError";
  }
}

// Shutdown closed the run's agent, which restart recovery resumes, so the run stays running for the
// next start to follow.
class ScheduleRunHeldError extends Error {
  constructor() {
    super("Held for restart recovery");
    this.name = "ScheduleRunHeldError";
  }
}

export class ScheduleNotFoundError extends Error {
  constructor(id: string) {
    super(`Schedule not found: ${id}`);
    this.name = "ScheduleNotFoundError";
  }
}

export class ScheduleStateConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleStateConflictError";
  }
}

function advanceNextRunAtPast(
  cadence: StoredSchedule["cadence"],
  nextRunAt: Date,
  now: Date,
): Date {
  let next = nextRunAt;
  while (next.getTime() <= now.getTime()) {
    next = computeNextRunAt(cadence, next);
  }
  return next;
}

function nextRunAfterSlot(
  schedule: StoredSchedule,
  scheduledFor: string | undefined,
  now: Date,
): string | null {
  // A final slot has no successor until its run limit is raised or cleared.
  let next: Date;
  if (schedule.nextRunAt) {
    next = new Date(schedule.nextRunAt);
  } else if (scheduledFor) {
    next = computeNextRunAt(schedule.cadence, new Date(scheduledFor));
  } else {
    return null;
  }
  return advanceNextRunAtPast(schedule.cadence, next, now).toISOString();
}

/** Trims a name or description; an empty one is none. */
function trimOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * A run that failed before its agent started has no workspace to archive, so the schedule's next
 * run resolves its attention. Runs with an agent keep theirs until you archive the workspace.
 */
function resolveAgentlessAttention(runs: ScheduleRun[], nowIso: string): ScheduleRun[] {
  return runs.map((run) =>
    run.agentId === null && run.attention && run.attention.resolvedAt === null
      ? { ...run, attention: { ...run.attention, resolvedAt: nowIso } }
      : run,
  );
}

function buildScheduleFireBody(schedule: StoredSchedule, runId: string): string {
  const heading = schedule.name
    ? `Schedule "${schedule.name}" fired (id=${schedule.id}, run=${runId}).`
    : `Schedule fired (id=${schedule.id}, run=${runId}).`;
  return `${heading}\n${schedule.prompt}`;
}

function normalizePrompt(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new Error("Schedule prompt is required");
  }
  return trimmed;
}

function applyNewAgentConfig(
  target: Extract<ScheduleTarget, { type: "new-agent" }>,
  patch: UpdateScheduleNewAgentConfig,
): Extract<ScheduleTarget, { type: "new-agent" }> {
  const leavesProfile =
    Boolean(target.config.profileId) &&
    (patch.profileId === null || patchLeavesProfile(target.config, patch));
  const config = leavesProfile ? leaveProfile(target.config, patch) : { ...target.config };
  if (patch.profileId) {
    config.profileId = patch.profileId;
  }
  if (patch.provider !== undefined) {
    const trimmed = patch.provider.trim();
    if (!trimmed) {
      throw new Error("provider cannot be empty");
    }
    config.provider = trimmed;
  }
  if (patch.cwd !== undefined) {
    const trimmed = patch.cwd.trim();
    if (!trimmed) {
      throw new Error("cwd cannot be empty");
    }
    config.cwd = trimmed;
  }
  if (patch.model !== undefined) {
    const trimmed = patch.model?.trim();
    if (trimmed) {
      config.model = trimmed;
    } else {
      delete config.model;
    }
  }
  if (patch.modeId !== undefined) {
    const trimmed = patch.modeId?.trim();
    if (trimmed) {
      config.modeId = trimmed;
    } else {
      delete config.modeId;
    }
  }
  if (patch.thinkingOptionId !== undefined) {
    const trimmed = patch.thinkingOptionId?.trim();
    if (trimmed) {
      config.thinkingOptionId = trimmed;
    } else {
      delete config.thinkingOptionId;
    }
  }
  if (patch.archiveOnFinish !== undefined) {
    config.archiveOnFinish = patch.archiveOnFinish;
  }
  if (patch.isolation !== undefined) {
    config.isolation = patch.isolation;
  }
  return { ...target, config };
}

function normalizeMaxRuns(value: number | null | undefined): number | null {
  if (value == null) {
    return null;
  }
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error("maxRuns must be a positive integer");
  }
  return value;
}

function countCompletedRuns(schedule: StoredSchedule): number {
  return schedule.runs.filter((run) => run.status !== "running").length;
}

function shouldArchiveScheduleRunWorkspace(input: {
  agentId: string | null;
  archiveOnFinish?: boolean;
}): boolean {
  return input.agentId === null || (input.archiveOnFinish ?? true);
}

function shouldCompleteSchedule(schedule: StoredSchedule, now: Date): boolean {
  if (schedule.expiresAt && new Date(schedule.expiresAt).getTime() <= now.getTime()) {
    return true;
  }
  if (schedule.maxRuns == null) {
    return false;
  }
  return countCompletedRuns(schedule) >= schedule.maxRuns;
}

function requireSchedule(schedule: StoredSchedule | null, id: string): StoredSchedule {
  if (!schedule) {
    throw new ScheduleNotFoundError(id);
  }
  return schedule;
}

function completeSchedule(schedule: StoredSchedule, now: Date): StoredSchedule {
  return {
    ...schedule,
    status: "completed",
    nextRunAt: null,
    pausedAt: null,
    updatedAt: now.toISOString(),
  };
}

function hasOpenAttention(schedule: StoredSchedule): boolean {
  return schedule.runs.some((run) => run.attention?.resolvedAt === null);
}

/**
 * Ends a heartbeat whose agent is archived or gone. That deals with whatever its runs needed from
 * you, so their attention resolves too, also on a heartbeat that had already completed (maxRuns,
 * expiresAt, or an older daemon). Returns the schedule itself when there is nothing to change.
 */
function completeForGoneAgent(schedule: StoredSchedule, now: Date): StoredSchedule {
  const alreadyCompleted = schedule.status === "completed";
  if (alreadyCompleted && !hasOpenAttention(schedule)) {
    return schedule;
  }
  const nowIso = now.toISOString();
  const resolved: StoredSchedule = {
    ...schedule,
    updatedAt: nowIso,
    runs: schedule.runs.map((run) =>
      run.attention && run.attention.resolvedAt === null
        ? { ...run, attention: { ...run.attention, resolvedAt: nowIso } }
        : run,
    ),
  };
  return alreadyCompleted ? resolved : completeSchedule(resolved, now);
}

function mergeScheduleCadenceTimezone(
  current: StoredSchedule["cadence"],
  next: StoredSchedule["cadence"],
): StoredSchedule["cadence"] {
  if (
    current.type === "cron" &&
    next.type === "cron" &&
    next.timezone === undefined &&
    current.timezone !== undefined
  ) {
    return {
      ...next,
      timezone: current.timezone,
    };
  }
  return next;
}

// A repeated create that omits Archive on finish keeps the value saved on the
// schedule, so re-registering it does not undo a choice made in the app.
function mergeArchiveOnFinish(current: ScheduleTarget, next: ScheduleTarget): ScheduleTarget {
  if (
    current.type === "new-agent" &&
    next.type === "new-agent" &&
    next.config.archiveOnFinish === undefined &&
    current.config.archiveOnFinish !== undefined
  ) {
    return {
      ...next,
      config: { ...next.config, archiveOnFinish: current.config.archiveOnFinish },
    };
  }
  return next;
}

function buildRunOutput(params: {
  output: string | null;
  timelineText: string;
  finalText: string;
}): string | null {
  if (params.output && params.output.trim().length > 0) {
    return params.output;
  }
  if (params.finalText.trim().length > 0) {
    return params.finalText.trim();
  }
  if (params.timelineText.trim().length > 0) {
    return params.timelineText.trim();
  }
  return null;
}

type ScheduleAgentManager = Pick<
  AgentRunController,
  | "getAgent"
  | "reloadAgentSession"
  | "reloadStalePluginSession"
  | "tryRunOutOfBand"
  | "hasInFlightRun"
  | "replaceAgentRun"
  | "steerOrReplaceActiveTurn"
  | "streamAgent"
> &
  Pick<
    AgentManager,
    | "createAgentFromRecord"
    | "getRegisteredProviderIds"
    | "hasActiveWork"
    | "isWaitingForPermission"
    | "onStop"
    | "resumeAgentFromPersistence"
    | "runAgent"
    | "subscribe"
    | "waitForAgentEvent"
    | "waitForAgentClose"
    | "setDaemonBackgroundWork"
    | "removeDaemonBackgroundWork"
  >;

/** What a finished run looks like before its attention is decided. */
export interface ScheduleRunFinishInput {
  schedule: StoredSchedule;
  runId: string;
  agentId: string;
  workspaceId: string | null;
  attention: ScheduleRunAttentionInput | null;
}

function describePermissionAttention(
  permission: AgentPermissionRequest,
): ScheduleRunAttentionInput {
  const label = permission.title?.trim() || permission.name;
  return { reason: "permission", message: `Waiting for permission: ${label}` };
}

type NewAgentConfig = Extract<ScheduleTarget, { type: "new-agent" }>["config"];

/** A run cut off by a daemon restart whose agent restart recovery resumes. */
interface ResumedRun {
  runId: string;
  agentId: string;
  workspaceId: string;
  config: NewAgentConfig;
}

/** A run's workspace and agent, each set once it exists. */
interface RunResources {
  workspaceId: string | null;
  agentId: string | null;
}

/** What a run's agent did in the turn the run waited on. */
interface RunTurn {
  waitResult: WaitForAgentResult;
  canceled: boolean;
  timelineText: string;
  finalText: string;
}

interface ScheduleWorkspaceCreateInput {
  cwd: string;
  firstAgentContext: FirstAgentContext;
  /** Hidden from the sidebar until the run needs you. */
  background: boolean;
}

export interface ScheduleServiceOptions {
  paseoHome: string;
  logger: Logger;
  agentManager: ScheduleAgentManager;
  agentStorage: AgentStorage;
  createAgent: BoundCreateAgentCommand;
  /** This host's agent profiles as they are now; each run reads them again. */
  getAgentProfiles: () => readonly AgentProfile[];
  createDirectoryWorkspace: (
    input: ScheduleWorkspaceCreateInput,
  ) => Promise<PersistedWorkspaceRecord>;
  createPaseoWorktreeWorkspace: (
    input: ScheduleWorkspaceCreateInput,
  ) => Promise<CreatePaseoWorktreeWorkflowResult>;
  archiveWorkspace: (workspaceId: string) => Promise<void>;
  /** Moves a run's background workspace into the sidebar. */
  revealWorkspace: (workspaceId: string) => Promise<void>;
  /** Settles once restart recovery sent this agent's resume prompt, or gave up on it. */
  waitForResume: (agentId: string, signal: AbortSignal) => Promise<void>;
  /**
   * Whether restart recovery resumes this agent: at startup, one it chose; at shutdown, one it
   * marked for the next start.
   */
  willResume: (agentId: string) => boolean;
  /**
   * Lets plugins decide that a run needs a human (e.g. it left open asks). Runs each time the
   * run's agent ends a turn, until one is flagged or nothing the agent started is still working;
   * returns the attention to record, or null for none.
   */
  resolveRunAttention?: (
    input: ScheduleRunFinishInput,
  ) => Promise<ScheduleRunAttentionInput | null>;
  now?: () => Date;
  workEndGraceMs?: number;
  runner?: (schedule: StoredSchedule, runId: string) => Promise<ScheduleExecutionResult>;
}

function createDispatchReadiness() {
  let resolve!: () => void;
  const promise = new Promise<void>((ready) => {
    resolve = ready;
  });
  return { promise, resolve };
}

export class ScheduleService {
  private readonly store: ScheduleStore;
  private readonly logger: Logger;
  private readonly agentManager: ScheduleAgentManager;
  private readonly agentStorage: AgentStorage;
  private readonly createAgent: BoundCreateAgentCommand;
  private readonly getAgentProfiles: () => readonly AgentProfile[];
  private readonly createDirectoryWorkspace: (
    input: ScheduleWorkspaceCreateInput,
  ) => Promise<PersistedWorkspaceRecord>;
  private readonly createPaseoWorktreeWorkspace: (
    input: ScheduleWorkspaceCreateInput,
  ) => Promise<CreatePaseoWorktreeWorkflowResult>;
  private readonly archiveWorkspace: (workspaceId: string) => Promise<void>;
  private readonly revealWorkspace: (workspaceId: string) => Promise<void>;
  private readonly waitForResume: (agentId: string, signal: AbortSignal) => Promise<void>;
  private readonly willResume: (agentId: string) => boolean;
  private readonly resolveRunAttentionHook: (
    input: ScheduleRunFinishInput,
  ) => Promise<ScheduleRunAttentionInput | null>;
  private readonly now: () => Date;
  private readonly runner: (
    schedule: StoredSchedule,
    runId: string,
  ) => Promise<ScheduleExecutionResult>;
  private readonly liveRuns: LiveScheduleRuns;
  private readonly workEndGraceMs: number;
  /** Agents of live runs that ended a turn and wait on work they started. */
  private readonly agentsAwaitingWork = new Set<string>();
  private shuttingDown = false;
  /** Lets go of a run's caller once the run waits on a prompt or on background work; the run goes on in the background. */
  private readonly releaseCallers = new Map<string, () => void>();
  private readonly heartbeatStops = new Map<string, () => Promise<void>>();
  private recovering = false;
  private recovery: Promise<void> | null = null;
  private dispatchReady: ReturnType<typeof createDispatchReadiness> | null =
    createDispatchReadiness();
  /** Agents whose runs a shutdown leaves running, for restart recovery to resume next start. */
  private readonly heldAgents = new Set<string>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: ScheduleServiceOptions) {
    this.logger = options.logger.child({ module: "schedule-service" });
    this.agentManager = options.agentManager;
    // Work that never ends, such as a dev server left running, can't stop the schedule either.
    this.liveRuns = new LiveScheduleRuns(
      (agentId) =>
        this.agentManager.isWaitingForPermission(agentId) || this.agentsAwaitingWork.has(agentId),
    );
    this.workEndGraceMs = options.workEndGraceMs ?? WORK_END_GRACE_MS;
    this.store = new ScheduleStore(
      join(options.paseoHome, "schedules"),
      this.logger,
      (schedule, change) => this.syncHeartbeat(schedule, change),
    );
    this.agentStorage = options.agentStorage;
    this.createAgent = options.createAgent;
    this.getAgentProfiles = options.getAgentProfiles;
    this.createDirectoryWorkspace = options.createDirectoryWorkspace;
    this.createPaseoWorktreeWorkspace = options.createPaseoWorktreeWorkspace;
    this.archiveWorkspace = options.archiveWorkspace;
    this.revealWorkspace = options.revealWorkspace;
    this.waitForResume = options.waitForResume;
    this.willResume = options.willResume;
    this.resolveRunAttentionHook =
      options.resolveRunAttention ?? (async (input) => input.attention);
    this.now = options.now ?? (() => new Date());
    this.runner = options.runner ?? ((schedule, runId) => this.executeSchedule(schedule, runId));
  }

  recover(): Promise<void> {
    const ready = (this.dispatchReady ??= createDispatchReadiness());
    return (this.recovery ??= this.recoverSchedules().catch((error) => {
      if (this.dispatchReady === ready) {
        this.recovery = null;
        this.dispatchReady = null;
        ready.resolve();
      }
      throw error;
    }));
  }

  private async recoverSchedules(): Promise<void> {
    this.recovering = true;
    try {
      await this.recoverInterruptedRuns();
      await this.sweepOrphanedSchedules();
    } finally {
      this.recovering = false;
    }
    for (const schedule of await this.store.list()) {
      this.syncHeartbeat(schedule, "write");
    }
  }

  async start(): Promise<void> {
    const recovery = this.recover();
    await recovery;
    if (this.tickTimer || this.recovery !== recovery) {
      return;
    }
    const timer = setInterval(() => {
      void this.tick().catch((error) => {
        this.logger.error({ err: error }, "Failed to process schedule tick");
      });
    }, SCHEDULE_TICK_INTERVAL_MS);
    (timer as unknown as { unref?: () => void }).unref?.();
    this.tickTimer = timer;
    this.dispatchReady?.resolve();
  }

  /**
   * Call after restart recovery marked the agents it resumes, and before the agents close. Closing
   * an agent ends its run's turn; a run whose agent will resume stays running, with its workspace,
   * and the next start follows it. Other runs end as before.
   */
  prepareForShutdown(): void {
    this.shuttingDown = true;
    for (const agentId of this.liveRuns.agentIds()) {
      if (this.willResume(agentId)) this.heldAgents.add(agentId);
    }
  }

  private isHeld(agentId: string | null): boolean {
    return agentId !== null && this.heldAgents.has(agentId);
  }

  async stop(): Promise<void> {
    this.recovery = null;
    this.dispatchReady?.resolve();
    this.dispatchReady = null;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  async create(input: CreateScheduleInput): Promise<StoredSchedule> {
    const prompt = normalizePrompt(input.prompt);
    validateScheduleCadence(input.cadence);
    return this.createScheduleRecord(input, {
      name: trimOptionalText(input.name),
      prompt,
      target: resolveProfileTarget(input.target, this.getAgentProfiles()),
    });
  }

  private async createScheduleRecord(
    input: CreateScheduleInput,
    fields: { name: string | null; prompt: string; target: ScheduleTarget },
  ): Promise<StoredSchedule> {
    return this.store.create(this.buildScheduleRecord(input, fields));
  }

  private buildScheduleRecord(
    input: CreateScheduleInput,
    fields: { name: string | null; prompt: string; target: ScheduleTarget },
  ): Omit<StoredSchedule, "id"> {
    const now = this.now();
    const runOnCreate = input.runOnCreate ?? input.cadence.type === "every";
    const nextRunAt = runOnCreate ? now : computeNextRunAt(input.cadence, now);
    return {
      name: fields.name,
      description: trimOptionalText(input.description),
      prompt: fields.prompt,
      cadence: input.cadence,
      target: fields.target,
      status: "active",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      nextRunAt: nextRunAt.toISOString(),
      lastRunAt: null,
      pausedAt: null,
      expiresAt: input.expiresAt ?? null,
      maxRuns: normalizeMaxRuns(input.maxRuns),
      runs: [],
    };
  }

  // Idempotent create for the MCP write path: repeating a create with the same
  // name and target (e.g. babysit-pr re-registering its heartbeat) refreshes the
  // existing non-completed schedule in place instead of minting a duplicate.
  async createOrReplace(input: CreateScheduleInput): Promise<StoredSchedule> {
    const name = trimOptionalText(input.name);
    const prompt = normalizePrompt(input.prompt);
    validateScheduleCadence(input.cadence);
    const inputTarget = resolveProfileTarget(input.target, this.getAgentProfiles());
    if (name === null) {
      return this.createScheduleRecord(input, { name, prompt, target: inputTarget });
    }

    return this.store.upsertByNameAndTarget(name, inputTarget, {
      create: async () => {
        return this.buildScheduleRecord(input, { name, prompt, target: inputTarget });
      },
      update: async (current) => {
        const now = this.now();
        const cadence = mergeScheduleCadenceTimezone(current.cadence, input.cadence);
        const runOnCreate = input.runOnCreate ?? cadence.type === "every";
        const nextRunAt = runOnCreate ? now : computeNextRunAt(cadence, now);
        return {
          ...current,
          name,
          // Re-registering without a description keeps the one already written.
          ...(input.description !== undefined
            ? { description: trimOptionalText(input.description) }
            : {}),
          prompt,
          cadence,
          target: mergeArchiveOnFinish(current.target, inputTarget),
          status: "active",
          pausedAt: null,
          nextRunAt: nextRunAt.toISOString(),
          expiresAt: input.expiresAt ?? null,
          maxRuns: normalizeMaxRuns(input.maxRuns),
          updatedAt: now.toISOString(),
        };
      },
    });
  }

  async list(): Promise<StoredSchedule[]> {
    const profiles = this.getAgentProfiles();
    return (await this.store.list()).map((schedule) => withCurrentProfile(schedule, profiles));
  }

  async inspect(id: string): Promise<StoredSchedule> {
    const schedule = await this.store.get(id);
    return this.present(schedule, id);
  }

  /** A stored schedule for a reader, showing what its profile holds now. */
  private present(schedule: StoredSchedule | null, id: string): StoredSchedule {
    return withCurrentProfile(requireSchedule(schedule, id), this.getAgentProfiles());
  }

  async logs(id: string): Promise<ScheduleRun[]> {
    const schedule = await this.inspect(id);
    return [...schedule.runs].sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  }

  async pause(id: string): Promise<StoredSchedule> {
    const paused = await this.store.update(id, (schedule) => {
      if (schedule.status === "completed") {
        throw new ScheduleStateConflictError(`Schedule ${id} is already completed`);
      }
      if (schedule.status === "paused") {
        return schedule;
      }
      const now = this.now();
      return {
        ...schedule,
        status: "paused" as const,
        nextRunAt: null,
        pausedAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
    });
    return this.present(paused, id);
  }

  async resume(id: string): Promise<StoredSchedule> {
    const resumed = await this.store.update(id, (schedule) => {
      if (schedule.status === "completed") {
        throw new ScheduleStateConflictError(`Schedule ${id} is already completed`);
      }
      if (schedule.status === "active") {
        return schedule;
      }
      const now = this.now();
      return {
        ...schedule,
        status: "active" as const,
        pausedAt: null,
        nextRunAt: computeNextRunAt(schedule.cadence, now).toISOString(),
        updatedAt: now.toISOString(),
      };
    });
    return this.present(resumed, id);
  }

  async update(input: UpdateScheduleInput): Promise<StoredSchedule> {
    const next = await this.store.update(input.id, async (schedule) => {
      const now = this.now();
      let updated: StoredSchedule = schedule;

      if (input.prompt !== undefined) {
        updated = { ...updated, prompt: normalizePrompt(input.prompt) };
      }

      if (input.name !== undefined) {
        updated = { ...updated, name: trimOptionalText(input.name) };
      }

      if (input.description !== undefined) {
        updated = { ...updated, description: trimOptionalText(input.description) };
      }

      if (input.cadence !== undefined) {
        const cadence = mergeScheduleCadenceTimezone(updated.cadence, input.cadence);
        validateScheduleCadence(cadence);
        const nextRunAt =
          updated.status === "active" ? computeNextRunAt(cadence, now).toISOString() : null;
        updated = { ...updated, cadence, nextRunAt };
      }

      if (input.newAgentConfig !== undefined) {
        if (updated.target.type !== "new-agent") {
          throw new Error("new-agent config updates are only valid for new-agent target schedules");
        }
        // Patches apply to what the caller was shown: the profile's current values.
        const profiles = this.getAgentProfiles();
        const shownConfig = showProfileConfig(updated.target.config, profiles);
        const patchedTarget = applyNewAgentConfig(
          { ...updated.target, config: shownConfig },
          input.newAgentConfig,
        );
        if (input.newAgentConfig.profileId) {
          patchedTarget.config = resolveProfileConfig(patchedTarget.config, profiles);
        }
        updated = {
          ...updated,
          target: patchedTarget,
        };
      }

      if (input.maxRuns !== undefined) {
        updated = { ...updated, maxRuns: normalizeMaxRuns(input.maxRuns) };
        // The final slot cleared the cursor when it started. A higher limit needs the slot after
        // it, on the same cadence.
        if (
          updated.status === "active" &&
          updated.nextRunAt === null &&
          !this.hasStartedAllRuns(updated)
        ) {
          const finalSlot = updated.runs.at(-1)?.scheduledFor ?? now.toISOString();
          const nextRunAt = computeNextRunAt(updated.cadence, new Date(finalSlot));
          updated = {
            ...updated,
            nextRunAt: advanceNextRunAtPast(updated.cadence, nextRunAt, now).toISOString(),
          };
        }
      }

      if (input.expiresAt !== undefined) {
        updated = { ...updated, expiresAt: input.expiresAt };
      }

      return { ...updated, updatedAt: now.toISOString() };
    });
    return this.present(next, input.id);
  }

  async delete(id: string): Promise<void> {
    await this.store.delete(id);
  }

  private syncHeartbeat(schedule: StoredSchedule, change: "write" | "delete"): void {
    if (schedule.target.type !== "agent") {
      return;
    }
    const { agentId } = schedule.target;
    const { id, name, createdAt } = schedule;
    if (change === "delete" || schedule.status !== "active") {
      this.heartbeatStops.delete(id);
      this.agentManager.removeDaemonBackgroundWork({ agentId, namespace: "heartbeat", id });
      return;
    }
    if (this.recovering) {
      return;
    }
    let stop = this.heartbeatStops.get(id);
    if (!stop) {
      const stopHeartbeat = () =>
        this.store.delete(id, (current) => {
          // A queued Stop can reach the store after a pause and resume replaced its row.
          if (
            current?.status !== "active" ||
            current.target.type !== "agent" ||
            current.target.agentId !== agentId ||
            this.heartbeatStops.get(id) !== stopHeartbeat
          ) {
            throw new ScheduleStateConflictError("Background work is no longer available to stop");
          }
        });
      this.heartbeatStops.set(id, stopHeartbeat);
      stop = stopHeartbeat;
    }
    this.agentManager.setDaemonBackgroundWork({
      agentId,
      namespace: "heartbeat",
      id,
      kind: "heartbeat",
      countsAsRunning: false,
      description: name,
      startedAt: createdAt,
      stop,
    });
  }

  /** Marks one run's attention resolved. Resolving twice keeps the first time. */
  async resolveRunAttention(input: { scheduleId: string; runId: string }): Promise<StoredSchedule> {
    const nowIso = this.now().toISOString();
    let found = false;
    const updated = await this.store.update(input.scheduleId, (schedule) => {
      const runs = schedule.runs.map((run) => {
        if (run.id !== input.runId) return run;
        found = true;
        if (!run.attention || run.attention.resolvedAt !== null) return run;
        return { ...run, attention: { ...run.attention, resolvedAt: nowIso } };
      });
      return found ? { ...schedule, runs, updatedAt: nowIso } : schedule;
    });
    const schedule = requireSchedule(updated, input.scheduleId);
    if (!found) {
      throw new Error(`Run ${input.runId} not found in schedule ${input.scheduleId}`);
    }
    return schedule;
  }

  /** Archiving a run's workspace means you dealt with it: resolve the runs that kept it. */
  async resolveRunsForWorkspace(workspaceId: string): Promise<void> {
    const nowIso = this.now().toISOString();
    const schedules = await this.store.list();
    for (const candidate of schedules) {
      const affected = candidate.runs.some(
        (run) => run.workspaceId === workspaceId && run.attention?.resolvedAt === null,
      );
      if (!affected) continue;
      await this.store.update(candidate.id, (schedule) => ({
        ...schedule,
        updatedAt: nowIso,
        runs: schedule.runs.map((run) =>
          run.workspaceId === workspaceId && run.attention && run.attention.resolvedAt === null
            ? { ...run, attention: { ...run.attention, resolvedAt: nowIso } }
            : run,
        ),
      }));
    }
  }

  async completeForAgent(agentId: string): Promise<number> {
    const now = this.now();
    const schedules = await this.store.list();
    const matches = schedules.filter(
      (schedule) =>
        schedule.target.type === "agent" &&
        schedule.target.agentId === agentId &&
        (schedule.status !== "completed" || hasOpenAttention(schedule)),
    );
    const results = await Promise.allSettled(
      matches.map((schedule) => this.completeScheduleForAgent(schedule.id, agentId, now)),
    );
    let completed = 0;
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled" && result.value) {
        completed += 1;
      } else if (result.status === "rejected") {
        this.logger.warn(
          {
            err: result.reason,
            scheduleId: matches[index].id,
            agentId,
          },
          "Failed to complete schedule for archived agent; continuing",
        );
      }
    }
    return completed;
  }

  private async completeScheduleForAgent(
    scheduleId: string,
    agentId: string,
    now: Date,
  ): Promise<boolean> {
    let completed = false;
    const updated = await this.store.update(scheduleId, (schedule) => {
      if (schedule.target.type !== "agent" || schedule.target.agentId !== agentId) {
        return schedule;
      }
      completed = schedule.status !== "completed";
      return completeForGoneAgent(schedule, now);
    });
    requireSchedule(updated, scheduleId);
    return completed;
  }

  async runOnce(id: string): Promise<StoredSchedule> {
    const ready = this.dispatchReady;
    await ready?.promise;
    if (!this.tickTimer || this.dispatchReady !== ready) {
      throw new Error("Schedule service stopped before dispatch");
    }
    const schedule = await this.inspect(id);
    if (schedule.status === "completed") {
      throw new ScheduleStateConflictError(`Schedule ${id} is already completed`);
    }
    if (this.liveRuns.blocksNextRun(id)) {
      throw new ScheduleStateConflictError(`Schedule ${id} is already running`);
    }
    // Waiting runs used up what finished runs left of the limit. A limit finished runs used up
    // doesn't stop a manual run.
    if (
      schedule.maxRuns !== null &&
      countCompletedRuns(schedule) < schedule.maxRuns &&
      this.hasStartedAllRuns(schedule)
    ) {
      throw new ScheduleStateConflictError(`Schedule ${id} has started all its runs`);
    }
    await this.runSchedule(schedule, this.now(), { manual: true });
    return this.inspect(id);
  }

  async tick(): Promise<void> {
    const now = this.now();
    const schedules = await this.store.listActive();
    for (const schedule of schedules) {
      if (schedule.status !== "active" || !schedule.nextRunAt) {
        continue;
      }
      if (this.liveRuns.blocksNextRun(schedule.id)) {
        continue;
      }
      if (shouldCompleteSchedule(schedule, now)) {
        await this.completeScheduleIfDue(schedule.id, now);
        continue;
      }
      if (this.hasStartedAllRuns(schedule)) {
        continue;
      }
      if (new Date(schedule.nextRunAt).getTime() > now.getTime()) {
        continue;
      }
      await this.runSchedule(schedule, now);
    }
  }

  private async completeScheduleIfDue(scheduleId: string, now: Date): Promise<void> {
    await this.store.update(scheduleId, (schedule) => {
      if (
        schedule.status !== "active" ||
        !schedule.nextRunAt ||
        !shouldCompleteSchedule(schedule, now)
      ) {
        return schedule;
      }
      return completeSchedule(schedule, now);
    });
  }

  private async recoverInterruptedRuns(): Promise<void> {
    const schedules = await this.store.list();
    const now = this.now();
    await Promise.all(
      schedules.map((schedule) => this.recoverInterruptedSchedule(schedule.id, now)),
    );
  }

  private async recoverInterruptedSchedule(scheduleId: string, now: Date): Promise<void> {
    // Workspaces of interrupted runs that had no agent yet.
    const interruptedWorkspaces: Array<{ workspaceId: string; runId: string }> = [];
    // An interrupted run's kept workspace may have started hidden; it needs you now.
    const keptWorkspaces: Array<{ workspaceId: string; runId: string }> = [];
    // Runs whose agent restart recovery resumes go on, and end when the resumed turn does.
    const resumedRuns: ResumedRun[] = [];
    const recovered = await this.store.update(scheduleId, async (current) => {
      let updated = { ...current };
      let dirty = false;

      // Runs that waited on a prompt can overlap newer ones, so several may be interrupted.
      const interruptedRuns: ScheduleRun[] = [];
      for (const run of updated.runs.filter((candidate) => candidate.status === "running")) {
        const resumed = await this.findResumedRun(updated, run);
        if (resumed) resumedRuns.push(resumed);
        else interruptedRuns.push(run);
      }
      for (const run of interruptedRuns) {
        if (updated.target.type !== "new-agent" || !run.workspaceId) continue;
        // As with any failed run, one whose agent exists keeps its workspace, so you can pick its
        // work up or resume the agent.
        if (run.agentId === null) {
          interruptedWorkspaces.push({ workspaceId: run.workspaceId, runId: run.id });
        } else {
          keptWorkspaces.push({ workspaceId: run.workspaceId, runId: run.id });
        }
      }
      if (interruptedRuns.length > 0) {
        const interruptedIds = new Set(interruptedRuns.map((run) => run.id));
        updated = {
          ...updated,
          runs: updated.runs.map((run) =>
            interruptedIds.has(run.id)
              ? {
                  ...run,
                  status: "failed",
                  endedAt: now.toISOString(),
                  error: INTERRUPTED_RUN_MESSAGE,
                  attention: {
                    reason: "failed",
                    message: INTERRUPTED_RUN_MESSAGE,
                    resolvedAt: null,
                  },
                }
              : run,
          ),
        };
        dirty = true;
      }

      if (
        (updated.status === "active" || interruptedRuns.length > 0) &&
        shouldCompleteSchedule(updated, now)
      ) {
        return completeSchedule(updated, now);
      }

      // A final slot whose run limit was raised has no cursor yet: give it the next slot.
      if (updated.status === "active" && !updated.nextRunAt) {
        const nextRunAt = nextRunAfterSlot(updated, updated.runs.at(-1)?.scheduledFor, now);
        if (nextRunAt) {
          updated.nextRunAt = nextRunAt;
          dirty = true;
        }
      }
      // A slot that came due while the host was off stays due: the first tick runs it once, however
      // late, and moves the cursor past now, as it does for a host that was asleep.

      if (dirty) {
        return { ...updated, updatedAt: now.toISOString() };
      }
      return current;
    });
    for (const interruptedWorkspace of interruptedWorkspaces) {
      try {
        await this.archiveWorkspace(interruptedWorkspace.workspaceId);
      } catch (error) {
        this.logger.warn(
          {
            err: error,
            workspaceId: interruptedWorkspace.workspaceId,
            scheduleId,
            runId: interruptedWorkspace.runId,
          },
          "Failed to archive interrupted scheduled workspace after daemon restart",
        );
      }
    }
    for (const kept of keptWorkspaces) {
      await this.createRunReveal(scheduleId, kept.runId, kept.workspaceId)();
    }
    if (recovered) {
      for (const resumed of resumedRuns) this.followResumedRun(recovered, resumed);
    }
  }

  /**
   * A new-agent run whose agent restart recovery chose to resume, which it does once the daemon
   * accepts messages. Its workspace must stay, or recovery skips the agent.
   */
  private async findResumedRun(
    schedule: StoredSchedule,
    run: ScheduleRun,
  ): Promise<ResumedRun | null> {
    if (schedule.target.type !== "new-agent" || !run.agentId || !run.workspaceId) return null;
    if (!this.willResume(run.agentId)) return null;
    // Startup reconciliation may have archived the agent with its missing workspace since.
    const record = await this.agentStorage.get(run.agentId);
    if (!record || record.archivedAt) return null;
    return {
      runId: run.id,
      agentId: run.agentId,
      workspaceId: run.workspaceId,
      config: schedule.target.config,
    };
  }

  /** Records a resumed run when its turn ends, as if the restart never happened. */
  private followResumedRun(schedule: StoredSchedule, resumed: ResumedRun): void {
    this.liveRuns.start(schedule.id, resumed.runId);
    this.liveRuns.setAgent(schedule.id, resumed.runId, resumed.agentId);
    void this.settleRun({
      scheduleId: schedule.id,
      runId: resumed.runId,
      manual: false,
      execute: () =>
        this.executeNewAgentSchedule(schedule, resumed.runId, resumed.config, {
          agentId: resumed.agentId,
          workspaceId: resumed.workspaceId,
        }),
    })
      .catch((error) => {
        this.logger.error(
          { err: error, scheduleId: schedule.id, runId: resumed.runId },
          "Failed to record a scheduled run resumed after a daemon restart",
        );
      })
      .finally(() => this.liveRuns.end(schedule.id, resumed.runId));
  }

  // Orphaned agent-target schedules (agent deleted while the daemon was down, or
  // archived before completeForAgent existed) can never fire successfully. Complete
  // them on startup so they stop ticking and surface as ended in the UI, and resolve
  // what their runs still needed from you, on ones already completed too.
  private async sweepOrphanedSchedules(): Promise<void> {
    const now = this.now();
    const schedules = await this.store.list();
    await Promise.all(schedules.map((schedule) => this.sweepOrphanedSchedule(schedule.id, now)));
  }

  private async sweepOrphanedSchedule(scheduleId: string, now: Date): Promise<void> {
    await this.store.update(scheduleId, async (schedule) => {
      if (
        schedule.target.type !== "agent" ||
        (schedule.status === "completed" && !hasOpenAttention(schedule))
      ) {
        return schedule;
      }
      const record = await this.agentStorage.get(schedule.target.agentId);
      if (record && !record.archivedAt) {
        return schedule;
      }
      return completeForGoneAgent(schedule, now);
    });
  }

  /**
   * Starts a run and returns once it ends or first waits, on a permission prompt or on work its
   * agent started. A run that waits goes on in the background and is recorded when it ends.
   */
  private async runSchedule(
    schedule: StoredSchedule,
    now: Date,
    options?: { manual?: boolean },
  ): Promise<void> {
    const runId = randomUUID();
    // Reserve before store I/O, so a concurrent tick can't start another run.
    this.liveRuns.start(schedule.id, runId);
    let inBackground = false;
    const callerReleased = new Promise<void>((resolve) => {
      this.releaseCallers.set(runId, () => {
        inBackground = true;
        resolve();
      });
    });
    const ended = this.runToEnd(schedule, runId, now, options?.manual === true).finally(() => {
      this.liveRuns.end(schedule.id, runId);
      this.releaseCallers.delete(runId);
    });
    await Promise.race([ended, callerReleased]);
    if (inBackground) {
      ended.catch((error) => {
        this.logger.error(
          { err: error, scheduleId: schedule.id, runId },
          "Failed to record scheduled run that went on in the background",
        );
      });
    }
  }

  private async runToEnd(
    schedule: StoredSchedule,
    runId: string,
    now: Date,
    manual: boolean,
  ): Promise<void> {
    const scheduleWithRun = manual
      ? await this.appendRunningRun(schedule.id, {
          id: runId,
          scheduledFor: now.toISOString(),
          startedAt: now.toISOString(),
          endedAt: null,
          status: "running",
          agentId: null,
          output: null,
          error: null,
        })
      : await this.claimDueRun(schedule.id, runId, now);
    if (!scheduleWithRun) {
      return;
    }
    await this.settleRun({
      scheduleId: schedule.id,
      runId,
      manual,
      execute: () => this.runner(scheduleWithRun, runId),
    });
  }

  /** Executes a recorded run and records how it ended. */
  private async settleRun(params: {
    scheduleId: string;
    runId: string;
    manual: boolean;
    execute: () => Promise<ScheduleExecutionResult>;
  }): Promise<void> {
    const { scheduleId, runId, manual } = params;
    try {
      const result = await params.execute();
      await this.finishRun({
        scheduleId,
        runId,
        status: "succeeded",
        agentId: result.agentId,
        output: result.output,
        error: null,
        attention: result.attention ?? null,
        promptOpen: result.promptOpen === true,
        targetGone: false,
        manual,
      });
    } catch (error) {
      if (error instanceof ScheduleRunHeldError) return;
      const message = error instanceof Error ? error.message : String(error);
      await this.finishRun({
        scheduleId,
        runId,
        status: "failed",
        agentId: null,
        output: null,
        error: message,
        attention: error instanceof ScheduleRunArchivedError ? null : { reason: "failed", message },
        promptOpen: false,
        targetGone: error instanceof ScheduleTargetGoneError,
        manual,
      });
    }
  }

  /** Whether every run `maxRuns` allows has started, counting live ones that haven't ended. */
  private hasStartedAllRuns(schedule: StoredSchedule, startingNow = 0): boolean {
    if (schedule.maxRuns === null) {
      return false;
    }
    const started = schedule.runs.filter(
      (run) => run.status !== "running" || this.liveRuns.isLive(schedule.id, run.id),
    ).length;
    return started + startingNow >= schedule.maxRuns;
  }

  private async claimDueRun(
    scheduleId: string,
    runId: string,
    now: Date,
  ): Promise<StoredSchedule | null> {
    let claimed: StoredSchedule | null = null;
    await this.store.update(scheduleId, (schedule) => {
      if (
        schedule.status !== "active" ||
        !schedule.nextRunAt ||
        shouldCompleteSchedule(schedule, now) ||
        this.hasStartedAllRuns(schedule) ||
        new Date(schedule.nextRunAt).getTime() > now.getTime()
      ) {
        return schedule;
      }

      const scheduledFor = schedule.nextRunAt;
      const nextRunAt = this.hasStartedAllRuns(schedule, 1)
        ? null
        : advanceNextRunAtPast(
            schedule.cadence,
            computeNextRunAt(schedule.cadence, new Date(scheduledFor)),
            now,
          ).toISOString();

      // Claim the due slot and advance its cursor in the same serialized update.
      // A tick can hold a stale list while another tick finishes this schedule.
      const runningRun: ScheduleRun = {
        id: runId,
        scheduledFor,
        startedAt: now.toISOString(),
        endedAt: null,
        status: "running",
        agentId: null,
        output: null,
        error: null,
      };
      const updated: StoredSchedule = {
        ...schedule,
        nextRunAt,
        updatedAt: now.toISOString(),
        runs: [...resolveAgentlessAttention(schedule.runs, now.toISOString()), runningRun],
      };
      claimed = updated;
      return updated;
    });
    return claimed;
  }

  private async appendRunningRun(
    scheduleId: string,
    runningRun: ScheduleRun,
  ): Promise<StoredSchedule> {
    const updated = await this.store.update(scheduleId, (schedule) => ({
      ...schedule,
      updatedAt: runningRun.startedAt,
      runs: [...resolveAgentlessAttention(schedule.runs, runningRun.startedAt), runningRun],
    }));
    return requireSchedule(updated, scheduleId);
  }

  private async finishRun(params: {
    scheduleId: string;
    runId: string;
    status: "succeeded" | "failed";
    agentId: string | null;
    output: string | null;
    error: string | null;
    attention: ScheduleRunAttentionInput | null;
    /** The daemon saw a prompt open when the run ended, whatever plugins made of it. */
    promptOpen: boolean;
    targetGone: boolean;
    manual: boolean;
  }): Promise<void> {
    // A Stop can delete the schedule while its already launched turn is still running.
    await this.store.update(params.scheduleId, (schedule) => {
      const now = this.now();
      const nowIso = now.toISOString();
      // A heartbeat turn that ended with no prompt open means its agent is no longer blocked.
      const clearsHeartbeat =
        schedule.target.type === "agent" &&
        params.status === "succeeded" &&
        !params.promptOpen &&
        params.attention === null;
      const completedRuns = schedule.runs.map((run): ScheduleRun => {
        if (run.id === params.runId) {
          return {
            ...run,
            status: params.status,
            endedAt: nowIso,
            agentId: params.agentId ?? run.agentId,
            output: params.output,
            error: params.error,
            attention: params.attention ? { ...params.attention, resolvedAt: null } : null,
          };
        }
        if (clearsHeartbeat && run.attention && run.attention.resolvedAt === null) {
          return { ...run, attention: { ...run.attention, resolvedAt: nowIso } };
        }
        return run;
      });
      let updated: StoredSchedule = {
        ...schedule,
        runs: completedRuns,
        lastRunAt: nowIso,
        updatedAt: nowIso,
      };

      if (params.targetGone) {
        // The target is permanently gone; retrying only burns the schedule down to
        // its expiry, so complete it now regardless of manual/scheduled origin.
        updated =
          updated.target.type === "agent"
            ? completeForGoneAgent(updated, now)
            : completeSchedule(updated, now);
      } else if (updated.status === "completed") {
        // Completed concurrently (e.g. the target agent was archived mid-run);
        // record the run outcome but leave the schedule terminal — don't advance.
      } else if (params.manual && (updated.status !== "active" || updated.nextRunAt !== null)) {
        // Manual one-shot runs do not advance the cadence or recompute completion. Ticks skip an
        // active schedule with no next slot, so there even a manual run settles it below.
      } else if (shouldCompleteSchedule(updated, now)) {
        updated = completeSchedule(updated, now);
      } else if (updated.status === "paused" || this.hasStartedAllRuns(updated)) {
        // Paused, or the last allowed runs still wait on a prompt: nothing is due.
        updated = {
          ...updated,
          nextRunAt: null,
        };
      } else {
        // Every runner invocation has a recorded run with this id.
        const finishedRun = completedRuns.find((run) => run.id === params.runId)!;
        updated = {
          ...updated,
          nextRunAt: nextRunAfterSlot(updated, finishedRun.scheduledFor, now),
        };
      }

      return updated;
    });
  }

  private async recordRunWorkspace(params: {
    scheduleId: string;
    runId: string;
    workspaceId: string;
    agentId: string | null;
  }): Promise<void> {
    const updatedSchedule = await this.store.update(params.scheduleId, (schedule) => ({
      ...schedule,
      updatedAt: this.now().toISOString(),
      runs: schedule.runs.map((run) =>
        run.id === params.runId && run.status === "running"
          ? {
              ...run,
              workspaceId: params.workspaceId,
              agentId: params.agentId,
            }
          : run,
      ),
    }));
    requireSchedule(updatedSchedule, params.scheduleId);
  }

  /**
   * Decides what a run whose agent finished its turn needs from you: an agent error fails the run,
   * a pending permission prompt needs you, and plugins may flag it too.
   */
  private async resolveFinishedRunAttention(input: {
    schedule: StoredSchedule;
    runId: string;
    agentId: string;
    workspaceId: string | null;
    waitResult: {
      status: string;
      permission: AgentPermissionRequest | null;
      lastMessage: string | null;
    };
  }): Promise<ScheduleRunAttentionInput | null> {
    const { waitResult } = input;
    if (!waitResult.permission && waitResult.status === "error") {
      throw new Error(waitResult.lastMessage ?? `Scheduled agent ${input.agentId} failed`);
    }
    return this.resolveRunAttentionHook({
      schedule: input.schedule,
      runId: input.runId,
      agentId: input.agentId,
      workspaceId: input.workspaceId,
      attention: waitResult.permission ? describePermissionAttention(waitResult.permission) : null,
    });
  }

  /**
   * Records the permission prompts a run waits on until the returned function is called, which
   * resolves once they are saved.
   */
  private trackRunPermissions(
    schedule: StoredSchedule,
    runId: string,
    agentId: string,
  ): () => Promise<void> {
    let shownPermissionId: string | null = null;
    let recorded: Promise<void> = Promise.resolve();
    const unsubscribe = this.agentManager.subscribe(
      (event) => {
        // A closing agent drops its prompts without anyone answering them.
        if (event.type !== "agent_state" || event.agent.lifecycle === "closed") return;
        const [permission = null] = event.agent.pendingPermissions.values();
        const permissionId = permission?.id ?? null;
        if (permissionId === shownPermissionId) return;
        shownPermissionId = permissionId;
        recorded = recorded.then(() => this.recordRunPermission(schedule.id, runId, permission));
      },
      { agentId, replayState: false },
    );
    return () => {
      unsubscribe();
      return recorded;
    };
  }

  /**
   * Runs the prompt until its turn ends, however many permission prompts it waits on. Also waits
   * for a turn that replaced it, such as your reply to a prompt.
   */
  private async runUntilTurnEnds(agentId: string, prompt: string): Promise<RunTurn> {
    try {
      const result = await this.agentManager.runAgent(agentId, prompt);
      return {
        waitResult: await this.waitForTurnEnd(agentId),
        canceled: result.canceled === true,
        timelineText: curateAgentActivity(result.timeline),
        finalText: result.finalText,
      };
    } finally {
      // Archiving closes the agent, which settles its turn in different ways.
      await this.assertRunAgentNotArchived(agentId);
    }
  }

  /**
   * Waits out the turn restart recovery resumed. A resume that never started a turn leaves the
   * agent unloaded, or marked interrupted for Resume all, and fails the run.
   */
  private async waitForResumedTurn(agentId: string): Promise<RunTurn> {
    // The resumed turn's result belongs to restart recovery's dispatch, so a Stop is seen here.
    let canceled = false;
    const stopWatchingStop = this.agentManager.onStop((stoppedId) => {
      if (stoppedId === agentId) canceled = true;
    });
    try {
      await this.waitForResume(agentId, new AbortController().signal);
      const record = await this.agentStorage.get(agentId);
      if (!this.agentManager.getAgent(agentId) || record?.interruptedAt) {
        throw new Error(INTERRUPTED_RUN_MESSAGE);
      }
      const waitResult = await this.waitForTurnEnd(agentId);
      // Closing the agent, as a shutdown does, ends the wait without ending the turn.
      if (waitResult.status === "closed") {
        throw new Error(`Scheduled agent ${agentId} closed before its turn ended`);
      }
      return {
        waitResult,
        canceled,
        timelineText: "",
        finalText: waitResult.lastMessage ?? "",
      };
    } finally {
      stopWatchingStop();
      await this.assertRunAgentNotArchived(agentId);
    }
  }

  /** Follows a run past its first turn, until it needs you or its agent has nothing left to do. */
  private async followRunToEnd(input: {
    schedule: StoredSchedule;
    runId: string;
    agentId: string;
    workspaceId: string | null;
    firstTurn: RunTurn;
  }): Promise<{ turn: RunTurn; attention: ScheduleRunAttentionInput | null }> {
    const { firstTurn, ...run } = input;
    let turn = firstTurn;
    while (true) {
      if (turn.canceled) {
        throw new Error(`Scheduled agent ${run.agentId} was canceled`);
      }
      const attention = await this.resolveFinishedRunAttention({
        ...run,
        waitResult: turn.waitResult,
      });
      if (attention || turn.waitResult.permission) return { turn, attention };
      // Archiving now would kill the work the agent waits on.
      const next = await this.waitForNextTurn(run.runId, run.agentId);
      if (!next) return { turn, attention };
      turn = next;
    }
  }

  /**
   * Follows an agent that ended its turn while work it started goes on (subagents, shells, watches)
   * into the turn that work starts. Returns null once nothing is left that could start one.
   */
  private async waitForNextTurn(runId: string, agentId: string): Promise<RunTurn | null> {
    if (!this.agentManager.hasActiveWork(agentId)) return null;
    let canceled = false;
    const stopWatchingStop = this.agentManager.onStop((stoppedId) => {
      if (stoppedId === agentId) canceled = true;
    });
    this.agentsAwaitingWork.add(agentId);
    this.releaseCallers.get(runId)?.();
    try {
      const turnStarted = await this.waitUntilTurnStartsOrWorkEnds(agentId);
      this.agentsAwaitingWork.delete(agentId);
      if (!turnStarted) return null;
      const waitResult = await this.waitForTurnEnd(agentId);
      if (waitResult.status === "closed") {
        throw new Error(`Scheduled agent ${agentId} closed before its turn ended`);
      }
      return { waitResult, canceled, timelineText: "", finalText: waitResult.lastMessage ?? "" };
    } finally {
      this.agentsAwaitingWork.delete(agentId);
      stopWatchingStop();
      await this.assertRunAgentNotArchived(agentId);
    }
  }

  /** Resolves true when the agent starts a turn or fails, false when its work ended without one. */
  private async waitUntilTurnStartsOrWorkEnds(agentId: string): Promise<boolean> {
    let unsubscribe = () => {};
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let limitTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const check = () => {
          // Closing the agents ends their work without finishing it.
          if (this.shuttingDown) {
            reject(new Error("Daemon shut down before the scheduled run completed"));
            return;
          }
          const lifecycle = this.agentManager.getAgent(agentId)?.lifecycle;
          if (
            this.agentManager.hasInFlightRun(agentId) ||
            lifecycle === "running" ||
            lifecycle === "error"
          ) {
            resolve(true);
            return;
          }
          if (this.agentManager.hasActiveWork(agentId)) {
            clearTimeout(graceTimer);
            graceTimer = undefined;
            return;
          }
          graceTimer ??= setTimeout(() => resolve(false), this.workEndGraceMs);
        };
        limitTimer = setTimeout(() => {
          this.logger.warn({ agentId }, "Ending a scheduled run whose background work never ended");
          resolve(false);
        }, BACKGROUND_WORK_LIMIT_MS);
        limitTimer.unref();
        unsubscribe = this.agentManager.subscribe(check, { agentId, replayState: false });
        check();
      });
    } finally {
      clearTimeout(graceTimer);
      clearTimeout(limitTimer);
      unsubscribe();
    }
  }

  /** Waits until the agent's turn ends, however many permission prompts it waits on. */
  private async waitForTurnEnd(agentId: string): Promise<WaitForAgentResult> {
    let waitResult = await this.agentManager.waitForAgentEvent(agentId, { waitForActive: true });
    while (waitResult.permission && waitResult.status === "running") {
      await this.waitUntilPromptsCloseOrTurnEnds(agentId);
      waitResult = await this.agentManager.waitForAgentEvent(agentId, { waitForActive: true });
    }
    return waitResult;
  }

  private async waitUntilPromptsCloseOrTurnEnds(agentId: string): Promise<void> {
    // The agent can close before this subscribes, and then sends no more states.
    if (!this.agentManager.getAgent(agentId)) return;
    let unsubscribe = () => {};
    try {
      await new Promise<void>((resolve) => {
        unsubscribe = this.agentManager.subscribe(
          (event) => {
            if (event.type !== "agent_state") return;
            const { lifecycle, pendingPermissions } = event.agent;
            if (lifecycle !== "running" || pendingPermissions.size === 0) resolve();
          },
          { agentId, replayState: true },
        );
      });
    } finally {
      unsubscribe();
    }
  }

  private async assertRunAgentNotArchived(agentId: string): Promise<void> {
    const record = await this.agentStorage.get(agentId);
    if (record?.archivedAt) {
      throw new ScheduleRunArchivedError();
    }
  }

  /** Marks a live run Needs you while it waits on `permission`, and resolves that on null. */
  private async recordRunPermission(
    scheduleId: string,
    runId: string,
    permission: AgentPermissionRequest | null,
  ): Promise<void> {
    try {
      await this.store.update(scheduleId, (schedule) => {
        const nowIso = this.now().toISOString();
        return {
          ...schedule,
          updatedAt: nowIso,
          runs: schedule.runs.map((run) => {
            if (run.id !== runId || run.status !== "running") return run;
            if (permission) {
              return {
                ...run,
                attention: { ...describePermissionAttention(permission), resolvedAt: null },
              };
            }
            if (!run.attention || run.attention.resolvedAt !== null) return run;
            return { ...run, attention: { ...run.attention, resolvedAt: nowIso } };
          }),
        };
      });
    } catch (error) {
      this.logger.warn(
        { err: error, scheduleId, runId },
        "Failed to record a scheduled run's permission prompt",
      );
    }
    if (permission) {
      this.releaseCallers.get(runId)?.();
    }
  }

  private async executeSchedule(
    schedule: StoredSchedule,
    runId: string,
  ): Promise<ScheduleExecutionResult> {
    if (schedule.target.type === "agent") {
      const wrappedPrompt = formatSystemNotificationPrompt(buildScheduleFireBody(schedule, runId));
      const record = await this.agentStorage.get(schedule.target.agentId);
      if (!record) {
        throw new ScheduleTargetGoneError(`Agent ${schedule.target.agentId} no longer exists`);
      }
      if (record.archivedAt) {
        throw new ScheduleTargetGoneError(`Agent ${schedule.target.agentId} is archived`);
      }

      const agent = await ensureAgentLoaded(schedule.target.agentId, {
        agentManager: this.agentManager,
        agentStorage: this.agentStorage,
        logger: this.logger,
      });
      if (this.agentManager.hasInFlightRun(agent.id)) {
        throw new Error(`Agent ${agent.id} already has an active run`);
      }
      await startAgentRun(this.agentManager, agent.id, wrappedPrompt, this.logger, {
        replaceRunning: true,
        activeTurnBehavior: "steer",
        runOptions: { origin: { kind: "system" } },
      });
      const waitResult = await this.agentManager.waitForAgentEvent(agent.id, {
        waitForActive: true,
      });
      const attention = await this.resolveFinishedRunAttention({
        schedule,
        runId,
        agentId: agent.id,
        workspaceId: agent.workspaceId ?? null,
        waitResult,
      });
      return {
        agentId: agent.id,
        output: buildRunOutput({
          output: null,
          timelineText: "",
          finalText: waitResult.lastMessage ?? "",
        }),
        attention,
        promptOpen: waitResult.permission !== null,
      };
    }

    const config = schedule.target.type === "new-agent" ? schedule.target.config : null;
    if (!config) {
      throw new Error(`Schedule ${schedule.id} target changed during execution`);
    }
    return this.executeNewAgentSchedule(schedule, runId, config);
  }

  /**
   * Runs a new agent's turn and archives its workspace after. `resumed` follows the turn restart
   * recovery resumed for a run a daemon restart cut off, instead of starting one.
   */
  private async executeNewAgentSchedule(
    schedule: StoredSchedule,
    runId: string,
    config: NewAgentConfig,
    resumed?: { agentId: string; workspaceId: string },
  ): Promise<ScheduleExecutionResult> {
    const run: RunResources = {
      workspaceId: resumed?.workspaceId ?? null,
      agentId: resumed?.agentId ?? null,
    };
    // A run that needs a human keeps its workspace, so its agent stays reachable.
    let keepWorkspace = false;
    let stopTrackingPermissions = async () => {};
    // A run that will be archived runs hidden, and shows up in the sidebar once it needs you.
    const background = config.archiveOnFinish ?? true;
    let revealOnce: (() => Promise<void>) | null = null;
    const reveal = async () => {
      if (!background || !run.workspaceId) return;
      revealOnce ??= this.createRunReveal(schedule.id, runId, run.workspaceId);
      await revealOnce();
    };
    let stopRevealing = () => {};
    let personJoined = false;
    let held = false;
    try {
      const agentId = resumed
        ? resumed.agentId
        : await this.startRunAgent({ schedule, runId, config, background, run });
      stopTrackingPermissions = this.trackRunPermissions(schedule, runId, agentId);
      stopRevealing = this.revealRunWhenNeeded(agentId, reveal, () => {
        personJoined = true;
      });
      const firstTurn = resumed
        ? await this.waitForResumedTurn(agentId)
        : await this.runUntilTurnEnds(agentId, schedule.prompt);
      const { turn, attention } = await this.followRunToEnd({
        schedule,
        runId,
        agentId,
        workspaceId: run.workspaceId,
        firstTurn,
      });
      const { waitResult, timelineText, finalText } = turn;
      // An agent whose turn ended with a prompt open stays, whatever plugins decide.
      keepWorkspace = attention !== null || waitResult.permission !== null || personJoined;
      return {
        agentId,
        output: buildRunOutput({
          output: waitResult.lastMessage ?? null,
          timelineText,
          finalText,
        }),
        attention,
      };
    } catch (error) {
      // A failed run whose agent exists keeps its workspace, so you can see what went wrong.
      keepWorkspace = run.agentId !== null;
      // Only a turn that failed is held: one that finished during shutdown is recorded as usual.
      if (this.isHeld(run.agentId)) {
        held = true;
        throw new ScheduleRunHeldError();
      }
      throw error;
    } finally {
      stopRevealing();
      await stopTrackingPermissions();
      // Shutdown closed an agent that will resume: its workspace stays as it is for the next start.
      if (keepWorkspace && !held) await reveal();
      if (
        run.workspaceId &&
        !keepWorkspace &&
        shouldArchiveScheduleRunWorkspace({
          agentId: run.agentId,
          archiveOnFinish: config.archiveOnFinish,
        })
      ) {
        try {
          await this.archiveWorkspace(run.workspaceId);
        } catch (error) {
          this.logger.warn(
            {
              err: error,
              agentId: run.agentId,
              workspaceId: run.workspaceId,
              scheduleId: schedule.id,
              runId,
            },
            "Failed to archive scheduled workspace after run",
          );
          // Left hidden, it would linger where nobody can clean it up.
          await reveal();
        }
      }
    }
  }

  /**
   * Creates a run's workspace and agent, recording each in `run` as soon as it exists so a failure
   * can clean it up. Returns the agent, ready for the schedule's prompt.
   */
  private async startRunAgent(params: {
    schedule: StoredSchedule;
    runId: string;
    config: NewAgentConfig;
    background: boolean;
    run: RunResources;
  }): Promise<string> {
    const { schedule, runId, run } = params;
    // Before the workspace exists, so a run without its profile leaves nothing behind.
    const config = resolveProfileConfig(params.config, this.getAgentProfiles());
    await this.assertNewAgentCwdDirectory(config.cwd);
    const workspace = await this.createScheduleRunWorkspace(
      config,
      schedule.prompt,
      params.background,
    );
    run.workspaceId = workspace.workspaceId;
    await this.recordRunWorkspace({
      scheduleId: schedule.id,
      runId,
      workspaceId: workspace.workspaceId,
      agentId: null,
    });
    const runConfig = { ...config, cwd: workspace.cwd };
    const created = await this.createAgent({
      kind: "mcp",
      origin: { kind: "system" },
      provider: formatScheduleProviderModel(runConfig),
      config: buildScheduleAgentConfig(runConfig),
      cwd: workspace.cwd,
      workspaceId: workspace.workspaceId,
      title: resolveScheduleAgentTitle(config, schedule.prompt),
      labels: {
        "paseo.schedule-id": schedule.id,
        "paseo.schedule-run": runId,
      },
      mode: config.modeId,
      thinking: config.thinkingOptionId,
      unattended: true,
      promptFailure: "return-error",
      subscribe: false,
    });
    const agentId = created.snapshot.id;
    run.agentId = agentId;
    await this.recordRunWorkspace({
      scheduleId: schedule.id,
      runId,
      workspaceId: workspace.workspaceId,
      agentId,
    });
    if (created.initialPromptError) {
      throw created.initialPromptError;
    }
    this.liveRuns.setAgent(schedule.id, runId, agentId);
    return agentId;
  }

  private async createScheduleRunWorkspace(
    config: NewAgentConfig,
    prompt: string,
    background: boolean,
  ): Promise<PersistedWorkspaceRecord> {
    const input = { cwd: config.cwd, firstAgentContext: { prompt }, background };
    switch (config.isolation ?? "local") {
      case "local":
        return this.createDirectoryWorkspace(input);
      case "worktree":
        return (await this.createPaseoWorktreeWorkspace(input)).workspace;
    }
  }

  /** Reveals a run's workspace once; a failure is logged, since the run goes on either way. */
  private createRunReveal(
    scheduleId: string,
    runId: string,
    workspaceId: string,
  ): () => Promise<void> {
    let revealed: Promise<void> | null = null;
    return () => {
      revealed ??= this.revealWorkspace(workspaceId).catch((error: unknown) => {
        this.logger.warn(
          { err: error, scheduleId, runId, workspaceId },
          "Failed to show a scheduled run's workspace",
        );
      });
      return revealed;
    };
  }

  /**
   * Reveals a hidden run while it waits on a permission prompt or once you message its agent. A
   * run you messaged is yours, so it is kept when it ends.
   */
  private revealRunWhenNeeded(
    agentId: string,
    reveal: () => Promise<void>,
    onPersonJoined: () => void,
  ): () => void {
    return this.agentManager.subscribe(
      (event) => {
        const personJoined =
          event.type === "agent_stream" &&
          event.event.type === "turn_started" &&
          event.event.origin?.kind === "human";
        if (personJoined) onPersonJoined();
        if (
          personJoined ||
          (event.type === "agent_state" && event.agent.pendingPermissions.size > 0)
        ) {
          void reveal();
        }
      },
      { agentId, replayState: true },
    );
  }

  private async assertNewAgentCwdDirectory(cwd: string): Promise<void> {
    try {
      const stats = await stat(cwd);
      if (!stats.isDirectory()) {
        throw new ScheduleTargetGoneError(`Working directory ${cwd} is not a directory`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new ScheduleTargetGoneError(`Working directory ${cwd} no longer exists`);
      }
      throw error;
    }
  }
}

function buildScheduleAgentConfig(
  config: Extract<ScheduleTarget, { type: "new-agent" }>["config"],
): AgentSessionConfig {
  return {
    provider: config.provider,
    cwd: config.cwd,
    modeId: config.modeId,
    model: config.model,
    thinkingOptionId: config.thinkingOptionId,
    title: config.title,
    // COMPAT(featureValues): added in v0.15.0, remove after 2027-05-01.
    providerOptions: foldFeatureValues(config).providerOptions,
    systemPrompt: config.systemPrompt,
    mcpServers: config.mcpServers as AgentSessionConfig["mcpServers"],
  };
}

function resolveScheduleAgentTitle(
  config: Extract<ScheduleTarget, { type: "new-agent" }>["config"],
  prompt: string,
): string {
  return (
    resolveCreateAgentTitles({
      configTitle: config.title,
      initialPrompt: prompt,
    }).provisionalTitle ?? ""
  );
}

function formatScheduleProviderModel(
  config: Extract<ScheduleTarget, { type: "new-agent" }>["config"],
): string {
  return formatProviderModel(config.provider, config.model);
}
