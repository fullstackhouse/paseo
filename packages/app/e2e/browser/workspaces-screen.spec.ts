import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { addConnectedHostAndReload } from "../support/helpers/hosts";
import { startIsolatedHostDaemon } from "../support/helpers/isolated-host-daemon";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { connectNewWorkspaceDaemonClient } from "../support/helpers/new-workspace";
import { chooseFromPhoneMore } from "../support/helpers/phone-sidebar";
import { approveClientPluginsInUi } from "../support/helpers/plugin-execution-approval";
import { pluginRequirements } from "../support/helpers/plugin-fixture";
import { getServerId } from "../support/helpers/server-id";
import { expectNoSheetOpen } from "../support/helpers/sheet";
import { waitForSettledPosition } from "../support/helpers/sheet-layout";
import { openMobileAgentSidebar } from "../support/helpers/sidebar";

const PLUGIN_ID = "workspaces-screen-test";
const GOAL = "Print a nine-page booklet";

/** `milestones`: the agent listed them. `card`: it only filled in its card. */
type Plan = "milestones" | "card";

/** A status plugin with one card, two questions and a history. */
function clientSource(workspaceId: string, agentId: string, plan: Plan): string {
  return `import React from "react";
import { Pressable, Text } from "react-native";

const workspaceId = ${JSON.stringify(workspaceId)};
export default function contribute(client) {
  const milestones = [
    { id: "drawn", title: "All pages are drawn", state: "done" },
    { id: "cover", title: "The cover is chosen", state: "current" },
    { id: "printed", title: "The booklet is printed", state: "left" },
  ];
  const status = {
    state: "waiting_on_you",
    summary: "The cover is yours to pick",
    goal: ${JSON.stringify(GOAL)},
    updatedAt: Date.now() - 60_000,
    ...(${JSON.stringify(plan)} === "milestones"
      ? { progress: { done: 1, total: 3, was: 2, milestones } }
      : {
          done: ["All pages are drawn"],
          now: "Waiting for you to pick the cover",
          next: ["You: pick the cover", "Print the booklet"],
        }),
  };
  client.addWorkspaceSummaryItem({
    id: "status",
    workspaceId,
    title: "Status",
    status,
    cards: [{ agentId: ${JSON.stringify(agentId)}, state: status.state, updatedAt: status.updatedAt, status }],
  });
  const questions = client.addWorkspaceSummaryItem({
    id: "questions",
    workspaceId,
    title: "Questions",
    needsYou: true,
    entries: [
      { id: "Q1", title: "Which cover?", agentId: ${JSON.stringify(agentId)} },
      { id: "Q2", title: "Which paper?", agentId: ${JSON.stringify(agentId)} },
    ],
    EntryComponent: ({ entryId, expanded, onExpandedChange }) => {
      const title = entryId === "Q1" ? "Which cover?" : "Which paper?";
      if (!expanded) {
        return (
          <Pressable accessibilityRole="button" onPress={() => onExpandedChange(true)}>
            <Text>{title}</Text>
          </Pressable>
        );
      }
      return (
        <>
          <Text>{title}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => questions.update({
              entries: [{ id: "Q2", title: "Which paper?", agentId: ${JSON.stringify(agentId)} }],
            })}
          >
            <Text>{"Answer " + title}</Text>
          </Pressable>
        </>
      );
    },
  });
  client.addStatusRequestHandler(async () => ({ asked: 1 }));
  client.addStatusHistoryHandler(async () => ({
    agentId: ${JSON.stringify(agentId)},
    timeline: [{ kind: "start", at: Date.UTC(2026, 0, 5, 12), goal: ${JSON.stringify(GOAL)} }],
    updates: [{ at: Date.UTC(2026, 0, 5, 12), state: "working", summary: "Sketching" }],
    before: null,
  }));
  client.addSidebarHeaderItem({
    id: "all",
    title: "Status everywhere",
    Component: () => (
      <Pressable accessibilityRole="button" onPress={() => client.openWorkspaces()}>
        <Text>Status everywhere</Text>
      </Pressable>
    ),
  });
  return () => {};
}
`;
}

