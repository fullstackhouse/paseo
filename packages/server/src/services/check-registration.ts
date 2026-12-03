import { z } from "zod";
import type { ChangeRequestStatus } from "./change-request-source.js";

/**
 * How long after a new head is first seen a check the previous head ran may still be missing.
 *
 * GitHub registers a workflow's check runs only once the run is created, which can take minutes
 * after a push (queued runners, slow webhooks). Until then the rollup covers only the checks that
 * did register, so a quick app check finishing first makes the whole rollup read SUCCESS while CI
 * has not started. The cap keeps a check the new head will never run (a path filter, a removed
 * workflow) from holding the PR as pending for good.
 */
export const CHECK_REGISTRATION_GRACE_MS = 10 * 60_000;

export const checkBaselineSchema = z.object({
  headSha: z.string(),
  /** Check names the previous heads ran, which this head is expected to run too. */
  expected: z.array(z.string()),
  /** When this head was first seen. */
  since: z.number(),
});
export type CheckBaseline = z.infer<typeof checkBaselineSchema>;

type CheckedStatus = Pick<ChangeRequestStatus, "headSha" | "checksState" | "checks">;

interface HoldUnregisteredChecksInput<T extends CheckedStatus> {
  baseline: CheckBaseline | null;
  /** The status last accepted for this change request, if any. */
  previous: CheckedStatus | null;
  next: T;
  at: number;
}

interface HoldUnregisteredChecksResult<T extends CheckedStatus> {
  next: T;
  baseline: CheckBaseline;
}

/**
 * Reads passing checks as pending while checks the previous head ran have not shown up on the new
 * head yet, for up to `CHECK_REGISTRATION_GRACE_MS` after the new head is first seen.
 */
export function holdUnregisteredChecks<T extends CheckedStatus>({
  baseline,
  previous,
  next,
  at,
}: HoldUnregisteredChecksInput<T>): HoldUnregisteredChecksResult<T> {
  const current =
    baseline?.headSha === next.headSha ? baseline : nextBaseline({ baseline, previous, next, at });
  if (next.checksState !== "passed" || at - current.since >= CHECK_REGISTRATION_GRACE_MS) {
    return { next, baseline: current };
  }
  const registered = new Set(next.checks.map((check) => check.name));
  const missing = current.expected.some((name) => !registered.has(name));
  return { next: missing ? { ...next, checksState: "pending" } : next, baseline: current };
}

function nextBaseline({
  baseline,
  previous,
  next,
  at,
}: HoldUnregisteredChecksInput<CheckedStatus>): CheckBaseline {
  if (!previous || previous.headSha === next.headSha) {
    return { headSha: next.headSha, expected: [], since: at };
  }
  // A head pushed before the previous one's CI registered still expects what that CI ran.
  const carried = baseline?.headSha === previous.headSha ? baseline.expected : [];
  const expected = new Set([...carried, ...previous.checks.map((check) => check.name)]);
  return { headSha: next.headSha, expected: [...expected], since: at };
}
