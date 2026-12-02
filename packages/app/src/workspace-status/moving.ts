import type {
  PluginWorkspaceAgentCard,
  PluginWorkspaceInProgressEntry,
} from "@getpaseo/plugin/client";

/**
 * Whether a plugin's in-progress entry is moving. Overview flags entries that aren't, and the sidebar
 * groups a workspace by them; both read this one rule so they never disagree.
 */

/** An entry unchanged this long, with nothing else moving it, is "not moving". */
export const NOTHING_MOVING_AFTER_MS = 10 * 60_000;

/** What the caller sees moving: agents' turns and live work in the workspace. */
export interface TurnMovement {
  /** Agents that run a turn; an entry held by one of them moves. */
  runningAgentIds: ReadonlySet<string>;
  /** Live work in the workspace that could report back (a background shell, a monitor). */
  liveWork: boolean;
  now: number;
}

export interface MovementContext extends TurnMovement {
  /** Agents whose status card is live (`liveCardAgentIds`); an entry held by one of them moves. */
  liveCardAgentIds: ReadonlySet<string>;
}

/**
 * Agents whose status card says their work is live: a descendant agent still runs, on this host or
 * a connected one, or children run elsewhere while the card waits. Only the status plugin sees
 * those, so the cards carry it.
 */
export function liveCardAgentIds(
  items: readonly { cards?: readonly PluginWorkspaceAgentCard[] }[],
): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    for (const card of item.cards ?? []) {
      if (card.live || (card.liveChildren?.length ?? 0) > 0) ids.add(card.agentId);
    }
  }
  return ids;
}

/** The full movement context for a workspace's summary items: the caller's view plus their cards. */
export function movementOf(
  items: readonly { cards?: readonly PluginWorkspaceAgentCard[] }[],
  turn: TurnMovement,
): MovementContext {
  return { ...turn, liveCardAgentIds: liveCardAgentIds(items) };
}

/**
 * Something moves this entry: its agent runs a turn or its card is live, live work could report
 * back, something outside watches it, or it changed within `NOTHING_MOVING_AFTER_MS`.
 */
export function isEntryMoving(
  entry: PluginWorkspaceInProgressEntry,
  ctx: MovementContext,
): boolean {
  if (entry.agentId && ctx.runningAgentIds.has(entry.agentId)) return true;
  if (entry.agentId && ctx.liveCardAgentIds.has(entry.agentId)) return true;
  if (ctx.liveWork || entry.watched) return true;
  return ctx.now - entry.updatedAt <= NOTHING_MOVING_AFTER_MS;
}

/**
 * The earliest moment after `now` at which one of `entries` stops moving by age alone, so a caller
 * can re-evaluate then instead of on a fixed tick. Entries whose agent's card is live don't stop
 * by age; the card changing re-evaluates them. Null when none will.
 */
export function nextNothingMovingAt(
  entries: Iterable<PluginWorkspaceInProgressEntry>,
  now: number,
  liveCards: ReadonlySet<string> = new Set(),
): number | null {
  let next: number | null = null;
  for (const entry of entries) {
    if (entry.watched || (entry.agentId && liveCards.has(entry.agentId))) continue;
    const at = entry.updatedAt + NOTHING_MOVING_AFTER_MS + 1;
    if (at > now && (next === null || at < next)) next = at;
  }
  return next;
}
