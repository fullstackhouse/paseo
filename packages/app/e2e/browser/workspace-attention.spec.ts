import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import {
  askIdOf,
  callAgentTool,
  connectAttentionClient,
  approveAttentionPluginsInUi,
  installAttentionPlugins,
  removeAttentionPlugins,
  type AttentionDaemonClient,
} from "../support/helpers/attention-plugins";
import { gotoAppShell } from "../support/helpers/app";
import {
  fakePullRequestUrl,
  readFakeGitHubCalls,
  resetFakeGitHub,
  setFakeGitHub,
} from "../support/helpers/fake-github";
import { startIsolatedHostDaemon } from "../support/helpers/isolated-host-daemon";
import { gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace, type MockAgentWorkspace } from "../support/helpers/mock-agent";
import {
  archiveWorkspaceFromDaemon,
  connectNewWorkspaceDaemonClient,
  createWorktreeViaDaemon,
  openProjectViaDaemon,
} from "../support/helpers/new-workspace";
import { connectSeedClient, seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { selectSidebarStatusGrouping } from "../support/helpers/sidebar";
import { createTempGitRepo } from "../support/helpers/workspace";
import { answerArchiveWarning } from "../support/helpers/workspace-archive-undo";
import { waitForSidebarHydration } from "../support/helpers/workspace-ui";
import { openOverviewPanel } from "../support/helpers/workspace-tabs";

// Workspace attention (docs/workspace-attention.md) end to end: the app decides needs you / working /
// blocked / done from facts the real paseo-status, paseo-asks and paseo-prs plugins report. Agents
// are mock-provider agents; what they "say" goes through the plugins' own agent tool endpoint, the
// same path an agent's MCP bridge takes, so no model runs.

test.describe.configure({ mode: "serial", timeout: 240_000 });

let client: AttentionDaemonClient;
let pluginsEnabledBefore: boolean | undefined;

test.beforeAll(async () => {
  // The first run on a machine clones and prepares the pinned plugins; later runs reuse them.
  test.setTimeout(600_000);
  client = await connectAttentionClient();
  pluginsEnabledBefore = (await client.getDaemonConfig()).config.pluginsEnabled;
  await installAttentionPlugins(client);
});

test.afterAll(async () => {
  test.setTimeout(180_000);
  await removeAttentionPlugins(client);
  await client.patchDaemonConfig({ pluginsEnabled: pluginsEnabledBefore });
  await client.close();
});

function workspaceRow(page: Page, workspaceId: string) {
  return page.getByTestId(`sidebar-workspace-row-${getServerId()}:${workspaceId}`).first();
}

async function openOverview(page: Page, workspaceId: string) {
  await gotoWorkspace(page, workspaceId);
  await openOverviewPanel(page);
  const overview = page.getByTestId("overview-panel").filter({ visible: true }).first();
  await expect(overview).toBeVisible();
  return overview;
}

async function seedAgent(title: string): Promise<MockAgentWorkspace> {
  return seedMockAgentWorkspace({ repoPrefix: "attention-", title });
}

test("an agent whose only ask waits on a requested review reads Blocked, not waiting on you", async ({
  page,
}) => {
  const agent = await seedAgent("Review waiter");
  const pr = "paseo-e2e/attention-fixture#65";
  try {
    await resetFakeGitHub();
    await setFakeGitHub({
      prs: {
        [pr]: { state: "OPEN", title: "Restyle the recap", reviewDecision: "REVIEW_REQUIRED" },
      },
      rateLimit: null,
    });
    await callAgentTool("paseo-status", agent, "status_set", {
      state: "waiting_on_you",
      tldr: "PR #65 needs a reviewer or an admin merge.",
    });
    // The A1 shape: the agent asked for a review, the human requested one, so the ask is in
    // progress and the PR waits on a person. paseo-asks reads the PR through the daemon.
    const askId = askIdOf(
      await callAgentTool("paseo-asks", agent, "ask_create", {
        kind: "followup",
        title: "Request review on PR #65",
        links: [{ label: "PR #65", url: fakePullRequestUrl(pr) }],
        subscribe: true,
      }),
    );
    await callAgentTool("paseo-asks", agent, "ask_update", { id: askId, status: "in_progress" });

    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    await waitForSidebarHydration(page);
    await expect(workspaceRow(page, agent.workspaceId)).toBeVisible({ timeout: 30_000 });
    await selectSidebarStatusGrouping(page);
    await expect(
      page
        .getByTestId("sidebar-status-group-rows-blocked")
        .getByTestId(`sidebar-workspace-row-${getServerId()}:${agent.workspaceId}`),
    ).toBeVisible({ timeout: 30_000 });

    const overview = await openOverview(page, agent.workspaceId);
    await expect(overview.getByTestId("overview-status")).toContainText("Blocked");
    await expect(overview.getByTestId("overview-waiting-on")).toContainText(
      "Request review on PR #65",
    );
    await expect(overview.getByTestId(`overview-in-progress-entry-${askId}`)).toContainText(
      "review requested",
    );
    // Nothing waits on the human, so Your move is empty: no Sync asks row either.
    await expect(overview.getByTestId("overview-your-move")).toHaveCount(0);
  } finally {
    await resetFakeGitHub();
    await agent.cleanup();
  }
});

test("each agent waiting without an ask gets its own named Sync asks row until it records one", async ({
  page,
}) => {
  const font = await seedAgent("Pick a font");
  try {
    const created = await font.client.createAgent({
      provider: "mock",
      cwd: font.cwd,
      workspaceId: font.workspaceId,
      title: "Pick a color",
      modeId: "load-test",
      model: "e2e-fast-stream",
    });
    const color = { agentId: created.id, cwd: font.cwd };
    for (const agent of [font, color]) {
      await callAgentTool("paseo-status", agent, "status_set", {
        state: "waiting_on_you",
        tldr: "Which option do you want?",
      });
    }

    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    const overview = await openOverview(page, font.workspaceId);
    const yourMove = overview.getByTestId("overview-your-move");
    const syncButtons = yourMove.getByRole("button", { name: "Sync asks" });
    await expect(syncButtons).toHaveCount(2, { timeout: 30_000 });
    await expect(yourMove).toContainText("Pick a font says it waits on you");
    await expect(yourMove).toContainText("Pick a color says it waits on you");

    const askId = askIdOf(
      await callAgentTool("paseo-asks", font, "ask_create", {
        kind: "question",
        title: "Which font should the headings use?",
      }),
    );
    const recordedAt = Date.now();
    // paseo-asks pushes ask changes to clients, so the ask replaces its agent's Sync asks row
    // right away instead of on the 8 s summary poll.
    await expect(yourMove).toContainText("Which font should the headings use?", {
      timeout: 1_500,
    });
    await expect(syncButtons).toHaveCount(1, { timeout: 1_500 });
    const replacedAfterMs = Date.now() - recordedAt;
    console.log(`[attention-e2e] ask replaced its Sync asks row after ${replacedAfterMs} ms`);
    expect(replacedAfterMs).toBeLessThan(1_500);
    await expect(yourMove).not.toContainText("Pick a font says it waits on you");
    await expect(yourMove).toContainText("Pick a color says it waits on you");
    expect(askId).toMatch(/^A\d+$/);
  } finally {
    await font.cleanup();
  }
});

test("a done worktree with leftover files offers Archive beside Review changes", async ({
  page,
}) => {
  // SPEC-014: the agent is done, its PR closed unmerged, and a stray file is left in the worktree.
  const repo = await createTempGitRepo("attention-leftovers-");
  const daemon = await connectNewWorkspaceDaemonClient();
  const seed = await connectSeedClient();
  let worktreeDirectory: string | null = null;
  try {
    await openProjectViaDaemon(daemon, repo.path);
    const worktree = await createWorktreeViaDaemon(daemon, {
      cwd: repo.path,
      slug: `leftovers-${Date.now()}`,
    });
    worktreeDirectory = worktree.workspaceDirectory;
    const created = await seed.createAgent({
      provider: "mock",
      cwd: worktreeDirectory,
      workspaceId: worktree.workspaceId,
      title: "Leftover files",
      modeId: "load-test",
      model: "e2e-fast-stream",
    });
    const agent = { agentId: created.id, cwd: worktreeDirectory };
    await callAgentTool("paseo-status", agent, "status_set", {
      state: "done",
      tldr: "The badge is on prod by hand; PR #312 is closed unmerged.",
    });
    await writeFile(path.join(worktreeDirectory, "qa-shot.png"), "not really a png\n");
    const refreshed = await daemon.checkoutRefresh(worktreeDirectory);
    expect(refreshed.success).toBe(true);

    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    await waitForSidebarHydration(page);
    const overview = await openOverview(page, worktree.workspaceId);
    const row = overview.getByTestId("overview-move-archive");
    await expect(row).toContainText("Ready to archive", { timeout: 30_000 });
    await expect(row).toContainText("Uncommitted changes are deleted on archive");
    await expect(row.getByRole("button", { name: "Review changes" })).toBeVisible();

    // Archive asks before deleting the file; cancelling keeps the workspace and the row.
    const warning = await answerArchiveWarning(page, "dismiss", () =>
      row.getByRole("button", { name: "Archive workspace" }).click(),
    );
    expect(warning.message()).toContain("1 uncommitted file will be permanently deleted");
    await expect(row).toBeVisible();
  } finally {
    if (worktreeDirectory) {
      await archiveWorkspaceFromDaemon(daemon, worktreeDirectory).catch(() => undefined);
    }
    await seed.close().catch(() => undefined);
    await daemon.close().catch(() => undefined);
    await repo.cleanup().catch(() => undefined);
  }
});

test("an open ask puts a workspace whose agent only waits on a monitor in Ready to review", async ({
  page,
}) => {
  const agent = await seedMockAgentWorkspace({
    repoPrefix: "attention-",
    title: "PR watcher",
    initialPrompt: "Please start a monitor watch for 200000ms.",
  });
  try {
    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    await waitForSidebarHydration(page);
    await selectSidebarStatusGrouping(page);
    const rowIn = (group: string) =>
      page
        .getByTestId(`sidebar-status-group-rows-${group}`)
        .getByTestId(`sidebar-workspace-row-${getServerId()}:${agent.workspaceId}`);
    const waitingRing = rowIn("running")
      .getByTestId("project-status-badge")
      .getByTestId("status-waiting-ring");
    // Nothing waits on the human yet, so the watch alone keeps it Working.
    await expect(waitingRing).toBeVisible({
      timeout: 30_000,
    });

    const askId = askIdOf(
      await callAgentTool("paseo-asks", agent, "ask_create", {
        kind: "question",
        title: "Ship it without the banner?",
      }),
    );
    await expect(rowIn("attention")).toBeVisible({ timeout: 30_000 });
    await expect(rowIn("running")).toHaveCount(0);

    await callAgentTool("paseo-asks", agent, "ask_resolve", { id: askId });
    await expect(waitingRing).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await agent.cleanup();
  }
});

test("a plugin nudge leaves a waiting card waiting; a person's reply answers it everywhere", async ({
  page,
}) => {
  const agent = await seedAgent("Nudged agent");
  try {
    await callAgentTool("paseo-status", agent, "status_set", {
      state: "waiting_on_you",
      tldr: "Pick M or L.",
    });

    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    await waitForSidebarHydration(page);
    await selectSidebarStatusGrouping(page);
    const needsYou = page
      .getByTestId("sidebar-status-group-rows-attention")
      .getByTestId(`sidebar-workspace-row-${getServerId()}:${agent.workspaceId}`);
    await expect(needsYou).toBeVisible({ timeout: 30_000 });

    // Sync asks prompts the agent from paseo-status: a plugin-origin turn.
    const overview = await openOverview(page, agent.workspaceId);
    const yourMove = overview.getByTestId("overview-your-move");
    await yourMove.getByRole("button", { name: "Sync asks" }).click();
    await expect(yourMove.getByRole("button", { name: "Asked" })).toBeVisible();
    await agent.client.waitForFinish(agent.agentId, 60_000);
    // The finished turn is unread, which groups the workspace by itself; read it so only the
    // status card decides where it goes.
    await agent.client.clearWorkspaceAttention(agent.workspaceId);

    const pill = page
      .getByRole("button", { name: "Status", exact: true })
      .filter({ visible: true });
    await expect(overview.getByTestId("overview-status")).toContainText("Waiting on you");
    await expect(overview.getByTestId("overview-status-outdated")).toHaveCount(0);
    await expect(pill.first()).toContainText(/^waiting on you · /);
    await expect(needsYou).toBeVisible();

    await agent.client.sendAgentMessage(agent.agentId, "M please");
    await agent.client.waitForFinish(agent.agentId, 60_000);
    await agent.client.clearWorkspaceAttention(agent.workspaceId);
    await expect(overview.getByTestId("overview-status")).toContainText("Answered");
    await expect(overview.getByTestId("overview-status-outdated")).toContainText("You replied");
    await expect(pill.first()).toContainText(/^answered · /);
    await expect(needsYou).toHaveCount(0);
    await expect(
      page
        .getByTestId("sidebar-status-group-rows-done")
        .getByTestId(`sidebar-workspace-row-${getServerId()}:${agent.workspaceId}`),
    ).toBeVisible();
  } finally {
    await agent.cleanup();
  }
});

test("an idle agent whose child runs on a connected host stays Working past ten minutes", async ({
  page,
}) => {
  // Daemon B is saved as a host of the e2e daemon (A). The child carries the labels
  // `create_agent` with a `serverId` sets; paseo-status on A finds it by asking B.
  const remote = await startIsolatedHostDaemon("attention-remote-child-host");
  const parent = await seedAgent("Remote parent");
  let registrationId: string | null = null;
  const remoteWorkspace = await seedWorkspace({
    repoPrefix: "attention-remote-",
    port: remote.port,
  });
  try {
    registrationId = (await client.addHost({ connection: `127.0.0.1:${remote.port}` }))
      .registrationId;
    await expect
      .poll(
        async () =>
          (await client.listHosts()).hosts.find((host) => host.registrationId === registrationId)
            ?.status,
        { timeout: 30_000 },
      )
      .toBe("online");
    const child = await remoteWorkspace.client.createAgent({
      provider: "mock",
      cwd: remoteWorkspace.repoPath,
      workspaceId: remoteWorkspace.workspaceId,
      title: "Remote child",
      modeId: "load-test",
      model: "thirty-minute-stream",
      initialPrompt: "Run the long build",
      labels: { "paseo.parent-agent-id": parent.agentId, "paseo.parent-server-id": getServerId() },
    });
    await remoteWorkspace.client.waitForAgentUpsert(
      child.id,
      (snapshot) => snapshot.status === "running",
      15_000,
    );
    await callAgentTool("paseo-status", parent, "status_set", {
      state: "working",
      tldr: "Waiting on the build running on the other host.",
    });
    // The parent's own ask, in progress while it waits: before this fix it went "not moving"
    // after ten minutes and the workspace read Ready to review.
    const askId = askIdOf(
      await callAgentTool("paseo-asks", parent, "ask_create", {
        kind: "followup",
        title: "Ship the build once it passes",
      }),
    );
    await callAgentTool("paseo-asks", parent, "ask_update", { id: askId, status: "in_progress" });

    await page.clock.install({ time: Date.now() });
    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    await waitForSidebarHydration(page);
    await selectSidebarStatusGrouping(page);
    const rowIn = (group: string) =>
      page
        .getByTestId(`sidebar-status-group-rows-${group}`)
        .getByTestId(`sidebar-workspace-row-${getServerId()}:${parent.workspaceId}`);
    await expect(rowIn("running")).toBeVisible({ timeout: 30_000 });

    // Past the ten-minute "not moving" mark and the five-minute working grace: only the remote
    // child keeps the card live.
    await page.clock.fastForward("11:00");
    await expect(rowIn("running")).toBeVisible({ timeout: 30_000 });
    const overview = await openOverview(page, parent.workspaceId);
    await expect(overview.getByTestId(`overview-in-progress-entry-${askId}`)).toBeVisible();
    await expect(overview.getByTestId("overview-your-move")).toHaveCount(0);

    await remoteWorkspace.client.cancelAgent(child.id);
    await expect(rowIn("attention")).toBeVisible({ timeout: 60_000 });
  } finally {
    if (registrationId) await client.removeHost(registrationId).catch(() => undefined);
    await remoteWorkspace.cleanup();
    await parent.cleanup();
    await remote.close();
  }
});

test("during a GitHub read pause linked PRs stay linked and stale, then read normally", async ({
  page,
}) => {
  const agent = await seedAgent("PR linker");
  const pausedPr = "paseo-e2e/attention-fixture#7";
  const freshPr = "paseo-e2e/attention-fixture#8";
  const primerPr = "paseo-e2e/attention-fixture#9";
  const prs = {
    [pausedPr]: { state: "OPEN" as const, title: "Fix the login redirect" },
    [freshPr]: { state: "OPEN" as const, title: "Speed up search" },
    [primerPr]: { state: "OPEN" as const, title: "Bump dependencies" },
  };
  try {
    await resetFakeGitHub();
    const resetAt = Date.now() + 25_000;
    await setFakeGitHub({
      prs,
      rateLimit: { limit: 5000, remaining: 100, resetAt: new Date(resetAt).toISOString() },
    });

    // GitHub answers with its budget under the 40% reserve, so the daemon pauses reads until reset.
    await client.readChangeRequests([fakePullRequestUrl(primerPr)]);
    expect(await client.readChangeRequests([fakePullRequestUrl(pausedPr)])).toMatchObject([
      { ok: false, reason: "paused" },
    ]);

    const linked = await callAgentTool("paseo-prs", agent, "prs_link", {
      urls: [fakePullRequestUrl(pausedPr)],
    });
    expect(linked.isError).toBe(false);
    expect(linked.text).not.toContain("not found");

    await gotoAppShell(page);
    await approveAttentionPluginsInUi(page);
    const overview = await openOverview(page, agent.workspaceId);
    // A finished turn makes paseo-prs refresh past its cache; the read is still paused.
    await agent.client.sendAgentMessage(agent.agentId, "status?");
    await agent.client.waitForFinish(agent.agentId, 60_000);
    const pullRequests = overview.getByTestId("overview-pull-requests").first();
    await expect(pullRequests).toContainText("#7", { timeout: 30_000 });
    await expect(pullRequests).toContainText("not refreshed");
    expect(
      (await readFakeGitHubCalls()).filter((call) => call.prs.includes(pausedPr)),
    ).toHaveLength(0);

    await expect.poll(() => Date.now(), { timeout: 40_000 }).toBeGreaterThan(resetAt + 2_000);
    await setFakeGitHub({ prs, rateLimit: null });
    await agent.client.sendAgentMessage(agent.agentId, "status?");
    await agent.client.waitForFinish(agent.agentId, 60_000);
    await expect(pullRequests).toContainText("Fix the login redirect", { timeout: 30_000 });
    await expect(pullRequests).not.toContainText("not refreshed");

    // Two reads of the same PR at once share one GitHub read (#281).
    const before = (await readFakeGitHubCalls()).filter((call) => call.prs.includes(freshPr));
    expect(before).toHaveLength(0);
    const [first, second] = await Promise.all([
      client.readChangeRequests([fakePullRequestUrl(freshPr)]),
      client.readChangeRequests([fakePullRequestUrl(freshPr)]),
    ]);
    expect(first).toEqual(second);
    expect(first).toMatchObject([{ ok: true, number: 8, title: "Speed up search", state: "open" }]);
    expect((await readFakeGitHubCalls()).filter((call) => call.prs.includes(freshPr))).toHaveLength(
      1,
    );
  } finally {
    await resetFakeGitHub();
    await agent.cleanup();
  }
});
