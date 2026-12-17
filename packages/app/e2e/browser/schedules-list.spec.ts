import path from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { addScheduleHostAndReload, createScheduleHost } from "../support/helpers/schedule-host";
import {
  deleteSeededSchedule,
  runScheduleOnceToEnd,
  seedPausedSchedule,
} from "../support/helpers/schedules";
import { seedWorkspace, type SeededWorkspace } from "../support/helpers/seed-client";
import { waitForSidebarHydration } from "../support/helpers/workspace-ui";
import { buildSchedulesRoute } from "../../src/utils/host-routes";

/** Side padding of the desktop list; the row layout reads the width inside it. */
const LIST_PADDING_X = 24;

type Cleanups = Array<() => Promise<void>>;

async function runCleanups(cleanupTasks: Cleanups): Promise<void> {
  const failures: unknown[] = [];
  for (const cleanup of cleanupTasks.toReversed()) {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
    }
  }
  cleanupTasks.length = 0;
  if (failures.length > 0) {
    throw new AggregateError(failures, "Test cleanup failed");
  }
}

/** Seeds a schedule whose run failed before its agent started: its folder doesn't exist. */
async function seedFailedSchedule(
  workspace: SeededWorkspace,
  cleanupTasks: Cleanups,
): Promise<string> {
  const id = await seedPausedSchedule(workspace, {
    name: `Failed run ${Date.now()}`,
    cwd: path.join(workspace.repoPath, "missing-folder"),
  });
  cleanupTasks.push(() => deleteSeededSchedule(workspace, id));
  await runScheduleOnceToEnd(workspace, id);
  return id;
}

/** The run's folder is gone, so the schedule completes: its row lists under Ended. */
async function openEndedSchedules(page: Page): Promise<void> {
  await page.goto(buildSchedulesRoute());
  await page.getByTestId("schedules-filter-ended").click();
}

function runsSheet(page: Page) {
  return page.getByTestId("schedule-runs-sheet");
}

async function expectFailedRunPage(page: Page): Promise<void> {
  const sheet = runsSheet(page);
  await expect(sheet.getByTestId(/^schedule-run-page-/)).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText("missing-folder no longer exists");
  await expect(page.getByTestId("schedule-run-open-agent")).toHaveCount(0);
}

/** The list's width inside its side padding, as the row layout reads it. */
async function listWidth(page: Page): Promise<number> {
  const box = await page.getByTestId("schedules-table").boundingBox();
  if (!box) throw new Error("Expected the schedules list to be laid out");
  return box.width - 2 * LIST_PADDING_X;
}

/** Resizes the window until the list is `target` wide, whatever the sidebar takes. */
async function setListWidth(page: Page, target: number): Promise<void> {
  await expect(async () => {
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Expected a viewport");
    const width = await listWidth(page);
    if (Math.abs(width - target) > 2) {
      await page.setViewportSize({
        width: Math.round(viewport.width + target - width),
        height: viewport.height,
      });
    }
    expect(Math.abs((await listWidth(page)) - target)).toBeLessThanOrEqual(2);
  }).toPass({ timeout: 15_000 });
}

