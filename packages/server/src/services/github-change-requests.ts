import { z } from "zod";
import type {
  ChangeRequestDeployment,
  ChangeRequestDetails,
  ChangeRequestSnapshot,
} from "./change-request-source.js";

const PAGE_SIZE = 100;
// GitHub charges GraphQL points for requested nested connections, even on quiet PRs.
const REVIEW_THREAD_PAGE_SIZE = 20;
export const GITHUB_POLL_CHECK_CONTEXT_FIELDS = `
  __typename
  ... on CheckRun {
    id databaseId name status conclusion detailsUrl startedAt completedAt
    checkSuite { workflowRun { databaseId event workflow { name } } }
  }
  ... on StatusContext { id context state targetUrl createdAt }
`;

export function resolveGitHubChangeRequest(input: string): string {
  const match =
    /^https:\/\/([a-z0-9.-]+)\/([a-z0-9_-]+)\/([a-z0-9_.-]+)\/pull\/(\d+)\/?(?:[?#][^\s]*)?$/i.exec(
      input.trim(),
    );
  if (!match) throw new Error("Enter a GitHub pull request URL.");
  const [, hostname, owner, repo, number] = match;
  const host = hostname.toLowerCase().replace(/\.$/, "");
  const id = Number(number);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647 || repo === "." || repo === "..") {
    throw new Error("Enter a GitHub pull request URL.");
  }
  return `https://${host}/${owner.toLowerCase()}/${repo.toLowerCase()}/pull/${id}`;
}

function identity(url: string) {
  const address = new URL(url);
  const [, owner, repo, , number] = address.pathname.split("/");
  return { host: address.hostname, owner, repo, number: Number(number) };
}

export function githubChangeRequestHost(url: string): string {
  return identity(url).host;
}

export function describeGitHubChangeRequest(url: string): string {
  const { host, owner, repo, number } = identity(url);
  const project = host === "github.com" ? `${owner}/${repo}` : `${host}/${owner}/${repo}`;
  return `${project} #${number}`;
}

const pageSchema = z.object({
  nodes: z.array(z.unknown()),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
});
const rollupSchema = z.object({ state: z.string(), contexts: pageSchema });
const failedStates = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
]);
const checkUrlSchema = z.url({ protocol: /^https?$/ });
const checkSchema = z
  .discriminatedUnion("__typename", [
    z.object({
      __typename: z.literal("CheckRun"),
      id: z.string(),
      name: z.string(),
      status: z.string(),
      conclusion: z.string().nullable(),
      detailsUrl: z.string().nullish(),
    }),
    z.object({
      __typename: z.literal("StatusContext"),
      id: z.string(),
      context: z.string(),
      targetUrl: z.string().nullish(),
      state: z.string(),
    }),
  ])
  .transform((check): ChangeRequestSnapshot["checks"][number] => {
    if (check.__typename === "CheckRun") {
      const status = check.status === "COMPLETED" ? check.conclusion : "PENDING";
      return {
        id: check.id,
        name: check.name,
        state: checkState(status),
        url: checkUrlSchema.safeParse(check.detailsUrl).data,
      };
    }
    return {
      id: check.id,
      name: check.context,
      state: checkState(check.state),
      url: checkUrlSchema.safeParse(check.targetUrl).data,
    };
  });

/** What superseding needs from a rollup node: the job's workflow run, and whether GitHub counts it as failing. */
const runIdentitySchema = z.object({
  __typename: z.literal("CheckRun"),
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  checkSuite: z
    .object({
      workflowRun: z
        .object({
          databaseId: z.number(),
          event: z.string(),
          workflow: z.object({ name: z.string() }),
        })
        .nullable(),
    })
    .nullish(),
});

export interface RolledUpCheck {
  check: ChangeRequestSnapshot["checks"][number];
  /** Workflow, triggering event and job name, or null for status contexts and checks outside a workflow run. */
  job: string | null;
  run: number | null;
  /** Counts toward GitHub's FAILURE rollup: a failure, or a cancelled job. */
  failing: boolean;
}

