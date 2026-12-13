import type { PrTimelineEntry } from "./timeline";

export interface PrActivityFocus {
  activityId: string;
  /** The top-level entry and, for a comment in a review's thread, that thread: both must be open. */
  entryIds: string[];
}

/**
 * A link to one comment or review, as GitHub writes it: `#issuecomment-1`, `#pullrequestreview-1`, and a review
 * comment as `#discussion_r1` or, from the Files tab, `#r1`. Comment ids are unique across GitHub, so the
 * fragment alone names the comment. Other forges' URLs are compared whole.
 */
function commentKey(url: string): string {
  const github = /#(issuecomment-\d+|pullrequestreview-\d+|discussion_r\d+|r\d+)$/.exec(url)?.[1];
  if (!github) return url;
  return github.startsWith("r") ? `discussion_${github}` : github;
}

/** The activity a comment or review URL points at, and the entries to open so it shows. */
export function findPrActivityFocus(
  entries: readonly PrTimelineEntry[],
  focusUrl: string | undefined,
): PrActivityFocus | null {
  if (!focusUrl) return null;
  const key = commentKey(focusUrl);
  const matches = (url: string) => commentKey(url) === key;
  for (const entry of entries) {
    if (entry.kind === "single") {
      if (matches(entry.activity.url))
        return { activityId: entry.activity.id, entryIds: [entry.id] };
      continue;
    }
    if (entry.kind === "thread") {
      const comment = entry.comments.find((item) => matches(item.url));
      if (comment) return { activityId: comment.id, entryIds: [entry.id] };
      continue;
    }
    if (matches(entry.review.url)) return { activityId: entry.review.id, entryIds: [entry.id] };
    for (const thread of entry.threads) {
      const comment = thread.comments.find((item) => matches(item.url));
      if (comment) return { activityId: comment.id, entryIds: [entry.id, thread.id] };
    }
  }
  return null;
}
