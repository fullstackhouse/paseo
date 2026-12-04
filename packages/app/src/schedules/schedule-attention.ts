import {
  isMissedScheduleRun,
  isScheduleRunAwaitingAttention,
} from "@getpaseo/protocol/schedule/types";
import { resolveScheduleTitle } from "@/utils/schedule-format";
import { formatMessageTimestamp } from "@/utils/time";
import type { AggregatedSchedule } from "./aggregated-schedules";

/** A scheduled run waiting on you, ready for the Needs you list: finished, stopped on a permission prompt, or missed. */
export interface ScheduleAttentionItem {
  key: string;
  serverId: string;
  serverName: string;
  scheduleId: string;
  scheduleTitle: string;
  runId: string;
  reasonLabel: string;
  /** Never started because the host was off or asleep: you run it now or skip it. */
  missed: boolean;
  message: string | null;
  startedAt: string;
  /** When it started, or for a missed run when it was due. */
  startedLabel: string;
  agentId: string | null;
  workspaceId: string | null;
}

const REASON_LABELS: Record<string, string> = {
  failed: "Failed",
  permission: "Waiting for permission",
  plugin: "Needs you",
  missed: "Missed",
};

/** Unknown reasons come from a newer host; they still need you. */
function describeReason(reason: string): string {
  return REASON_LABELS[reason] ?? "Needs you";
}

/** Every unresolved run across hosts, newest first. Hosts without the feature contribute none. */
export function collectScheduleAttention(
  schedules: readonly AggregatedSchedule[],
  now: Date,
): ScheduleAttentionItem[] {
  const items: ScheduleAttentionItem[] = [];
  for (const schedule of schedules) {
    for (const run of schedule.attentionRuns ?? []) {
      if (!isScheduleRunAwaitingAttention(run) || !run.attention) continue;
      const missed = isMissedScheduleRun(run);
      items.push({
        key: `${schedule.serverId}:${schedule.id}:${run.id}`,
        serverId: schedule.serverId,
        serverName: schedule.serverName,
        scheduleId: schedule.id,
        scheduleTitle: resolveScheduleTitle(schedule),
        runId: run.id,
        reasonLabel: describeReason(run.attention.reason),
        missed,
        message: run.attention.message?.trim() || null,
        startedAt: run.startedAt,
        startedLabel: missed
          ? `Due ${formatMessageTimestamp(new Date(run.scheduledFor), now)}`
          : formatMessageTimestamp(new Date(run.startedAt), now),
        agentId: run.agentId,
        workspaceId: run.workspaceId ?? null,
      });
    }
  }
  return items.sort((left, right) => right.startedAt.localeCompare(left.startedAt));
}