function rolledUpCheck(node: unknown): RolledUpCheck {
  const check = checkSchema.parse(node);
  const run = runIdentitySchema.safeParse(node);
  if (!run.success) return { check, job: null, run: null, failing: check.state === "failed" };
  const workflowRun = run.data.checkSuite?.workflowRun;
  return {
    check,
    job: workflowRun
      ? JSON.stringify([workflowRun.workflow.name, workflowRun.event, run.data.name])
      : null,
    run: workflowRun?.databaseId ?? null,
    failing:
      run.data.status === "COMPLETED" &&
      (run.data.conclusion === "CANCELLED" || failedStates.has(run.data.conclusion ?? "")),
  };
}

/**
 * The checks GitHub's PR page shows, and their state. A commit's rollup keeps every workflow run, so a workflow with
 * `cancel-in-progress` that two PR events start leaves the first run's job CANCELLED beside the second's result,
 * and GitHub's rollup state says FAILURE for checks that all passed. Per workflow, triggering event and job name
 * only the newest run's job stays (a push run and a pull_request run of one workflow are separate checks, as on
 * GitHub); GitHub's state is recomputed only when it said FAILURE and a replaced job was dropped.
 */
export function settleRollup(
  rollupState: string | null,
  checks: readonly RolledUpCheck[],
): Pick<ChangeRequestSnapshot, "checks" | "checksState"> {
  const newest = new Map<string, number>();
  for (const { job, run } of checks) {
    if (job !== null && run !== null) newest.set(job, Math.max(newest.get(job) ?? run, run));
  }
  const latest = checks.filter(
    ({ job, run }) => job === null || run === null || newest.get(job) === run,
  );
  const rolled = checkState(rollupState);
  const replaced = latest.length < checks.length;
  let checksState = rolled;
  if (rolled === "failed" && replaced && !latest.some((entry) => entry.failing)) {
    checksState = latest.some((entry) => entry.check.state === "pending") ? "pending" : "passed";
  }
  return { checks: latest.map((entry) => entry.check), checksState };
}

function checkState(status: string | null): ChangeRequestSnapshot["checksState"] {
  if (status === "SUCCESS") return "passed";
  if (status === "EXPECTED" || status === "PENDING") return "pending";
  if (status && failedStates.has(status)) return "failed";
  return "neutral";
}

const activitySchema = z.object({ id: z.string(), url: z.string().url() });
const reviewSchema = activitySchema.extend({ submittedAt: z.string().nullable() });
const inlineSchema = activitySchema.extend({ publishedAt: z.string().nullable() });
const prStates = { OPEN: "open", CLOSED: "closed", MERGED: "merged" } as const;
const detailsSchema = z.object({
  number: z.number(),
  title: z.string(),
  isDraft: z.boolean(),
  mergeable: z.string().nullable(),
  author: z.object({ login: z.string() }).nullish(),
  viewerCanMergeAsAdmin: z.boolean().nullish(),
  reviewRequests: z.object({ totalCount: z.number() }).nullish(),
});
const deploymentNodeSchema = z.object({
  environment: z.string().nullish(),
  description: z.string().nullish(),
  createdAt: z.string(),
  latestStatus: z.object({ state: z.string().nullish(), logUrl: z.string().nullish() }).nullish(),
  statuses: z
    .object({ nodes: z.array(z.object({ environmentUrl: z.string().nullish() }).nullable()) })
    .nullish(),
});
const deploymentsSchema = z.object({
  commits: z.object({
    nodes: z.array(
      z
        .object({
          commit: z.object({
            deployments: z.object({ nodes: z.array(deploymentNodeSchema.nullable()) }).nullish(),
          }),
        })
        .nullable(),
    ),
  }),
});
const DETAILS_FIELDS =
  "number title isDraft mergeable author { login } viewerCanMergeAsAdmin reviewRequests { totalCount }";