async function withBooklet(plan: Plan, run: (workspaceId: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), "paseo-workspaces-screen-"));
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "workspaces-screen-",
    title: "Draw the pages",
  });
  const client = await connectNewWorkspaceDaemonClient({ ownProjects: false });
  const previous = await client.getDaemonConfig();
  try {
    await writeFile(
      path.join(directory, "paseo-plugin.json"),
      JSON.stringify({ id: PLUGIN_ID, requirements: pluginRequirements }),
    );
    await writeFile(
      path.join(directory, "index.client.tsx"),
      clientSource(workspace.workspaceId, workspace.agentId, plan),
    );
    await client.patchDaemonConfig({ pluginsEnabled: true });
    await client.installDirectoryPlugin(directory);
    await run(workspace.workspaceId);
  } finally {
    await client.removePlugin(PLUGIN_ID).catch(() => undefined);
    await client.patchDaemonConfig({ pluginsEnabled: previous.config.pluginsEnabled ?? false });
    await client.close();
    await workspace.cleanup();
    await rm(directory, { recursive: true, force: true });
  }
}

const rowOf = (page: Page, workspaceId: string, serverId = getServerId()) =>
  page.getByTestId(`workspaces-row-${serverId}:${workspaceId}`);

test("lists every host's workspaces, with details beside the list", async ({ page }) => {
  test.setTimeout(180_000);
  const secondary = await startIsolatedHostDaemon("workspaces-screen-secondary");
  try {
    const remote = await seedMockAgentWorkspace({
      repoPrefix: "workspaces-screen-remote-",
      title: "Water the plants",
      port: secondary.port,
    });
    await withBooklet("milestones", async (workspaceId) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoAppShell(page);
      await approveClientPluginsInUi(page, [PLUGIN_ID]);
      await addConnectedHostAndReload(page, {
        serverId: secondary.serverId,
        label: "garden-box",
        port: secondary.port,
        primaryLabel: "studio-mac",
      });
      const row = rowOf(page, workspaceId);
      const remoteRow = rowOf(page, remote.workspaceId, secondary.serverId);
      const details = page.getByTestId("workspaces-details");

      await test.step("a row tells the goal, the plan and whose move it is", async () => {
        await page.getByTestId("sidebar-workspaces").click();
        await expect(page).toHaveURL(/\/workspaces$/);
        await expect(
          page.getByTestId("workspaces-section-needs_you").getByTestId(/^workspaces-row-/),
        ).toHaveCount(1);
        for (const text of [
          GOAL,
          "studio-mac",
          "All pages are drawn",
          "The cover is chosen",
          "The booklet is printed",
          "Which cover?",
          "+1 more",
        ]) {
          await expect(row).toContainText(text, { timeout: 30_000 });
        }
        const move = await row.getByText("Which cover?").boundingBox();
        const done = await row.getByText("All pages are drawn").boundingBox();
        expect(move!.y).toBeLessThan(done!.y);
        await expect(remoteRow).toContainText("garden-box", { timeout: 30_000 });
        await page.screenshot({ path: test.info().outputPath("workspaces-wide.png") });
      });

      await test.step("search and grouping narrow and rearrange it, and grouping is kept", async () => {
        await page.getByTestId("workspaces-search").fill("nine-page");
        await expect(remoteRow).toHaveCount(0);
        await expect(row).toBeVisible();
        await page.getByTestId("workspaces-search").fill("nothing like it");
        await expect(page.getByTestId("workspaces-no-match")).toBeVisible();
        await page.getByRole("button", { name: "Clear search" }).last().click();
        await page.getByTestId("workspaces-group-project").click();
        await expect(page.getByTestId("workspaces-section-needs_you")).toHaveCount(0);
        await expect(row).toContainText("Needs you");
        await page.getByTestId("workspaces-group-status").click();
        await expect(page.getByTestId("workspaces-section-needs_you")).toBeVisible();
      });

      await test.step("it starts with the sidebar's category, and can switch on its own", async () => {
        const filter = page.getByTestId("workspaces-category-filter");
        await expect(filter).toHaveCount(0);
        const project = page
          .getByTestId(/^sidebar-project-row-/)
          .filter({ hasText: "workspaces-screen-remote-" });
        await project.click({ button: "right" });
        await page.getByTestId(/^sidebar-project-menu-category-/).click();
        await page.getByTestId("project-category-assign-create").click();
        await page.getByTestId("project-category-create-name").fill("Garden");
        await page.getByTestId("project-category-create-submit").click();
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await expect(filter).toContainText("All projects");
        await expect(row).toBeVisible();

        const sidebarSwitcher = page.getByTestId("sidebar-project-category-switcher");
        await sidebarSwitcher.click();
        await page.getByTestId("sidebar-project-category-Garden").click();
        await expect(filter).toContainText("Garden");
        await expect(remoteRow).toBeVisible();
        await expect(row).toHaveCount(0);
        await expect(page.getByTestId("workspaces-nothing-needs-you")).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("workspaces-category.png") });

        await filter.click();
        await page.getByTestId("workspaces-category-uncategorized").click();
        await expect(row).toBeVisible();
        await expect(remoteRow).toHaveCount(0);
        await expect(sidebarSwitcher).toContainText("Garden");

        await page.getByTestId("workspaces-search").fill("garden-box");
        await page.getByTestId("workspaces-show-all-projects").click();
        await expect(remoteRow).toBeVisible();
        await page.getByTestId("workspaces-search").fill("");

        await sidebarSwitcher.click();
        await page.getByTestId("sidebar-project-category-uncategorized").click();
        await expect(filter).toContainText("Uncategorized");
        await sidebarSwitcher.click();
        await page.getByTestId("sidebar-project-category-all").click();
        await expect(row).toBeVisible();
        await expect(remoteRow).toBeVisible();
      });

      await test.step("details open beside the list, with the way from the start", async () => {
        await row.click();
        await expect(details).toContainText("Which paper?");
        await expect(details.getByTestId("status-history-start")).toContainText(GOAL);
        await expect(remoteRow).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("workspaces-details.png") });
        await details.getByTestId("workspaces-details-close").click();
        await expect(details).toHaveCount(0);
      });

      await test.step("the board has a column per status, and a card says where the work stands", async () => {
        await page.getByTestId("workspaces-layout-board").click();
        for (const status of ["needs_you", "moving", "waiting", "ready"]) {
          await expect(page.getByTestId(`workspaces-section-${status}`)).toBeVisible();
        }
        await expect(
          page.getByTestId("workspaces-section-needs_you").getByTestId(/^workspaces-row-/),
        ).toHaveCount(1);
        for (const text of ["The cover is yours to pick", "Which cover?", "+1 more", "1 of 3"]) {
          await expect(row).toContainText(text);
        }
        await expect(row).not.toContainText("All pages are drawn");
        await expect(page.getByTestId("workspaces-group-by")).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("workspaces-board.png") });
      });

      await test.step("a question is answered in the details, and the next one opens", async () => {
        await row.click();
        await expect(details).toContainText(GOAL);
        await page.screenshot({ path: test.info().outputPath("workspaces-board-details.png") });
        await details.getByRole("button", { name: "Answer Which cover?" }).click();
        await expect(details.getByRole("button", { name: "Answer Which paper?" })).toBeVisible();
        await expect(row).toContainText("Which paper?");
        await expect(row).not.toContainText("Which cover?");
        await details.getByTestId("workspaces-details-close").click();
      });

      await test.step("a narrow window falls back to the list, and the board is kept", async () => {
        await page.setViewportSize({ width: 1100, height: 900 });
        await expect(page.getByTestId("workspaces-board")).toHaveCount(0);
        await expect(page.getByTestId("workspaces-layout")).toHaveCount(0);
        await expect(row).toBeVisible();
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(page.getByTestId("workspaces-board")).toBeVisible();
        await page.getByTestId("workspaces-layout-list").click();
        await expect(page.getByTestId("workspaces-board")).toHaveCount(0);
      });

      await test.step("a host that goes offline keeps its rows, which can't open", async () => {
        await secondary.close();
        await remoteRow.click();
        await expect(details).toContainText("garden-box is offline", { timeout: 60_000 });
        await expect(details.getByTestId("workspaces-details-open")).toBeDisabled();
        await expect(page.getByTestId("workspaces-host-notices")).toHaveCount(0);
      });

      await test.step("Open workspace goes there, and a plugin can lead back", async () => {
        await page.getByTestId("workspaces-search").fill("booklet");
        await row.click();
        await details.getByTestId("workspaces-details-open").click();
        await expect(page).toHaveURL(/\/workspace\//);
        await page.getByRole("button", { name: "Status everywhere" }).click();
        await expect(page).toHaveURL(/\/workspaces$/);
        await expect(page.getByTestId("workspaces-search")).toHaveValue("booklet");
      });
    });
  } finally {
    await secondary.close();
  }
});

