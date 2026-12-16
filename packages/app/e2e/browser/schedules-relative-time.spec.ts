import { expect, test, type Page } from "../support/fixtures";
import { seedWorkspace, type SeededWorkspace } from "../support/helpers/seed-client";
import { buildSchedulesRoute } from "../../src/utils/host-routes";

interface ScheduleSeedClient {
  scheduleCreate(input: {
    prompt: string;
    name?: string;
    cadence: { type: "cron"; expression: string };
    target: {
      type: "new-agent";
      config: {
        provider: "mock";
        cwd: string;
        model: string;
        modeId: string;
        title: string;
      };
    };
    runOnCreate: boolean;
  }): Promise<{ schedule: { id: string; createdAt: string } | null; error: string | null }>;
  schedulePause(input: { id: string }): Promise<{ error: string | null }>;
  scheduleRunOnce(input: { id: string }): Promise<{ error: string | null }>;
  scheduleLogs(input: { id: string }): Promise<{
    runs: Array<{ startedAt: string; endedAt: string | null }>;
    error: string | null;
  }>;
  scheduleDelete(input: { id: string }): Promise<{ error: string | null }>;
}

interface SeededSchedule {
  id: string;
}

async function seedPausedSchedule(
  workspace: SeededWorkspace,
  name: string,
): Promise<SeededSchedule> {
  const client = workspace.client as unknown as ScheduleSeedClient;
  const result = await client.scheduleCreate({
    prompt: "Say hello from the scheduled agent.",
    name,
    cadence: { type: "cron", expression: "0 9 * * *" },
    target: {
      type: "new-agent",
      config: {
        provider: "mock",
        cwd: workspace.repoPath,
        model: "ten-second-stream",
        modeId: "load-test",
        title: name,
      },
    },
    runOnCreate: false,
  });
  if (!result.schedule) {
    throw new Error(result.error ?? "Failed to seed schedule");
  }
  const { id } = result.schedule;
  const paused = await client.schedulePause({ id });
  if (paused.error) {
    throw new Error(paused.error);
  }
  return { id };
}

/** Runs the schedule once and waits for the run to end; returns when it started. */
async function runOnceToEnd(workspace: SeededWorkspace, id: string): Promise<number> {
  const client = workspace.client as unknown as ScheduleSeedClient;
  const started = await client.scheduleRunOnce({ id });
  if (started.error) {
    throw new Error(started.error);
  }
  let startedAt: string | null = null;
  await expect
    .poll(
      async () => {
        const logs = await client.scheduleLogs({ id });
        const run = logs.runs.at(-1);
        startedAt = run?.endedAt ? run.startedAt : null;
        return startedAt !== null;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  return Date.parse(startedAt ?? "");
}

async function deleteSeededSchedule(workspace: SeededWorkspace, id: string): Promise<void> {
  const client = workspace.client as unknown as ScheduleSeedClient;
  const result = await client.scheduleDelete({ id });
  if (result.error) {
    throw new Error(result.error);
  }
}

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
    const schedule = await seedPausedSchedule(workspace, `Relative time ${Date.now()}`);
    cleanupTasks.push(() => deleteSeededSchedule(workspace, schedule.id));
    const startedAt = await runOnceToEnd(workspace, schedule.id);

    await openSchedulesAt(page, startedAt);
    await expectLastRunText(page, schedule.id, "just now");

    await letTimePass(page, "03:00");

    await expectLastRunText(page, schedule.id, "3m ago");
  });
});
