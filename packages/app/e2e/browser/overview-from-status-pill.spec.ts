import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { connectNewWorkspaceDaemonClient } from "../support/helpers/new-workspace";
import { approveClientPluginsInUi } from "../support/helpers/plugin-execution-approval";
import { pluginRequirements } from "../support/helpers/plugin-fixture";
import {
  closeSheet,
  expectNoSheetOpen,
  expectOneSheetOpen,
  expectSheetAtSnap,
  sheet,
} from "../support/helpers/sheet";
import {
  expectMobileExplorerHidden,
  expectMobileExplorerVisible,
} from "../support/helpers/sidebar";

const PLUGIN_ID = "status-pill-test";
const WIDE = { width: 1440, height: 900 };
const COMPACT = { width: 390, height: 844 };

interface Chats {
  workspaceId: string;
  drawing: string;
  exporting: string;
}

/**
 * A status plugin as paseo-status is one: a pill per chat that opens Overview for it, a card for the
 * first chat only, one question, and a panel that lives in the Explorer.
 */
function clientSource({ workspaceId, drawing, exporting }: Chats): string {
  return `import React from "react";
import { Pressable, Text } from "react-native";

const workspaceId = ${JSON.stringify(workspaceId)};

export default function contribute(client) {
  client.addWorkspacePanel({
    id: "notes",
    title: "Handoff notes",
    icon: "StickyNote",
    context: "workspace",
    locations: ["explorer"],
    Component: ({ theme }) => <Text style={{ color: theme.colors.foreground }}>Notes body</Text>,
  });
  const cards = (list) => ({
    status: list[0].status,
    cards: list,
  });
  const card = (agentId, summary, updatedAt, progress) => ({
    agentId,
    state: "done",
    updatedAt,
    status: { state: "done", summary, updatedAt, progress },
  });
  const cover = { id: "cover", title: "The cover is printed", state: "left" };
  const drawn = { id: "drawn", title: "All pages are drawn", state: "done" };
  const progress = {
    done: 1,
    total: 2,
    was: 1,
    milestones: [drawn, cover],
  };
  let historyFails = true;
  client.addStatusHistoryHandler(async ({ agentId, before }) => {
    if (historyFails) {
      historyFails = false;
      throw new Error("Not now");
    }
    const update = (at, summary) => ({ at, state: "working", summary });
    return {
      agentId,
      timeline: [
        { kind: "start", at: Date.UTC(2026, 0, 5, 12), goal: "Print a nine-page booklet" },
        { kind: "added", at: Date.UTC(2026, 0, 6, 12), milestones: [cover] },
        { kind: "finished", at: Date.UTC(2026, 0, 7, 12), milestone: drawn },
      ],
      updates: before ? [update(1, "Sketching page one")] : [update(3, "Inking"), update(2, "Sketching")],
      before: before ? null : 1,
    };
  });
  const drawing = card(${JSON.stringify(drawing)}, "All nine pages are drawn", Date.now() - 60_000, progress);
  const status = client.addWorkspaceSummaryItem({
    id: "status",
    workspaceId,
    title: "Status",
    ...cards([drawing]),
  });
  const question = client.addWorkspaceSummaryItem({
    id: "questions",
    workspaceId,
    title: "Questions",
    needsYou: true,
    entries: [{ id: "Q1", title: "Which cover?" }],
    EntryComponent: () => (
      <Pressable accessibilityRole="button" onPress={() => question.update({ needsYou: false, entries: [] })}>
        <Text>Use the blue cover</Text>
      </Pressable>
    ),
  });
  client.addWorkspaceSummaryItem({
    id: "notes",
    workspaceId,
    title: "Notes",
    label: "2 notes",
    panelId: "notes",
  });
  client.addStatusRequestHandler(async ({ agentId }) => {
    status.update(cards([card(agentId, "Exporting page four", Date.now()), drawing]));
    return { asked: 1 };
  });
  for (const agentId of ${JSON.stringify([drawing, exporting])}) {
    client.addComposerPill({
      id: "status-" + agentId,
      workspaceId,
      agentId,
      button: {
        title: "Chat status",
        icon: "Activity",
        behavior: {
          kind: "action",
          onPress() {
            const layout = client.workspaceLayout(workspaceId);
            const { explorer, panes, tabs } = layout.get();
            const shown = panes.find((pane) => pane.kind === "explorer")?.activeTabId;
            const tab = tabs.find((candidate) => candidate.id === shown);
            if (explorer.visible && tab?.panelId === "paseo/overview" && tab.params.agentId === agentId) {
              layout.explorer.hide();
              return;
            }
            layout.open({ panelId: "paseo/overview", params: { agentId } });
          },
        },
      },
    });
  }
  return () => {};
}
`;
}