test.describe("Schedules list", () => {
  const cleanupTasks: Cleanups = [];

  test.afterEach(async () => {
    await runCleanups(cleanupTasks);
  });

  test("Failed opens the run's page and Back goes to the runs", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "schedule-failed-run-", git: false });
    cleanupTasks.push(() => workspace.cleanup());
    const id = await seedFailedSchedule(workspace, cleanupTasks);

    await openEndedSchedules(page);
    const lastRun = page.getByTestId(`schedule-last-run-${id}`);
    await expect(lastRun).toContainText("Failed", { timeout: 30_000 });
    await lastRun.click();

    await expectFailedRunPage(page);
    await expect(page.getByTestId("schedule-form-sheet")).toHaveCount(0);

    await runsSheet(page).getByTestId("sheet-header-back").click();
    await expect(runsSheet(page).getByTestId("schedule-runs-list")).toBeVisible();
    await expect(runsSheet(page).getByTestId(/^schedule-run-page-/)).toHaveCount(0);
  });

  test("a search with no match offers to clear it", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "schedule-search-", git: false });
    cleanupTasks.push(() => workspace.cleanup());
    const id = await seedPausedSchedule(workspace, { name: `Searchable ${Date.now()}` });
    cleanupTasks.push(() => deleteSeededSchedule(workspace, id));

    await page.goto(buildSchedulesRoute());
    const row = page.getByTestId(`schedule-row-${id}`);
    await expect(row).toBeVisible({ timeout: 30_000 });

    const search = page.getByTestId("schedules-search");
    await search.fill("no such schedule");
    await expect(page.getByText("No schedules match “no such schedule”.")).toBeVisible();
    await expect(row).toHaveCount(0);

    await page.getByTestId("schedules-clear-search").click();
    await expect(row).toBeVisible();
    await expect(search).toHaveValue("");
    await expect(page.getByTestId("schedules-no-match")).toHaveCount(0);
  });

  test("narrow desktop lists move the host out of its column, then stack", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "schedule-two-hosts-", git: false });
    cleanupTasks.push(() => workspace.cleanup());
    const secondary = await createScheduleHost();
    cleanupTasks.push(() => secondary.cleanup());
    const id = await seedPausedSchedule(secondary, { name: `Two hosts ${Date.now()}` });
    cleanupTasks.push(() => deleteSeededSchedule(secondary, id));

    await gotoAppShell(page);
    await waitForSidebarHydration(page);
    await page.goto(buildSchedulesRoute());
    await addScheduleHostAndReload({
      page,
      serverId: secondary.serverId,
      label: secondary.label,
      port: secondary.port,
    });
    const row = page.getByTestId(`schedule-row-${id}`);
    await expect(row).toBeVisible({ timeout: 30_000 });
    const header = page.getByTestId("schedules-column-header");

    await test.step("828–944px: columns without Host, the host under the name", async () => {
      await setListWidth(page, 880);
      await expect(header).toBeVisible();
      await expect(header).toContainText("Last run");
      await expect(header).not.toContainText("Host");
      await expect(row).toContainText(secondary.label);
      await expect(page.getByTestId(`schedule-row-meta-${id}`)).toHaveCount(0);
    });

    await test.step("below 828px: stacked rows, the host in the meta line", async () => {
      await setListWidth(page, 760);
      await expect(header).toHaveCount(0);
      await expect(page.getByTestId(`schedule-row-meta-${id}`)).toContainText(secondary.label);
    });
  });
});

test.describe("Schedules list on a touch screen", () => {
  test.use({ viewport: { width: 1194, height: 834 }, isMobile: true, hasTouch: true });
  const cleanupTasks: Cleanups = [];

  test.afterEach(async () => {
    await runCleanups(cleanupTasks);
  });

  test("a tap just off Failed or on its reason opens the run, not the editor", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "schedule-touch-target-", git: false });
    cleanupTasks.push(() => workspace.cleanup());
    const id = await seedFailedSchedule(workspace, cleanupTasks);

    async function measureFailedLabel() {
      await openEndedSchedules(page);
      const lastRun = page.getByTestId(`schedule-last-run-${id}`);
      const label = lastRun.getByText(/^Failed/);
      await expect(label).toBeVisible({ timeout: 30_000 });
      const hitArea = await lastRun.boundingBox();
      const ink = await label.boundingBox();
      if (!hitArea || !ink) throw new Error("Expected the Last run cell to be laid out");
      return { hitArea, ink };
    }

    await test.step("10px above Failed: outside its ink, inside the 44pt hit area", async () => {
      const { hitArea, ink } = await measureFailedLabel();
      expect(hitArea.height).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(ink.x + ink.width / 2, ink.y - 10);
      await expectFailedRunPage(page);
      await expect(page.getByTestId("schedule-form-sheet")).toHaveCount(0);
    });

    await test.step("8px below Failed, on the failure reason", async () => {
      const { ink } = await measureFailedLabel();
      await page.touchscreen.tap(ink.x + ink.width / 2, ink.y + ink.height + 8);
      await expectFailedRunPage(page);
      await expect(page.getByTestId("schedule-form-sheet")).toHaveCount(0);
    });
  });
});
