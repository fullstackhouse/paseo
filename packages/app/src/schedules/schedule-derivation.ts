import type { ScheduleSummary } from "@getpaseo/protocol/schedule/types";
import type { TFunction } from "i18next";
import {
  placeScheduleFolder,
  UNKNOWN_PROJECT_PLACEMENT,
  type ScheduleProjectPlacement,
} from "@/schedules/schedule-project-targets";

// Derived from existing fields only — no new protocol state. "active"/"paused"
// mirror the stored status; the rest are computed truths the daemon does not
// spell out in a single field.
export type ScheduleDerivedState = "active" | "paused" | "expired" | "finished" | "targetGone";

export type ScheduleBucket = "runnable" | "ended";

export interface ScheduleTargetAgent {
  provider: string | null;
  cwd: string | null;
  /** The project the daemon placed the agent in, when it did. */
  projectName: string | null;
}

export interface ResolvedSchedule {
  state: ScheduleDerivedState;
  bucket: ScheduleBucket;
  /** Provider glyph for the row, when known. */
  provider: string | null;
  /** The project group the row lists under; a heartbeat follows its agent. */
  project: ScheduleProjectPlacement;
}

export interface ResolveScheduleInput {
  schedule: ScheduleSummary;
  serverId: string;
  now: number;
  /** Client agent directory keyed by `${serverId}:${agentId}`. */
  agentsByKey: ReadonlyMap<string, ScheduleTargetAgent>;
  /** Known project roots keyed by `${serverId}:${cwd}`. */
  projectNameByCwd: ReadonlyMap<string, string>;
  /**
   * Whether the agent directory has finished its first load. While false we do
   * not claim an agent target is gone — absence would just be a cold cache.
   */
  agentDataLoaded: boolean;
  /** Translator for the active language; callers re-resolve when it changes. */
  t: TFunction;
}

function agentKey(serverId: string, agentId: string): string {
  return `${serverId}:${agentId}`;
}

function isExpired(schedule: ScheduleSummary, now: number): boolean {
  if (!schedule.expiresAt) {
    return false;
  }
  const expiresAt = Date.parse(schedule.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt <= now;
}

function isAgentTargetGone(input: ResolveScheduleInput): boolean {
  const { schedule, serverId, agentsByKey, agentDataLoaded } = input;
  if (schedule.target.type !== "agent" || !agentDataLoaded) {
    return false;
  }
  return !agentsByKey.has(agentKey(serverId, schedule.target.agentId));
}

function resolveProvider(input: ResolveScheduleInput): string | null {
  const { schedule, serverId, agentsByKey } = input;
  if (schedule.target.type === "agent") {
    return agentsByKey.get(agentKey(serverId, schedule.target.agentId))?.provider ?? null;
  }
  return schedule.target.config.provider;
}

function resolveProject(input: ResolveScheduleInput): ScheduleProjectPlacement {
  const { schedule, serverId, agentsByKey, projectNameByCwd } = input;
  if (schedule.target.type === "new-agent") {
    return placeScheduleFolder({ serverId, cwd: schedule.target.config.cwd, projectNameByCwd });
  }
  const agent = agentsByKey.get(agentKey(serverId, schedule.target.agentId));
  if (agent?.projectName) {
    return { name: agent.projectName, path: null, isProjectRoot: true };
  }
  if (agent?.cwd) {
    return placeScheduleFolder({ serverId, cwd: agent.cwd, projectNameByCwd });
  }
  return UNKNOWN_PROJECT_PLACEMENT;
}

// One badge, one truth. Order matters: expiry and a missing target are more
// informative than the raw "completed"/"paused" status, so they win.
function deriveState(input: ResolveScheduleInput): ScheduleDerivedState {
  const { schedule, now } = input;
  if (isExpired(schedule, now)) {
    return "expired";
  }
  if (isAgentTargetGone(input)) {
    return "targetGone";
  }
  if (schedule.status === "completed") {
    return "finished";
  }
  if (schedule.status === "paused") {
    return "paused";
  }
  return "active";
}

// A heartbeat whose agent is gone stays with the runnable ones, badged, until you delete it.
export function scheduleBucket(state: ScheduleDerivedState): ScheduleBucket {
  return state === "expired" || state === "finished" ? "ended" : "runnable";
}

export function resolveSchedule(input: ResolveScheduleInput): ResolvedSchedule {
  const state = deriveState(input);
  return {
    state,
    bucket: scheduleBucket(state),
    provider: resolveProvider(input),
    project: resolveProject(input),
  };
}
