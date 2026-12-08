import { describe, expect, it } from "vitest";
import { settleRollup, type RolledUpCheck } from "./github-change-requests.js";

const job = (
  name: string,
  run: number | null,
  state: RolledUpCheck["check"]["state"],
  failing = state === "failed",
): RolledUpCheck => ({
  check: { id: `${name}-${run}`, name, state },
  job: run === null ? null : JSON.stringify(["Auto-merge", name]),
  run,
  failing,
});

describe("settleRollup", () => {
  it("drops a job a newer run of its workflow replaced, and passes when nothing else fails", () => {
    const settled = settleRollup("FAILURE", [
      job("automerge", 10, "neutral", true),
      job("automerge", 11, "neutral"),
      job("withdraw", 10, "passed"),
      job("withdraw", 11, "passed"),
    ]);
    expect(settled.checksState).toBe("passed");
    expect(settled.checks.map((check) => check.id)).toEqual(["automerge-11", "withdraw-11"]);
  });

  it("stays failed when the newest run's job failed or was cancelled", () => {
    expect(
      settleRollup("FAILURE", [job("test", 10, "passed"), job("test", 11, "failed")]).checksState,
    ).toBe("failed");
    expect(
      settleRollup("FAILURE", [job("test", 10, "passed"), job("test", 11, "neutral", true)])
        .checksState,
    ).toBe("failed");
  });

  it("is pending when the newest run is still going", () => {
    expect(
      settleRollup("FAILURE", [job("test", 10, "neutral", true), job("test", 11, "pending")])
        .checksState,
    ).toBe("pending");
  });

  it("keeps GitHub's state when nothing was replaced", () => {
    expect(settleRollup("FAILURE", [job("lint", null, "neutral", true)]).checksState).toBe(
      "failed",
    );
    expect(
      settleRollup("PENDING", [job("test", 10, "passed"), job("test", 11, "passed")]).checksState,
    ).toBe("pending");
  });
});
