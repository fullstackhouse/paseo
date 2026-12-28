import type { AgentProfile } from "@getpaseo/protocol/messages";
import { expect, test } from "../support/fixtures";
import { seedAgentProfiles } from "../support/helpers/agent-profiles";
import { seedWorkspace } from "../support/helpers/seed-client";
import { buildSchedulesRoute } from "../../src/utils/host-routes";

interface ScheduleConfig {
  provider: string;
  cwd: string;
  model?: string;
  modeId?: string;
  profileId?: string;
}

interface ScheduleClient {
  scheduleCreate(input: {
    prompt: string;
    name: string;
    cadence: { type: "cron"; expression: string };
    target: { type: "new-agent"; config: ScheduleConfig };
    runOnCreate: boolean;
  }): Promise<{ schedule: { id: string } | null; error: string | null }>;
  scheduleInspect(input: {
    id: string;
  }): Promise<{ schedule: { target: { config: ScheduleConfig } } | null }>;
  scheduleDelete(input: { id: string }): Promise<unknown>;
}

const NIGHTLY: AgentProfile = {
  id: "nightly",
  name: "Nightly",
  provider: "mock",
  model: "ten-second-stream",
  modeId: "load-test",
};

test("a schedule follows the agent profile picked in its form", async ({ page }) => {
  const cleanups: Array<() => Promise<unknown>> = [];
  try {
    const profiles = await seedAgentProfiles([NIGHTLY]);
    cleanups.push(() => profiles.restore());
    const workspace = await seedWorkspace({ repoPrefix: "schedule-profile-" });
    cleanups.push(() => workspace.cleanup());
    const client = workspace.client as unknown as ScheduleClient;
    const { schedule } = await client.scheduleCreate({
      prompt: "Say hello from the scheduled agent.",
      name: "Morning triage",
      cadence: { type: "cron", expression: "0 9 * * *" },
      target: {
        type: "new-agent",
        config: {
          provider: "mock",
          cwd: workspace.repoPath,
          model: "one-minute-stream",
          modeId: "load-test",
        },
      },
      runOnCreate: false,
    });
    const id = schedule!.id;
    cleanups.push(() => client.scheduleDelete({ id }));
    const savedConfig = async () =>
      (await client.scheduleInspect({ id })).schedule?.target.config ?? null;

    await page.goto(buildSchedulesRoute());
    const row = page.getByTestId(`schedule-row-${id}`);
    const form = page.getByTestId("schedule-form-sheet");
    const profileTrigger = page.getByTestId("schedule-profile-trigger");
    const modelTrigger = page.getByTestId("schedule-model-trigger");

    await test.step("picking a profile replaces the model controls and is saved", async () => {
      await row.click({ timeout: 30_000 });
      await expect(profileTrigger).toContainText("None, choose a model", { timeout: 30_000 });
      await expect(modelTrigger).toBeVisible({ timeout: 30_000 });
      await profileTrigger.click();
      await page.getByTestId("schedule-profile-option-nightly").click();
      await expect(profileTrigger).toContainText("Nightly");
      await expect(modelTrigger).toHaveCount(0);
      await page.getByTestId("schedule-form-submit").click();
      await expect(form).toHaveCount(0, { timeout: 30_000 });
      expect(await savedConfig()).toMatchObject({
        profileId: "nightly",
        model: "ten-second-stream",
      });
    });

    await test.step("going back to None saves a model of its own", async () => {
      await row.click();
      await expect(profileTrigger).toContainText("Nightly", { timeout: 30_000 });
      await profileTrigger.click();
      await page.getByTestId("schedule-profile-option-none").click();
      await expect(modelTrigger).toContainText("Ten second stream", { timeout: 30_000 });
      await page.getByTestId("schedule-form-submit").click();
      await expect(form).toHaveCount(0, { timeout: 30_000 });
      const config = await savedConfig();
      expect(config).toMatchObject({ model: "ten-second-stream" });
      expect(config).not.toHaveProperty("profileId");
    });
  } finally {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  }
});
