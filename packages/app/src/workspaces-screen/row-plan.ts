import { derivePlan, type WorkspacePlan } from "@/workspace-plan/plan";
import type { WorkspaceRow } from "./model";

/** An agent marks the steps it leaves to the human this way in its card. */
const YOUR_STEP = /^you\s*[:–—-]/i;

/**
 * The plan a row shows: the last finished and the first remaining result. An agent that only waits
 * for you says so three times: in what it asks, as what happens now, and as the first steps left.
 * The row says it once, as your move. A step beyond the number of asks isn't one of them, so it stays.
 */
export function rowPlan(
  row: Pick<WorkspaceRow, "status" | "moves" | "movesAreAsks">,
): WorkspacePlan | null {
  const { status, moves, movesAreAsks } = row;
  if (!status) return null;
  if (!movesAreAsks || status.state !== "waiting_on_you") return derivePlan(status, 1);
  const { now: _waiting, next, ...rest } = status;
  let asked = moves.length;
  const left = next?.filter((step) => !YOUR_STEP.test(step) || asked-- <= 0);
  return derivePlan({ ...rest, ...(left ? { next: left } : {}) }, 1);
}
