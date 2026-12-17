import { continuesTimelineTurn, isTimelineTurnTrigger } from "./timeline-turn.js";

/**
 * An agent's whole reply to an automated message that brought no news. Readable on purpose: an app
 * without quiet turns, and a turn that may not fold, show it as it is.
 */
export const NO_UPDATE_REPLY = "[no update]";

/** Ends every automated message Paseo delivers, so any provider's agent knows the reply. */
export const NO_UPDATE_INSTRUCTION = `This is an automated message. If it changes nothing the user needs to know, make your whole reply exactly ${NO_UPDATE_REPLY}: Paseo folds this turn and keeps your previous answer visible, so don't repeat it. If something changed, reply with only what is new. Never use it when the user or another agent wrote to you in this turn, when you changed an ask, or when something failed.`;

/** The same rule for background task notifications, which the provider writes itself. */
export const NO_UPDATE_TASK_INSTRUCTION = `When only a background task notification woke you, and it changes nothing the user needs to know, make your whole reply exactly ${NO_UPDATE_REPLY}: Paseo folds that turn and keeps your previous answer visible, so don't repeat it. If something changed, reply with only what is new. Never use it when the user or another agent wrote to you in that turn, when you changed an ask, or when something failed.`;

/**
 * A provider subagent's report that woke the main session. Its card in the subagent track already
 * shows it, so the app draws no row; the row exists so a no-update reply to it folds.
 */
export function markSubagentTaskNotification<Item extends { metadata?: Record<string, unknown> }>(
  item: Item,
): Item {
  return { ...item, metadata: { ...item.metadata, subagentTask: true } };
}

export function isSubagentTaskNotification(item: {
  name?: string;
  metadata?: Record<string, unknown>;
}): boolean {
  return item.name === "task_notification" && item.metadata?.subagentTask === true;
}

/**
 * A child agent's finish that left background work running, so another notice follows. Nobody wrote
 * it, so a no-update reply to it folds like any automated message. Its final notice still doesn't.
 */
export function markInterimAgentFinish<Item extends { metadata?: Record<string, unknown> }>(
  item: Item,
): Item {
  return { ...item, metadata: { ...item.metadata, interimFinish: true } };
}

function isInterimAgentFinish(item: QuietTurnItem): boolean {
  return item.name === "agent_finished" && item.metadata?.interimFinish === true;
}

/** The parts of a timeline item the rule reads. Stored items and the app's rows both fit. */
export interface QuietTurnItem {
  type: string;
  text?: string;
  messageId?: string;
  /** user_message: a plugin marked it automated. */
  automated?: boolean;
  /** tool_call */
  name?: string;
  agentMessage?: unknown;
  metadata?: Record<string, unknown>;
  /** notification */
  level?: string;
}

export interface QuietTurnRow {
  turnId?: string;
  item: QuietTurnItem;
}

/** Rows `start` (inclusive) to `end` (exclusive). */
export interface TurnRange {
  start: number;
  end: number;
}

// Providers join the server and tool name differently (`mcp__asks__ask_update`, `asks.ask_update`).
// Matched by name because provider history, which chats are rebuilt from, keeps nothing else.
const ASK_CHANGE = /(?:^|[^a-z])ask_(?:create|update|resolve)$/;

/** A message no person or agent wrote, which the agent may answer with no update. */
function isAutomatedTrigger(item: QuietTurnItem): boolean {
  if (item.type === "user_message") return item.automated === true;
  return (
    item.type === "tool_call" &&
    (item.name === "change_request_update" ||
      item.name === "task_notification" ||
      isInterimAgentFinish(item))
  );
}

function blocksQuiet(item: QuietTurnItem): boolean {
  switch (item.type) {
    case "error":
      return true;
    case "notification":
      return item.level === "error";
    case "tool_call":
      if (ASK_CHANGE.test(item.name ?? "")) return true;
      return isTimelineTurnTrigger({ ...item, name: item.name }) && !isInterimAgentFinish(item);
    case "user_message":
      return item.automated !== true;
    default:
      return false;
  }
}

