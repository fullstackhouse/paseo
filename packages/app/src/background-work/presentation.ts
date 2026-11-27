import type { AgentBackgroundWorkSummary } from "@getpaseo/protocol/messages";
import { countedBackgroundWork } from "@getpaseo/protocol/agent-state-bucket";
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";

/** Heartbeats have their own pill: the agent is not doing them between runs. */
export function listedBackgroundWork<T extends { kind: string }>(items: readonly T[]): T[] {
  return items.filter((item) => item.kind !== "heartbeat");
}

/**
 * What the pill counts. The agent's summary cannot tell a heartbeat from a PR watch, so only the
 * list can leave heartbeats out. Until it arrives, count running work, which never includes one.
 * If it fails, count everything so the pill and its Retry stay reachable.
 */
export function backgroundWorkCount({
  listed,
  status,
  summary,
}: {
  listed: readonly unknown[] | null;
  status: "loading" | "stale" | "ready" | "error";
  summary: AgentBackgroundWorkSummary | undefined;
}): number {
  if (listed) return listed.length;
  return status === "error" ? (summary?.count ?? 0) : countedBackgroundWork(summary);
}

export function backgroundWorkText(
  item: { description: string | null; command?: string },
  kind: string,
): { title: string; detailTitle: string; command: string | null } {
  const title = item.description ?? item.command ?? kind;
  return {
    title,
    // The detail prints the command in full, so a task titled by its command is named by its kind.
    detailTitle: item.command && title === item.command ? kind : title,
    command: item.command && item.command !== title ? item.command : null,
  };
}

export type BackgroundWorkState = "running" | "stopping" | "notRunning";

/**
 * Where a task stands, from whether the host still lists it and what a stop request is doing.
 * A task the host dropped stays on screen only while its stop is unresolved.
 */
export function backgroundWorkState({
  live,
  stopStatus,
}: {
  live: boolean;
  stopStatus?: "pending" | "error";
}): BackgroundWorkState {
  if (stopStatus === "pending") {
    return "stopping";
  }
  return live ? "running" : "notRunning";
}

/** The row's leading mark: the running ring while it runs, red once a stop could not be confirmed. */
export function backgroundWorkBucket({
  state,
  stopStatus,
}: {
  state: BackgroundWorkState;
  stopStatus?: "pending" | "error";
}): SidebarStateBucket {
  if (stopStatus === "error") {
    return "failed";
  }
  return state === "notRunning" ? "done" : "running";
}
