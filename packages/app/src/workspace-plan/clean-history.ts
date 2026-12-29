import type { PluginStatusHistory, PluginStatusTimelineEvent } from "@getpaseo/plugin/client";
import { cleanMilestones, STATUS_STATES } from "@/plugins/workspace-summary/store";

/**
 * One page of history as a plugin answered it. Drops malformed events and updates one by one, and
 * throws on an answer that is no history at all, so the human gets Try again.
 */
export function cleanHistory(page: unknown): PluginStatusHistory {
  const source = record(page);
  if (!source || !Array.isArray(source.timeline) || !Array.isArray(source.updates)) {
    throw new Error("The plugin sent no history");
  }
  const { agentId, before } = source;
  return {
    agentId: typeof agentId === "string" ? agentId : null,
    timeline: source.timeline.flatMap(cleanEvent),
    ...(source.earlierMissing === true ? { earlierMissing: true } : {}),
    updates: source.updates.flatMap(cleanUpdate),
    before: isTime(before) && before > 0 ? before : null,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function text(value: unknown): string | null {
  return (typeof value === "string" && value.trim()) || null;
}

function cleanUpdate(value: unknown): PluginStatusHistory["updates"] {
  const update = record(value);
  const summary = text(update?.summary);
  if (!update || !summary || !isTime(update.at) || !STATUS_STATES.has(update.state)) return [];
  const state = update.state as PluginStatusHistory["updates"][number]["state"];
  return [{ at: update.at, state, summary }];
}

function cleanEvent(value: unknown): PluginStatusTimelineEvent[] {
  const event = record(value);
  if (!event || !isTime(event.at)) return [];
  const { at, kind } = event;
  switch (kind) {
    case "start": {
      const goal = text(event.goal);
      return [goal ? { kind, at, goal } : { kind, at }];
    }
    case "goal": {
      const goal = text(event.goal);
      return goal ? [{ kind, at, goal }] : [];
    }
    case "finished": {
      const [milestone] = cleanMilestones([event.milestone]);
      if (!milestone) return [];
      return [
        event.earlier === true ? { kind, at, milestone, earlier: true } : { kind, at, milestone },
      ];
    }
    case "reopened":
      return cleanMilestones([event.milestone]).map((milestone) => ({ kind, at, milestone }));
    case "added":
    case "dropped": {
      const milestones = cleanMilestones(event.milestones);
      return milestones.length > 0 ? [{ kind, at, milestones }] : [];
    }
    default:
      // A newer plugin may send kinds this app doesn't know.
      return [];
  }
}
