import { findQuietTurns, type QuietTurnItem } from "@getpaseo/protocol/quiet-turn";
import { summarizeToolCalls } from "@/tool-calls/detail-level/overview/model";
import { getStreamItemMessageId, type StreamItem, type TurnSummaryItem } from "@/types/stream";

interface QuietTurnFoldInput {
  /** Source rows, before plugins and tool-call grouping replace any. */
  tail: StreamItem[];
  isLatestTurnOpen: boolean;
  /** Shared with turn collapse. A quiet turn's host is its first row. */
  expandedHostIds: ReadonlySet<string>;
}

interface QuietTurnFold {
  tail: StreamItem[];
  /** The host to open to reveal a folded message. */
  hostIdByFoldedMessageId: ReadonlyMap<string, string>;
  /** The line that replaced a row, for keeping the reading position. */
  rowIdByHiddenItemId: ReadonlyMap<string, string>;
}

const NO_TOOLS = summarizeToolCalls([]);
const EMPTY: ReadonlyMap<string, string> = new Map();

function quietTurnItem(item: StreamItem): QuietTurnItem {
  switch (item.kind) {
    case "user_message":
      return { type: "user_message", automated: item.automated };
    case "assistant_message":
      return { type: "assistant_message", text: item.text, messageId: item.messageId };
    case "tool_call":
      if (item.payload.source !== "agent") return { type: "tool_call" };
      return {
        type: "tool_call",
        name: item.payload.data.name,
        agentMessage: item.payload.data.agentMessage,
        metadata: item.payload.data.metadata,
      };
    case "notification":
      return { type: item.sourceType, level: item.level };
    default:
      return { type: item.kind };
  }
}

/**
 * Replaces each finished turn that brought no news with one line that opens it. The result keeps its
 * identity while its input does, so live text doesn't rebuild the history below it.
 */
export function createQuietTurnFold(): (input: QuietTurnFoldInput) => QuietTurnFold {
  let previousInput: QuietTurnFoldInput | undefined;
  let previous: QuietTurnFold | undefined;
  let lines = new Map<string, TurnSummaryItem>();

  function line(host: StreamItem, expanded: boolean): TurnSummaryItem {
    const existing = lines.get(host.id);
    if (existing?.expanded === expanded && existing.timelineCursor === host.timelineCursor) {
      return existing;
    }
    return {
      kind: "turn_summary",
      id: `quiet-turn:${host.id}`,
      ...(host.timelineCursor !== undefined ? { timelineCursor: host.timelineCursor } : {}),
      ...(host.turnId !== undefined ? { turnId: host.turnId } : {}),
      timestamp: host.timestamp,
      hostId: host.id,
      expanded,
      tools: NO_TOOLS,
      quiet: true,
    };
  }

  function fold({ tail, isLatestTurnOpen, expandedHostIds }: QuietTurnFoldInput): QuietTurnFold {
    const turns = findQuietTurns(
      tail.map((item) => ({ turnId: item.turnId, item: quietTurnItem(item) })),
    ).filter(({ end }) => end < tail.length || !isLatestTurnOpen);
    const nextLines = new Map<string, TurnSummaryItem>();
    if (turns.length === 0) {
      lines = nextLines;
      return { tail, hostIdByFoldedMessageId: EMPTY, rowIdByHiddenItemId: EMPTY };
    }
    const output: StreamItem[] = [];
    const hostIdByFoldedMessageId = new Map<string, string>();
    const rowIdByHiddenItemId = new Map<string, string>();
    let from = 0;
    for (const { start, end } of turns) {
      const host = tail[start]!;
      const expanded = expandedHostIds.has(host.id);
      const summary = line(host, expanded);
      nextLines.set(host.id, summary);
      output.push(...tail.slice(from, start), summary);
      const items = tail.slice(start, end);
      if (expanded) output.push(...items);
      for (const item of items) {
        hostIdByFoldedMessageId.set(getStreamItemMessageId(item), host.id);
        if (!expanded) rowIdByHiddenItemId.set(item.id, summary.id);
      }
      from = end;
    }
    output.push(...tail.slice(from));
    lines = nextLines;
    return { tail: output, hostIdByFoldedMessageId, rowIdByHiddenItemId };
  }

  return (input) => {
    if (
      !previous ||
      previousInput?.tail !== input.tail ||
      previousInput.isLatestTurnOpen !== input.isLatestTurnOpen ||
      previousInput.expandedHostIds !== input.expandedHostIds
    ) {
      previous = fold(input);
      previousInput = input;
    }
    return previous;
  };
}