/**
 * Provider history has no turn ids, and its update and task rows start no turn by themselves. They
 * do once the agent has replied; before that they arrived while it was still working.
 */
function startsTurn(previous: QuietTurnRow, next: QuietTurnRow): boolean {
  const startsWithoutIds =
    isTimelineTurnTrigger(next.item) ||
    (isAutomatedTrigger(next.item) && previous.item.type === "assistant_message");
  return !continuesTimelineTurn(previous.turnId, next.turnId, startsWithoutIds);
}

function splitTurns(rows: readonly QuietTurnRow[]): TurnRange[] {
  const turns: TurnRange[] = [];
  let start = 0;
  for (let index = 1; index <= rows.length; index += 1) {
    if (index < rows.length && !startsTurn(rows[index - 1]!, rows[index]!)) continue;
    turns.push({ start, end: index });
    start = index;
  }
  return turns;
}

/** The last reply's rows; one reply can span several rows that share a message id. */
function lastReply(rows: readonly QuietTurnRow[], turn: TurnRange): TurnRange | null {
  let end = turn.end;
  while (end > turn.start && rows[end - 1]!.item.type !== "assistant_message") end -= 1;
  if (end === turn.start) return null;
  let start = end - 1;
  while (start > turn.start) {
    const previous = rows[start - 1]!.item;
    const { messageId } = rows[start]!.item;
    if (previous.type !== "assistant_message" || messageId !== previous.messageId) break;
    start -= 1;
  }
  return { start, end };
}

function isNoUpdate(rows: readonly QuietTurnRow[], reply: TurnRange | null): reply is TurnRange {
  if (!reply) return false;
  const text = rows
    .slice(reply.start, reply.end)
    .map(({ item }) => item.text ?? "")
    .join("");
  return isNoUpdateReply(text);
}

export function isNoUpdateReply(text: string): boolean {
  return text.trim() === NO_UPDATE_REPLY;
}

function isQuiet(rows: readonly QuietTurnRow[], turn: TurnRange): boolean {
  // A turn without a prompt row, such as the one a permission answer starts, may be the user's.
  if (!isAutomatedTrigger(rows[turn.start]!.item)) return false;
  for (let index = turn.start; index < turn.end; index += 1) {
    if (blocksQuiet(rows[index]!.item)) return false;
  }
  return isNoUpdate(rows, lastReply(rows, turn));
}

/**
 * The turns that brought no news: only automated messages prompted them, they changed no ask, hit no
 * error, and ended in exactly NO_UPDATE_REPLY. Worked out from the timeline alone, so the daemon and
 * the app agree, also on a chat rebuilt from provider history. The caller leaves out a running turn.
 */
export function findQuietTurns(rows: readonly QuietTurnRow[]): TurnRange[] {
  if (!rows.some(({ item }) => item.type === "assistant_message" && item.text?.includes("]"))) {
    return [];
  }
  return splitTurns(rows).filter((turn) => isQuiet(rows, turn));
}

export function isLatestTurnQuiet(rows: readonly QuietTurnRow[]): boolean {
  const turn = splitTurns(rows).at(-1);
  return turn !== undefined && isQuiet(rows, turn);
}

/**
 * The rows an agent's last answer is read from: without quiet turns, and without a no-update reply
 * that follows a real one in the same turn. A turn whose only reply is NO_UPDATE_REPLY and that may
 * not fold keeps it, so whoever prompted it doesn't read an older answer as the reply.
 */
export function withoutNoUpdates<Row extends QuietTurnRow>(rows: readonly Row[]): Row[] {
  return splitTurns(rows).flatMap((turn) => {
    if (isQuiet(rows, turn)) return [];
    const reply = lastReply(rows, turn);
    const turnRows = rows.slice(turn.start, turn.end);
    if (!isNoUpdate(rows, reply)) return turnRows;
    if (!lastReply(rows, { start: turn.start, end: reply.start })) return turnRows;
    return rows.slice(turn.start, reply.start).concat(rows.slice(reply.end, turn.end));
  });
}