test("on a phone the details cover the list, and Back returns to it", async ({ page }) => {
  test.setTimeout(180_000);
  await withBooklet("card", async (workspaceId) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoAppShell(page);
    await approveClientPluginsInUi(page, [PLUGIN_ID]);
    await openMobileAgentSidebar(page);
    await chooseFromPhoneMore(page, "Workspaces");
    const row = rowOf(page, workspaceId);
    await expect(row).toContainText("Which cover?", { timeout: 30_000 });
    await expect(row).toContainText("Print the booklet");
    await expect(row).not.toContainText("pick the cover");
    await expectNoSheetOpen(page);
    await page.screenshot({ path: test.info().outputPath("workspaces-phone.png") });

    await row.click();
    await expect(page.getByTestId("workspaces-details")).toContainText("Which paper?");
    // What the row leaves out, the details still say.
    await expect(page.getByTestId("workspaces-details")).toContainText(
      "Waiting for you to pick the cover",
    );
    await expect(row).toBeHidden();
    await page.screenshot({ path: test.info().outputPath("workspaces-phone-details.png") });
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(row).toBeVisible();
  });
});

test("on a phone the category filter fits a long name beside the host filter", async ({ page }) => {
  test.setTimeout(180_000);
  const name = "Client websites and online shops for the spring season";
  const secondary = await startIsolatedHostDaemon("workspaces-screen-phone");
  try {
    await withBooklet("card", async (workspaceId) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoAppShell(page);
      await approveClientPluginsInUi(page, [PLUGIN_ID]);
      await page.evaluate(
        (category) => {
          const state = { categories: [category], assignments: {}, selection: category.id };
          localStorage.setItem("project-categories", JSON.stringify({ state, version: 1 }));
        },
        { id: "long", name },
      );
      await addConnectedHostAndReload(page, {
        serverId: secondary.serverId,
        label: "garden-box",
        port: secondary.port,
        primaryLabel: "studio-mac",
      });
      await openMobileAgentSidebar(page);
      await chooseFromPhoneMore(page, "Workspaces");
      await expectNoSheetOpen(page);

      const filter = page.getByTestId("workspaces-category-filter");
      const row = rowOf(page, workspaceId);
      await expect(page.getByTestId("workspaces-host-filter")).toBeVisible();
      await expect(filter).toContainText(name);
      // Nothing is in the category yet, so the way out is offered.
      await expect(page.getByTestId("workspaces-show-all-projects")).toBeVisible({
        timeout: 30_000,
      });
      for (const testId of [
        "workspaces-host-filter",
        "workspaces-category-filter",
        "workspaces-group-by",
        "workspaces-search",
      ]) {
        const box = await page.getByTestId(testId).boundingBox();
        expect(box!.x, testId).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, testId).toBeLessThanOrEqual(390);
      }
      // The long name is cut, and the icons beside it keep their size.
      const hostIcon = page.getByTestId("workspaces-host-filter").locator("svg").last();
      const iconWidth = (await hostIcon.boundingBox())!.width;
      for (const icon of await filter.locator("svg").all()) {
        expect((await icon.boundingBox())!.width).toBe(iconWidth);
      }
      await page.screenshot({ path: test.info().outputPath("workspaces-phone-category.png") });

      await filter.click();
      const uncategorized = page.getByTestId("workspaces-category-uncategorized");
      await expect(uncategorized).toBeInViewport({ ratio: 1 });
      await waitForSettledPosition(uncategorized);
      await page.screenshot({
        path: test.info().outputPath("workspaces-phone-category-sheet.png"),
      });
      await uncategorized.click();
      await expectNoSheetOpen(page);
      await expect(filter).toContainText("Uncategorized");
      await expect(row).toBeVisible();
      await page.screenshot({ path: test.info().outputPath("workspaces-phone-uncategorized.png") });
    });
  } finally {
    await secondary.close();
  }
});
