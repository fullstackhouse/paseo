import { describe, expect, it } from "vitest";
import {
  findQuietTurns,
  isLatestTurnQuiet,
  markInterimAgentFinish,
  NO_UPDATE_REPLY,
  withoutNoUpdates,
  type QuietTurnItem,
  type QuietTurnRow,
} from "./quiet-turn.js";

const human: QuietTurnItem = { type: "user_message", text: "Fix it" };
const reminder: QuietTurnItem = { type: "user_message", text: "[asks] …", automated: true };
const prUpdate: QuietTurnItem = { type: "tool_call", name: "change_request_update" };
const taskDone: QuietTurnItem = { type: "tool_call", name: "task_notification" };
const childFinished: QuietTurnItem = { type: "tool_call", name: "agent_finished" };
const childStillWorking = markInterimAgentFinish(childFinished);
const shell: QuietTurnItem = { type: "tool_call", name: "Bash" };
const say = (text: string, messageId?: string): QuietTurnItem => ({
  type: "assistant_message",
  text,
  ...(messageId ? { messageId } : {}),
});
const quiet = say(NO_UPDATE_REPLY);

function turns(...items: QuietTurnItem[][]): QuietTurnRow[] {
  return items.flatMap((turn, index) => turn.map((item) => ({ turnId: `t${index}`, item })));
}
/** The same rows as a chat rebuilt from provider history. */
const replayed = (rows: QuietTurnRow[]): QuietTurnRow[] => rows.map(({ item }) => ({ item }));

describe("quiet turns", () => {
  it.each([
    ["an automated plugin message", reminder],
    ["a change request update", prUpdate],
    ["a background task notification", taskDone],
    ["a child agent's interim finish", childStillWorking],
  ])("folds a no-update reply to %s, live and replayed", (_name, trigger) => {
    const rows = turns([human, say("Done.")], [trigger, shell, quiet]);

    for (const version of [rows, replayed(rows)]) {
      expect(findQuietTurns(version)).toEqual([{ start: 2, end: 5 }]);
      expect(isLatestTurnQuiet(version)).toBe(true);
      expect(withoutNoUpdates(version).map(({ item }) => item)).toEqual([human, say("Done.")]);
    }
  });

  it("folds several automated messages in one turn, and turns in a row", () => {
    const rows = turns([human, say("Done.")], [prUpdate, reminder, quiet], [prUpdate, quiet]);

    expect(findQuietTurns(rows)).toEqual([
      { start: 2, end: 5 },
      { start: 5, end: 7 },
    ]);
    expect(
      findQuietTurns(replayed(turns([human, say("Done.")], [prUpdate, quiet], [prUpdate, quiet]))),
    ).toHaveLength(2);
  });

  it("reads a reply streamed in several rows", () => {
    const rows = turns([prUpdate, say("[no ", "m1"), say("update]\n", "m1")]);
    expect(isLatestTurnQuiet(rows)).toBe(true);
  });

  it.each<[string, QuietTurnItem[]]>([
    ["a typed message or ask click", [human, quiet]],
    ["a person joining an automated turn", [prUpdate, human, quiet]],
    ["an automated message joining a person's turn", [human, prUpdate, quiet]],
    [
      "another agent's message",
      [prUpdate, { type: "tool_call", name: "agent_message", agentMessage: {} }, quiet],
    ],
    ["a heartbeat", [{ type: "tool_call", name: "heartbeat" }, quiet]],
    ["a child agent's final finish", [childFinished, quiet]],
    [
      "a child agent's final finish after an interim one",
      [childStillWorking, childFinished, quiet],
    ],
    ["no prompt row, as after a permission answer", [shell, quiet]],
    ["an ask created", [prUpdate, { type: "tool_call", name: "mcp__asks__ask_create" }, quiet]],
    ["an ask updated", [prUpdate, { type: "tool_call", name: "asks.ask_update" }, quiet]],
    ["an ask resolved", [prUpdate, { type: "tool_call", name: "ask_resolve" }, quiet]],
    ["an error", [prUpdate, quiet, { type: "error", message: "x" } as QuietTurnItem]],
    ["an error notice", [prUpdate, quiet, { type: "notification", level: "error" }]],
    [
      "a system error after the reply",
      [prUpdate, quiet, say("[System Error] Provider run failed")],
    ],
    ["news before the marker", [prUpdate, say(`CI failed. ${NO_UPDATE_REPLY}`)]],
    ["a real reply", [prUpdate, say("CI failed.")]],
    ["no reply", [prUpdate, shell]],
  ])("never folds a turn with %s", (_name, items) => {
    const rows = turns([human, say("Done.")], items);
    expect(findQuietTurns(rows)).toEqual([]);
    expect(isLatestTurnQuiet(rows)).toBe(false);
  });

  it("lets a turn that only lists asks fold", () => {
    const rows = turns([reminder, { type: "tool_call", name: "mcp__asks__ask_list" }, quiet]);
    expect(isLatestTurnQuiet(rows)).toBe(true);
  });

  it("does not fold an update that arrived mid-turn in replayed history", () => {
    expect(findQuietTurns(replayed(turns([human, shell, taskDone, quiet])))).toEqual([]);
  });

  it("keeps the real answer when an update joins the turn after it", () => {
    const rows = turns([human, say("Done.", "m1"), prUpdate, say(NO_UPDATE_REPLY, "m2")]);
    expect(withoutNoUpdates(rows).map(({ item }) => item)).toEqual([
      human,
      say("Done.", "m1"),
      prUpdate,
    ]);
  });

  it("keeps the marker when it is the only answer to a person or an agent", () => {
    const rows = turns([human, say("Done.")], [human, quiet]);
    expect(withoutNoUpdates(rows)).toEqual(rows);
  });
});
