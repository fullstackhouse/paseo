import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import type {
  ScheduleTarget,
  StoredSchedule,
  UpdateScheduleNewAgentConfig,
} from "@getpaseo/protocol/schedule/types";
import { foldFeatureValues } from "../agent/option-controls.js";

type NewAgentTarget = Extract<ScheduleTarget, { type: "new-agent" }>;
type NewAgentConfig = NewAgentTarget["config"];

const PATCHABLE_LAUNCH_FIELDS = ["provider", "model", "modeId", "thinkingOptionId"] as const;

/** The profile a schedule follows was deleted, so nothing says which model its run should use. */
export class ScheduleProfileMissingError extends Error {
  constructor(profileId: string) {
    super(
      `Agent profile ${profileId} no longer exists on this host. Pick another profile or a model for this schedule.`,
    );
    this.name = "ScheduleProfileMissingError";
  }
}

function trimmed(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

/**
 * The profile decides everything it can hold; a value it leaves out falls to the provider's
 * default, not to the copy the schedule keeps. Where and how a run is isolated stays the schedule's.
 */
function applyProfile(config: NewAgentConfig, profile: AgentProfile): NewAgentConfig {
  const options = foldFeatureValues({
    providerOptions: profile.options,
    featureValues: profile.featureValues,
  }).providerOptions;
  const launch = {
    model: trimmed(profile.model),
    modeId: trimmed(profile.modeId),
    thinkingOptionId: trimmed(profile.thinkingOptionId),
    systemPrompt: trimmed(profile.systemPrompt),
    providerOptions: options,
    featureValues: undefined,
  };
  const merged = { ...config, ...launch, provider: profile.provider };
  // Left out rather than undefined: stored schedules are compared and written as JSON.
  for (const key of Object.keys(launch) as (keyof typeof launch)[]) {
    if (merged[key] === undefined) delete merged[key];
  }
  return merged;
}

/** The config a run starts with: the followed profile's current values, or an error without it. */
export function resolveProfileConfig(
  config: NewAgentConfig,
  profiles: readonly AgentProfile[],
): NewAgentConfig {
  if (!config.profileId) return config;
  const profile = profiles.find((entry) => entry.id === config.profileId);
  if (!profile) throw new ScheduleProfileMissingError(config.profileId);
  return applyProfile(config, profile);
}

export function resolveProfileTarget(
  target: ScheduleTarget,
  profiles: readonly AgentProfile[],
): ScheduleTarget {
  if (target.type !== "new-agent") return target;
  return { ...target, config: resolveProfileConfig(target.config, profiles) };
}

/** The config readers see. With its profile gone it keeps the last values it copied. */
export function showProfileConfig(
  config: NewAgentConfig,
  profiles: readonly AgentProfile[],
): NewAgentConfig {
  const profile = profiles.find((entry) => entry.id === config.profileId);
  return profile ? applyProfile(config, profile) : config;
}

export function withCurrentProfile(
  schedule: StoredSchedule,
  profiles: readonly AgentProfile[],
): StoredSchedule {
  const { target } = schedule;
  if (target.type !== "new-agent" || !target.config.profileId) return schedule;
  return { ...schedule, target: { ...target, config: showProfileConfig(target.config, profiles) } };
}

/**
 * Whether a patch that names no profile sets a launch value itself, which stops the schedule from
 * following its profile. A client that doesn't know profiles sends back the values it was shown;
 * those change nothing.
 */
export function patchLeavesProfile(
  current: NewAgentConfig,
  patch: UpdateScheduleNewAgentConfig,
): boolean {
  if (!current.profileId || patch.profileId !== undefined) return false;
  return PATCHABLE_LAUNCH_FIELDS.some(
    (field) =>
      patch[field] !== undefined &&
      (trimmed(patch[field] ?? undefined) ?? null) !== (current[field] ?? null),
  );
}
