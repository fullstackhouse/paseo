import { expect, test, type Page } from "../support/fixtures";
import { seedAgentProfiles, seedModelProvider } from "../support/helpers/agent-profiles";
import { gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { expectRememberedModel } from "../support/helpers/model-memory";
import { openGlobalNewWorkspaceComposer } from "../support/helpers/new-workspace";
import { seedWorkspace } from "../support/helpers/seed-client";
import { waitForSidebarHydration } from "../support/helpers/workspace-ui";

const COMPOSER_PROVIDER = "project-card-composer";
const COMPOSER_MODEL = { id: "composer-model", label: "Composer model", description: "Picked" };

async function storeComposerChoice(page: Page) {
  await page.addInitScript(
    ({ provider, model }) => {
      localStorage.setItem(
        "@paseo:create-agent-preferences",
        JSON.stringify({ provider, providerPreferences: { [provider]: { model } } }),
      );
    },
    { provider: COMPOSER_PROVIDER, model: COMPOSER_MODEL.id },
  );
}

function projectCard(page: Page, repoPrefix: string) {
  return page
    .getByTestId(/^new-workspace-recent-project-/)
    .and(page.getByRole("radio"))
    .filter({ hasText: repoPrefix, visible: true });
}

/** Projects whose last agents ran on a current and a dropped model, and one with no agent. */
async function seedProjects() {
  const cleanups: Array<() => Promise<void>> = [];
  const restore = async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  };
  try {
    const provider = await seedModelProvider({
      id: COMPOSER_PROVIDER,
      label: "Composer provider",
      models: [COMPOSER_MODEL],
      command: [process.execPath],
    });
    cleanups.push(() => provider.restore());
    for (const { repoPrefix, model } of [
      { repoPrefix: "card-current-", model: "ten-second-stream" },
      { repoPrefix: "card-dropped-", model: "dropped-stream" },
    ]) {
      const agent = await seedMockAgentWorkspace({
        repoPrefix,
        title: repoPrefix,
        model,
        modeId: "approval-test",
        // Neither the composer's level nor the mock's default, so only the card can set it.
        thinkingOptionId: "medium",
        initialPrompt: "Record this setup on the project",
      });
      cleanups.push(agent.cleanup);
    }
    const start = await seedWorkspace({ repoPrefix: "card-no-agent-" });
    cleanups.push(start.cleanup);
    return { workspaceId: start.workspaceId, restore };
  } catch (error) {
    await restore();
    throw error;
  }
}

async function openCards(page: Page, workspaceId: string) {
  await gotoWorkspace(page, workspaceId);
  await waitForSidebarHydration(page);
  await openGlobalNewWorkspaceComposer(page);
  await expectRememberedModel(page, COMPOSER_MODEL.label);
}

async function expectComposerModeAndThinking(page: Page, mode: string, thinking: string) {
  await expect(page.getByTestId("mode-control").filter({ visible: true })).toContainText(mode);
  await expect(page.getByTestId("agent-thinking-selector").filter({ visible: true })).toContainText(
    thinking,
  );
}

test.describe("New workspace project cards", () => {
  test.describe.configure({ timeout: 120_000 });

  test("a card applies the provider, model, mode and thinking it shows", async ({ page }) => {
    const projects = await seedProjects();
    try {
      await storeComposerChoice(page);
      await openCards(page, projects.workspaceId);

      const current = projectCard(page, "card-current-");
      await expect(current).toContainText("Ten second stream · Approval test · Medium");
      await current.click();
      await expect(current).toBeChecked();
      await expectRememberedModel(page, "Ten second stream");
      await expectComposerModeAndThinking(page, "Approval test", "Medium");

      // The provider no longer offers this model, so the card offers that provider's default.
      const dropped = projectCard(page, "card-dropped-");
      await expect(dropped).toContainText("Five minute stream · Approval test · Medium");
      await dropped.click();
      await expect(dropped).toBeChecked();
      await expectRememberedModel(page, "Five minute stream");
      await expectComposerModeAndThinking(page, "Approval test", "Medium");
    } finally {
      await projects.restore();
    }
  });

  test("a card follows the agent profile its last agent ran with, until the profile is deleted", async ({
    page,
  }) => {
    const profile = {
      id: "card-profile",
      name: "Card profile",
      provider: "mock",
      model: "ten-second-stream",
      modeId: "approval-test",
      thinkingOptionId: "medium",
    };
    const seeded = await seedAgentProfiles([profile]);
    let projects: Awaited<ReturnType<typeof seedProjects>> | null = null;
    try {
      projects = await seedProjects();
      await storeComposerChoice(page);
      await openCards(page, projects.workspaceId);

      const card = projectCard(page, "card-current-");
      await expect(card).toContainText("Card profile");
      await expect(card).not.toContainText("Ten second stream");

      // Editing the profile is enough: the project's agent never ran on this model.
      const edit = await seedAgentProfiles([{ ...profile, model: "five-minute-stream" }]);
      await card.click();
      await expect(card).toBeChecked();
      await expectRememberedModel(page, "Five minute stream");
      await expectComposerModeAndThinking(page, "Approval test", "Medium");
      await edit.restore();

      const removal = await seedAgentProfiles([]);
      await expect(card).toContainText("Ten second stream · Approval test · Medium");
      await card.click();
      await expectRememberedModel(page, "Ten second stream");
      await removal.restore();
    } finally {
      await projects?.restore();
      await seeded.restore();
    }
  });
});