// The head commit's last 20 deployments: nested connections, so only for reads that ask.
const DEPLOYMENT_FIELDS = `commits(last: 1) { nodes { commit {
  deployments(last: 20) { nodes {
    environment description createdAt latestStatus { state logUrl } statuses(first: 10) { nodes { environmentUrl } }
  } }
} } }`;

function parseDetails(raw: unknown, withDeployments: boolean): ChangeRequestDetails {
  const details = detailsSchema.parse(raw);
  return {
    number: details.number,
    title: details.title,
    isDraft: details.isDraft,
    mergeable: details.mergeable,
    // Only what GitHub answered: a missing field is unknown, not "no".
    ...(details.author !== undefined ? { author: details.author?.login ?? null } : {}),
    ...(details.viewerCanMergeAsAdmin != null
      ? { viewerCanMergeAsAdmin: details.viewerCanMergeAsAdmin }
      : {}),
    ...(details.reviewRequests != null
      ? { reviewRequestCount: details.reviewRequests.totalCount }
      : {}),
    ...(withDeployments ? { deployments: parseDeployments(raw) } : {}),
  };
}

function parseDeployments(raw: unknown): ChangeRequestDeployment[] {
  const commit = deploymentsSchema.parse(raw).commits.nodes[0]?.commit;
  const nodes = (commit?.deployments?.nodes ?? []).filter(
    (node): node is z.infer<typeof deploymentNodeSchema> => node !== null,
  );
  return nodes
    .map((node): ChangeRequestDeployment => {
      const deployment: ChangeRequestDeployment = {
        environment: node.environment ?? null,
        description: node.description ?? null,
        state: node.latestStatus?.state ?? null,
        createdAt: node.createdAt,
      };
      const url = node.statuses?.nodes.find((status) => status?.environmentUrl)?.environmentUrl;
      if (url) deployment.url = url;
      if (node.latestStatus?.logUrl) deployment.logUrl = node.latestStatus.logUrl;
      return deployment;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
const prSchema = z.object({
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  headRefOid: z.string(),
  reviewDecision: z.string().nullable(),
  statusCheckRollup: rollupSchema.nullable(),
  comments: pageSchema.optional(),
  reviews: pageSchema.optional(),
  reviewThreads: pageSchema.optional(),
});

function connection(name: string, fields: string, cursor?: string, size = PAGE_SIZE) {
  return `${name}(first: ${size}${cursor ? `, after: ${JSON.stringify(cursor)}` : ""}) {
    pageInfo { hasNextPage endCursor }
    nodes { ${fields} }
  }`;
}

function conversation(cursor?: string) {
  return `comments(last: ${PAGE_SIZE}${cursor ? `, before: ${JSON.stringify(cursor)}` : ""}) {
    pageInfo { hasNextPage: hasPreviousPage endCursor: startCursor }
    nodes { id url }
  }`;
}

function pullRequest(url: string, fields: string) {
  const { owner, repo, number } = identity(url);
  return `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(repo)}) {
    pullRequest(number: ${number}) { ${fields} }
  }`;
}

function thread(id: string, fields: string) {
  return `node(id: ${JSON.stringify(id)}) { ... on PullRequestReviewThread { ${fields} } }`;
}

interface PageRead {
  url: string;
  selection: string;
  accept(value: unknown): void;
}

interface ChangeRequestPageSelection {
  url: string;
  graphql: string;
}

interface ReadOptions {
  read(selections: ChangeRequestPageSelection[]): Promise<Record<string, unknown>>;
  batchSize: number;
  firstBatchSize: number;
  onChecks(url: string, headSha: string, contexts: unknown[]): void;
  knownActivity(url: string): ReadonlySet<string> | undefined;
  isObserved(url: string): boolean;
  /** One-shot reads: add `ChangeRequestDetails` and skip comments, reviews and threads. */
  details?: boolean;
  /** With `details`: also read the head commit's deployments for these addresses. */
  deployments?(url: string): boolean;
}

export type GitHubChangeRequestRead = ChangeRequestSnapshot & Partial<ChangeRequestDetails>;

const pullRequestResult = z
  .object({ pullRequest: z.unknown() })
  .transform((result) => result.pullRequest);
const threadResult = z.object({ comments: pageSchema });
const reviewFields = "id url submittedAt";
const inlineFields = "id url publishedAt";
const threadFields = `id ${connection("comments", inlineFields, undefined, 10)}`;

export async function readGitHubChangeRequests(
  urls: string[],
  {
    read,
    batchSize,
    firstBatchSize,
    onChecks,
    knownActivity,
    isObserved,
    details,
    deployments,
  }: ReadOptions,
): Promise<Map<string, GitHubChangeRequestRead | Error>> {
  const snapshots = new Map<string, GitHubChangeRequestRead>();
  // Checks come in pages; each PR's are settled once all of them are read.
  const settle = new Map<string, () => void>();
  const failed = new Map<string, Error>();
  const pending: PageRead[] = [];

  function schedulePages(
    url: string,
    page: z.infer<typeof pageSchema>,
    consume: (nodes: unknown[]) => boolean | void,
    select: (cursor: string) => string,
    extract: (value: unknown) => z.infer<typeof pageSchema>,
    cursors = new Set<string>(),
  ): void {
    if (consume(page.nodes) === false || !page.pageInfo.hasNextPage) return;
    const cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor))
      throw new Error("GitHub returned an invalid pagination cursor.");
    cursors.add(cursor);
    pending.push({
      url,
      selection: select(cursor),
      accept: (value) => schedulePages(url, extract(value), consume, select, extract, cursors),
    });
  }

  function schedulePullRequestPages(
    url: string,
    name: string,
    fields: string,
    page: z.infer<typeof pageSchema>,
    consume: (nodes: unknown[]) => void,
    size = PAGE_SIZE,
  ) {
    schedulePages(
      url,
      page,
      consume,
      (cursor) => pullRequest(url, connection(name, fields, cursor, size)),
      (value) => z.record(z.string(), pageSchema).parse(pullRequestResult.parse(value))[name]!,
    );
  }

  for (const url of urls) {
    pending.push({
      url,
      selection: pullRequest(
        url,
        `
        state headRefOid reviewDecision
        statusCheckRollup { state ${connection("contexts", GITHUB_POLL_CHECK_CONTEXT_FIELDS)} }
        ${
          details
            ? `${DETAILS_FIELDS} ${deployments?.(url) ? DEPLOYMENT_FIELDS : ""}`
            : `${conversation()}
        ${connection("reviews", reviewFields)}
        ${connection("reviewThreads", threadFields, undefined, REVIEW_THREAD_PAGE_SIZE)}`
        }
      `,
      ),
      accept(result) {
        const raw = pullRequestResult.parse(result);
        const pr = prSchema.parse(raw);
        onChecks(url, pr.headRefOid, pr.statusCheckRollup?.contexts.nodes ?? []);
        const snapshot: GitHubChangeRequestRead = {
          state: prStates[pr.state],
          headSha: pr.headRefOid,
          checksState: checkState(pr.statusCheckRollup?.state ?? null),
          checks: [],
          reviewDecision: pr.reviewDecision,
          activity: [],
          ...(details ? parseDetails(raw, deployments?.(url) === true) : {}),
        };
        snapshots.set(url, snapshot);
        if (pr.statusCheckRollup) {
          const rollupState = pr.statusCheckRollup.state;
          const rolledUp: RolledUpCheck[] = [];
          settle.set(url, () => Object.assign(snapshot, settleRollup(rollupState, rolledUp)));
          schedulePages(
            url,
            pr.statusCheckRollup.contexts,
            (nodes) => {
              rolledUp.push(...nodes.map(rolledUpCheck));
            },
            (cursor) =>
              pullRequest(
                url,
                `headRefOid statusCheckRollup { state ${connection("contexts", GITHUB_POLL_CHECK_CONTEXT_FIELDS, cursor)} }`,
              ),
            (value) => {
              const next = prSchema
                .pick({ headRefOid: true, statusCheckRollup: true })
                .parse(pullRequestResult.parse(value));
              if (
                next.headRefOid !== pr.headRefOid ||
                next.statusCheckRollup?.state !== pr.statusCheckRollup?.state ||
                !next.statusCheckRollup
              ) {
                throw new Error("The pull request checks changed during pagination.");
              }
              return next.statusCheckRollup.contexts;
            },
          );
        }
        if (!pr.comments || !pr.reviews || !pr.reviewThreads) return;
        const seen = knownActivity(url);
        schedulePages(
          url,
          pr.comments,
          (nodes) => {
            const comments = z.array(activitySchema).parse(nodes);
            for (const item of comments) {
              if (!seen?.has(item.id)) snapshot.activity.push({ ...item, kind: "comment" });
            }
            // Walk recent comments first and stop when reaching the committed baseline.
            return !comments.some(({ id }) => seen?.has(id));
          },
          (cursor) => pullRequest(url, conversation(cursor)),
          (value) =>
            z.object({ comments: pageSchema }).parse(pullRequestResult.parse(value)).comments,
        );
        schedulePullRequestPages(url, "reviews", reviewFields, pr.reviews, (nodes) => {
          for (const item of z.array(reviewSchema).parse(nodes)) {
            if (item.submittedAt)
              snapshot.activity.push({ id: item.id, url: item.url, kind: "review" });
          }
        });
        schedulePullRequestPages(
          url,
          "reviewThreads",
          threadFields,
          pr.reviewThreads,
          (nodes) => {
            for (const { id, comments } of z
              .array(threadResult.extend({ id: z.string() }))
              .parse(nodes)) {
              const select = (cursor?: string) =>
                thread(id, connection("comments", inlineFields, cursor));
              const extract = (value: unknown) => threadResult.parse(value).comments;
              schedulePages(
                url,
                comments,
                (inlineNodes) => {
                  for (const item of z.array(inlineSchema).parse(inlineNodes)) {
                    if (item.publishedAt)
                      snapshot.activity.push({
                        id: item.id,
                        url: item.url,
                        kind: "inline comment",
                      });
                  }
                },
                select,
                extract,
              );
            }
          },
          REVIEW_THREAD_PAGE_SIZE,
        );
      },
    });
  }

  let pageSize = firstBatchSize;
  while (pending.length) {
    const batch = pending
      .splice(0, pageSize)
      .filter(({ url }) => !failed.has(url) && isObserved(url));
    pageSize = batchSize;
    if (!batch.length) continue;
    try {
      const selections = batch.map(({ url, selection }, index) => ({
        url,
        graphql: `request${index}: ${selection}`,
      }));
      const data = await read(selections);
      for (const [index, page] of batch.entries()) {
        if (failed.has(page.url) || !isObserved(page.url)) continue;
        try {
          page.accept(data[`request${index}`]);
        } catch (cause) {
          failed.set(page.url, new Error(`Could not read ${page.url}.`, { cause }));
        }
      }
    } catch (cause) {
      for (const { url } of batch) {
        failed.set(
          url,
          new Error(`Could not read ${url}. ${cause instanceof Error ? cause.message : ""}`, {
            cause,
          }),
        );
      }
    }
  }

  for (const [url, apply] of settle) if (!failed.has(url)) apply();
  return new Map(
    urls.filter(isObserved).map((url) => [url, failed.get(url) ?? snapshots.get(url)!]),
  );
}
