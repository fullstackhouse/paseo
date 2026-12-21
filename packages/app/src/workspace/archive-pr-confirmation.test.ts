import { describe, expect, it } from "vitest";
import type { ArchiveOpenPullRequest } from "./archive-open-pr";
import {
  answerArchivePrConfirmation,
  archivePrTickKey,
  countTicked,
  getArchivePrConfirmation,
  requestArchivePrConfirmation,
  tickedPullRequests,
  type ArchivePrGroup,
} from "./archive-pr-confirmation";

const INPUT = { title: 'Archive "Warranty badge"?', reasons: [], groups: [] };

function pr(number: number): ArchiveOpenPullRequest {
  const url = `https://github.com/acme/shop/pull/${number}`;
  return {
    key: url,
    number,
    url,
    forge: "github",
    ref: `#${number}`,
    title: null,
    facts: "",
    tone: "muted",
  };
}

describe("archive PR confirmation", () => {
  it("resolves with the answer and closes", async () => {
    const decision = requestArchivePrConfirmation(INPUT);
    const request = getArchivePrConfirmation();
    expect(request?.title).toBe('Archive "Warranty badge"?');
    answerArchivePrConfirmation(request!.id, { kind: "confirm", ticked: new Map() });
    await expect(decision).resolves.toEqual({ kind: "confirm", ticked: new Map() });
    expect(getArchivePrConfirmation()).toBeNull();
  });

  it("cancels the open request when a newer one opens", async () => {
    const first = requestArchivePrConfirmation(INPUT);
    const firstId = getArchivePrConfirmation()!.id;
    const second = requestArchivePrConfirmation(INPUT);
    await expect(first).resolves.toEqual({ kind: "cancel" });
    // A late answer to the first request doesn't touch the second.
    answerArchivePrConfirmation(firstId, { kind: "confirm", ticked: new Map() });
    const secondId = getArchivePrConfirmation()!.id;
    expect(secondId).not.toBe(firstId);
    answerArchivePrConfirmation(secondId, { kind: "cancel" });
    await expect(second).resolves.toEqual({ kind: "cancel" });
  });
});

function numbers(prs: readonly ArchiveOpenPullRequest[]): number[] {
  return prs.map((row) => row.number);
}

describe("tickedPullRequests", () => {
  const groups: ArchivePrGroup[] = [
    {
      key: "srv:ws-1",
      heading: "Badge",
      pullRequests: [pr(318), pr(319), pr(320)],
      closeBlock: null,
    },
    { key: "srv:ws-2", heading: "Cart", pullRequests: [pr(318)], closeBlock: null },
    { key: "srv:ws-3", heading: "Docs", pullRequests: [pr(402)], closeBlock: "noAgent" },
  ];

  it("groups the ticked PRs by workspace, in list order (A4-s3, A4-s6)", () => {
    const ticked = tickedPullRequests(
      { groups },
      new Set([
        archivePrTickKey("srv:ws-1", pr(320).key),
        archivePrTickKey("srv:ws-1", pr(318).key),
        archivePrTickKey("srv:ws-2", pr(318).key),
      ]),
    );
    expect([...ticked].map(([key, prs]) => [key, numbers(prs)])).toEqual([
      ["srv:ws-1", [318, 320]],
      ["srv:ws-2", [318]],
    ]);
    expect(countTicked(ticked)).toBe(3);
  });

  it("drops ticks in a workspace whose agent can't close them", () => {
    const ticked = tickedPullRequests(
      { groups },
      new Set([archivePrTickKey("srv:ws-3", pr(402).key)]),
    );
    expect(ticked.size).toBe(0);
  });
});