async function withStatusPlugin(run: (chats: Chats) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), "paseo-status-pill-"));
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "overview-from-pill-",
    title: "Draw the pages",
  });
  const client = await connectNewWorkspaceDaemonClient({ ownProjects: false });
  const previous = await client.getDaemonConfig();
  try {
    const second = await workspace.client.createAgent({
      provider: "mock",
      cwd: workspace.cwd,
      workspaceId: workspace.workspaceId,
      title: "Export the pages",
      modeId: "load-test",
      model: "e2e-fast-stream",
    });
    const chats = {
      workspaceId: workspace.workspaceId,
      drawing: workspace.agentId,
      exporting: second.id,
    };
    await writeFile(
      path.join(directory, "paseo-plugin.json"),
      JSON.stringify({ id: PLUGIN_ID, requirements: pluginRequirements }),
    );
    await writeFile(path.join(directory, "index.client.tsx"), clientSource(chats));
    await client.patchDaemonConfig({ pluginsEnabled: true });
    await client.installDirectoryPlugin(directory);
    await run(chats);
  } finally {
    await client.removePlugin(PLUGIN_ID).catch(() => undefined);
    await client.patchDaemonConfig({ pluginsEnabled: previous.config.pluginsEnabled ?? false });
    await client.close();
    await workspace.cleanup();
    await rm(directory, { recursive: true, force: true });
  }
}

async function pressStatusPill(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Chat status" })
    .filter({ visible: true })
    .first()
    .click({ timeout: 30_000 });
}

test("on a phone the status pill opens Overview over the chat", async ({ page }) => {
  test.setTimeout(180_000);
  await withStatusPlugin(async ({ workspaceId, drawing, exporting }) => {
    await page.setViewportSize(COMPACT);
    await openAgentRoute(page, { workspaceId, agentId: drawing });
    await approveClientPluginsInUi(page, [PLUGIN_ID]);
    const overview = sheet(page, "Overview");

    await test.step("the sheet shows this chat's card and says whose it is", async () => {
      await pressStatusPill(page);
      await expectSheetAtSnap(page, "Overview");
      await expect(overview.getByTestId("overview-status")).toContainText(
        "All nine pages are drawn",
      );
      await expect(overview.getByTestId("overview-status-chat")).toContainText("Draw the pages");
    });

    await test.step("the plan counts the milestones and unfolds into how the job went", async () => {
      const plan = overview.getByTestId("overview-plan");
      await expect(plan).toContainText("1 of 2");
      await expect(plan).toContainText("All pages are drawn");
      await expect(plan).toContainText("The cover is printed");

      await overview.getByTestId("overview-history-toggle").click();
      await overview.getByTestId("status-history-error").getByRole("button").click();
      const history = overview.getByTestId("status-history");
      await expect(history.getByTestId("status-history-start")).toContainText(
        "Print a nine-page booklet",
      );
      await expect(history.getByTestId("status-history-done")).toContainText("All pages are drawn");
      await expect(history.getByTestId("status-history-left")).toContainText(
        "The cover is printed",
      );
      await expect(plan).not.toContainText("The cover is printed");

      await history.getByTestId("status-history-all").click();
      const updates = overview.getByTestId("status-history-updates");
      await expect(updates).toContainText("Inking");
      await updates.getByTestId("status-history-older").click();
      await expect(updates).toContainText("Sketching page one");
      await updates.getByTestId("status-history-back").click();
      await overview.getByTestId("overview-history-toggle").click();
      await expect(plan).toContainText("The cover is printed");
    });

    await test.step("a question is answered in the sheet", async () => {
      await overview.getByRole("button", { name: "Use the blue cover" }).click();
      await expect(overview.getByText("Which cover?")).toHaveCount(0);
      await expectOneSheetOpen(page);
    });

    await test.step("a row that lives in the Explorer opens it in place of the sheet", async () => {
      await overview.getByTestId(`overview-plugin-${PLUGIN_ID}-notes`).click();
      await expectMobileExplorerVisible(page);
      await expect(page.getByText("Notes body")).toBeVisible();
      await expectNoSheetOpen(page);
    });

    await test.step("a chat with no status offers to ask for one", async () => {
      await openAgentRoute(page, { workspaceId, agentId: exporting });
      await expectMobileExplorerHidden(page);
      await pressStatusPill(page);
      await expect(overview.getByTestId("overview-no-status")).toBeVisible();
      await overview.getByTestId("overview-ask-status").click();
      await expect(overview.getByTestId("overview-status")).toContainText("Exporting page four");
      await expect(overview.getByTestId("overview-status-refresh")).toBeVisible();
      await closeSheet(page, "Overview");
    });
  });
});

test("on a wide screen the status pill opens and closes Overview in the Explorer", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await withStatusPlugin(async ({ workspaceId, drawing }) => {
    await page.setViewportSize(WIDE);
    await openAgentRoute(page, { workspaceId, agentId: drawing });
    await approveClientPluginsInUi(page, [PLUGIN_ID]);
    const status = page
      .getByTestId("workspace-explorer-sidebar")
      .getByTestId("overview-status-chat");

    // Entering may already show Overview, for the workspace rather than for this chat.
    await pressStatusPill(page);
    await expect(status).toContainText("Draw the pages");
    await expect(page.getByTestId("workspace-tab-overview")).toHaveCount(1);
    await expectNoSheetOpen(page);

    await pressStatusPill(page);
    await expect(page.getByTestId("workspace-explorer-sidebar")).toBeHidden();
  });
});
