import { describe, expect, it } from "vitest";
import { findPrActivityFocus } from "./focus";
import { buildPrTimeline } from "./timeline";
import type { PrPaneActivity } from "./data";

const PR = "https://github.com/acme/app/pull/1";

function activity(overrides: Partial<PrPaneActivity> & { id: string }): PrPaneActivity {
  return {
    provider: "github",
    kind: "comment",
    author: "alice",
    avatarColor: "#8b5cf6",
    body: "body",
    age: "1h ago",
    url: `${PR}#issuecomment-1`,
    ...overrides,
  };
}

const comment = activity({ id: "c1", url: `${PR}#issuecomment-7663176150` });
const review = activity({ id: "r1", kind: "review", url: `${PR}#pullrequestreview-9` });
const nested = activity({
  id: "rc1",
  reviewId: "r1",
  url: `${PR}#discussion_r55`,
  location: { path: "src/a.ts", line: 3, threadId: "PRRT_1", isResolved: true },
});
const loose = activity({
  id: "rc2",
  url: `${PR}#discussion_r56`,
  location: { path: "src/b.ts", line: 4, threadId: "PRRT_2" },
});
const entries = buildPrTimeline([comment, review, nested, loose]);

describe("findPrActivityFocus", () => {
  it("finds a top-level comment or review by its URL", () => {
    expect(findPrActivityFocus(entries, `${PR}#issuecomment-7663176150`)).toEqual({
      activityId: "c1",
      entryIds: ["c1"],
    });
    expect(findPrActivityFocus(entries, `${PR}#pullrequestreview-9`)).toEqual({
      activityId: "r1",
      entryIds: ["r1"],
    });
  });

  it("opens the review and the thread that hold a review comment", () => {
    expect(findPrActivityFocus(entries, `${PR}#discussion_r55`)).toEqual({
      activityId: "rc1",
      entryIds: ["r1", "thread:PRRT_1"],
    });
  });

  it("matches the Files tab's #r form and a thread outside any review", () => {
    expect(findPrActivityFocus(entries, `${PR}/files#r56`)).toEqual({
      activityId: "rc2",
      entryIds: ["thread:PRRT_2"],
    });
  });

  it("finds nothing without a URL or for a comment not in the activity", () => {
    expect(findPrActivityFocus(entries, undefined)).toBeNull();
    expect(findPrActivityFocus(entries, `${PR}#issuecomment-404`)).toBeNull();
    expect(findPrActivityFocus(entries, PR)).toBeNull();
  });
});
