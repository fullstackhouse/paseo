import { expect, test, type Page } from "../support/fixtures";
import {
  deleteSeededSchedule,
  runScheduleOnceToEnd,
  seedPausedSchedule,
} from "../support/helpers/schedules";
import { seedWorkspace } from "../support/helpers/seed-client";
import { buildSchedulesRoute } from "../../src/utils/host-routes";

/** Opens Schedules with the browser clock frozen at `time`, so the page cannot age it. */
async function openSchedulesAt(page: Page, time: number): Promise<void> {
  await page.clock.install({ time });
  await page.goto(buildSchedulesRoute());
}

async function letTimePass(page: Page, duration: string): Promise<void> {
  await page.clock.fastForward(duration);
}

async function expectLastRunText(page: Page, scheduleId: string, text: string): Promise<void> {
  await expect(page.getByTestId(`schedule-last-run-${scheduleId}`)).toHaveText(text, {
    timeout: 30_000,
  });
}

test.describe("Schedule relative timestamps", () => {
  const cleanupTasks: Array<() => Promise<void>> = [];

  test.afterEach(async () => {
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
  });

  test("an idle schedule row keeps its last run age current", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "schedule-relative-time-", git: false });
    cleanupTasks.push(() => workspace.cleanup());
    const scheduleId = await seedPausedSchedule(workspace, { name: `Relative time ${Date.now()}` });
    cleanupTasks.push(() => deleteSeededSchedule(workspace, scheduleId));
    const startedAt = await runScheduleOnceToEnd(workspace, scheduleId);

    await openSchedulesAt(page, startedAt);
    await expectLastRunText(page, scheduleId, "just now");

    await letTimePass(page, "03:00");

    await expectLastRunText(page, scheduleId, "3m ago");
  });
});
