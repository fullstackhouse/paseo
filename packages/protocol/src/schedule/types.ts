import { z } from "zod";
import { AgentProviderSchema } from "../provider-manifest.js";

export const ScheduleStatusSchema = z.enum(["active", "paused", "completed"]);
export type ScheduleStatus = z.infer<typeof ScheduleStatusSchema>;

export const ScheduleCadenceSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("every"),
    everyMs: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("cron"),
    expression: z.string().trim().min(1),
    timezone: z.string().trim().min(1).optional(),
  }),
]);
export type ScheduleCadence = z.infer<typeof ScheduleCadenceSchema>;

export const ScheduleTargetSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("agent"),
    agentId: z.guid(),
  }),
  z.object({
    type: z.literal("new-agent"),
    config: z.object({
      provider: AgentProviderSchema,
      cwd: z.string().trim().min(1),
      modeId: z.string().trim().min(1).optional(),
      model: z.string().trim().min(1).optional(),
      thinkingOptionId: z.string().trim().min(1).optional(),
      archiveOnFinish: z.boolean().optional(),
      isolation: z.enum(["local", "worktree"]).optional(),
      title: z.string().trim().min(1).nullable().optional(),
      providerOptions: z.record(z.string(), z.unknown()).optional(),
      // COMPAT(featureValues): added in v0.15.0, remove after 2027-05-01. Folded into providerOptions.
      featureValues: z.record(z.string(), z.unknown()).optional(),
      systemPrompt: z.string().optional(),
      mcpServers: z.record(z.string(), z.unknown()).optional(),
    }),
  }),
]);
export type ScheduleTarget = z.infer<typeof ScheduleTargetSchema>;

// COMPAT(scheduleRunAttention): FSH-only, added after v0.15.4, remove gate after 2027-05-16.
// A run that needs a human: a finished one, or a running one that waits on a permission prompt
// (resolved once the prompt is answered). `reason` stays a string so new reasons don't break old
// parsers; known values are in SCHEDULE_RUN_ATTENTION_REASONS. `resolvedAt` is set once the
// human dismisses it or archives the run's workspace.
export const ScheduleRunAttentionSchema = z.object({
  reason: z.string(),
  message: z.string().nullable(),
  resolvedAt: z.string().nullable(),
});
export type ScheduleRunAttention = z.infer<typeof ScheduleRunAttentionSchema>;

// "missed": the host was off or asleep when the run was due, so it never started. Running the
// schedule (Run now, or its next slot) resolves it; dismissing it skips the run.
export const SCHEDULE_RUN_ATTENTION_REASONS = ["failed", "permission", "plugin", "missed"] as const;
export type ScheduleRunAttentionReason = (typeof SCHEDULE_RUN_ATTENTION_REASONS)[number];

export const ScheduleRunSchema = z.object({
  id: z.string(),
  scheduledFor: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  status: z.enum(["running", "succeeded", "failed"]),
  agentId: z.guid().nullable(),
  workspaceId: z.string().nullable().optional(),
  output: z.string().nullable(),
  error: z.string().nullable(),
  attention: ScheduleRunAttentionSchema.nullable().optional(),
});
export type ScheduleRun = z.infer<typeof ScheduleRunSchema>;

/** A run, finished or waiting on a permission prompt, whose attention is unresolved. */
export function isScheduleRunAwaitingAttention(run: ScheduleRun): boolean {
  return run.attention != null && run.attention.resolvedAt === null;
}

/** A run that never started because the host was off or asleep when it was due. */
export function isMissedScheduleRun(run: ScheduleRun): boolean {
  return run.attention?.reason === "missed";
}

export const StoredScheduleSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  prompt: z.string().min(1),
  cadence: ScheduleCadenceSchema,
  target: ScheduleTargetSchema,
  status: ScheduleStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
  pausedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  maxRuns: z.number().int().positive().nullable(),
  runs: z.array(ScheduleRunSchema),
});
export type StoredSchedule = z.infer<typeof StoredScheduleSchema>;

export const ScheduleSummarySchema = StoredScheduleSchema.omit({
  runs: true,
}).extend({
  // COMPAT(scheduleRunAttention): runs whose attention is unresolved, newest last.
  attentionRuns: z.array(ScheduleRunSchema).optional(),
});
export type ScheduleSummary = z.infer<typeof ScheduleSummarySchema>;

type ScheduleTitleFields = Pick<StoredSchedule, "name" | "prompt" | "target">;

export function scheduleProductName(schedule: ScheduleTitleFields): "Heartbeat" | "Schedule" {
  return schedule.target.type === "agent" ? "Heartbeat" : "Schedule";
}

export function resolveScheduleTitle(schedule: ScheduleTitleFields): string {
  const name = schedule.name?.trim();
  if (name) {
    return name;
  }
  if (schedule.target.type === "new-agent") {
    const configTitle = schedule.target.config.title?.trim();
    if (configTitle) {
      return configTitle;
    }
  }
  const firstPromptLine = schedule.prompt
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstPromptLine || `Untitled ${scheduleProductName(schedule).toLowerCase()}`;
}

export interface CreateScheduleInput {
  name?: string | null;
  prompt: string;
  cadence: ScheduleCadence;
  target: ScheduleTarget;
  maxRuns?: number | null;
  expiresAt?: string | null;
  runOnCreate?: boolean | null;
}

export interface UpdateScheduleNewAgentConfig {
  provider?: string;
  model?: string | null;
  modeId?: string | null;
  thinkingOptionId?: string | null;
  archiveOnFinish?: boolean;
  isolation?: "local" | "worktree";
  cwd?: string;
}

export interface UpdateScheduleInput {
  id: string;
  name?: string | null;
  prompt?: string;
  cadence?: ScheduleCadence;
  newAgentConfig?: UpdateScheduleNewAgentConfig;
  maxRuns?: number | null;
  expiresAt?: string | null;
}

/** What a run that reached its agent can need you for. A missed run never got that far. */
export interface ScheduleRunAttentionInput {
  reason: Exclude<ScheduleRunAttentionReason, "missed">;
  message: string | null;
}

export interface ScheduleExecutionResult {
  agentId: string | null;
  output: string | null;
  attention?: ScheduleRunAttentionInput | null;
}
