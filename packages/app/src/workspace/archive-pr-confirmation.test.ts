import { describe, expect, it } from "vitest";
import {
  answerArchivePrConfirmation,
  getArchivePrConfirmation,
  requestArchivePrConfirmation,
} from "./archive-pr-confirmation";

const INPUT = { workspaceName: "Warranty badge", reasons: [], pullRequests: [], canClose: true };

describe("archive PR confirmation", () => {
  it("resolves with the answer and closes", async () => {
    const decision = requestArchivePrConfirmation(INPUT);
    const request = getArchivePrConfirmation();
    expect(request?.workspaceName).toBe("Warranty badge");
    answerArchivePrConfirmation(request!.id, { kind: "archive" });
    await expect(decision).resolves.toEqual({ kind: "archive" });
    expect(getArchivePrConfirmation()).toBeNull();
  });

  it("cancels the open request when a newer one opens", async () => {
    const first = requestArchivePrConfirmation(INPUT);
    const firstId = getArchivePrConfirmation()!.id;
    const second = requestArchivePrConfirmation(INPUT);
    await expect(first).resolves.toEqual({ kind: "cancel" });
    // A late answer to the first request doesn't touch the second.
    answerArchivePrConfirmation(firstId, { kind: "archive" });
    const secondId = getArchivePrConfirmation()!.id;
    expect(secondId).not.toBe(firstId);
    answerArchivePrConfirmation(secondId, { kind: "cancel" });
    await expect(second).resolves.toEqual({ kind: "cancel" });
  });
});
