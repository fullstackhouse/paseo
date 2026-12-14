import type { Page } from "@playwright/test";
import { chooseModel, startWithoutRememberedModel } from "../support/helpers/model-memory";
import {
  attachComposerTestImage,
  composerLocator,
  enterComposerFullscreen,
  exitComposerFullscreen,
  resizeComposerViewport,
} from "../support/helpers/composer";
import { test } from "../support/creation-fixtures";
import { expect } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { getE2EDaemonPort } from "../support/helpers/daemon-port";
import {
  delayBrowserWorkspaceCreatedResponse,
  expectNewWorkspaceDraft,
  expectNewWorkspaceProjectSelected,
  fillNewWorkspaceDraft,
  openGlobalNewWorkspaceComposer,
  openNewWorkspaceComposer,
  selectNewWorkspaceHost,
  selectNewWorkspaceProject,
} from "../support/helpers/new-workspace";
import { seedWorkspace, type SeededWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { seedSavedSettingsHosts } from "../support/helpers/settings";
import { waitForSidebarHydration } from "../support/helpers/workspace-ui";

const DRAFT = `Please investigate the workspace startup failure.

Trace the request from the app through the daemon, preserve the existing behavior, and explain the root cause before making changes.`;

test.describe("New workspace composer draft", () => {
  test.describe.configure({ timeout: 240_000 });

  test("keeps the draft when the project changes", async ({ page }) => {
    const firstProject: SeededWorkspace = await seedWorkspace({
      repoPrefix: "new-workspace-draft-project-a-",
    });
    const secondProject: SeededWorkspace = await seedWorkspace({
      repoPrefix: "new-workspace-draft-project-b-",
    });

    try {
      await gotoAppShell(page);
      await waitForSidebarHydration(page);
      await openNewWorkspaceComposer(page, {
        projectKey: firstProject.projectKey,
        projectDisplayName: firstProject.projectDisplayName,
      });
      await expectNewWorkspaceProjectSelected(page, firstProject.projectDisplayName);

      await fillNewWorkspaceDraft(page, DRAFT);

      await selectNewWorkspaceProject(page, {
        projectKey: secondProject.projectKey,
        projectDisplayName: secondProject.projectDisplayName,
      });

      await expectNewWorkspaceDraft(page, DRAFT);
    } finally {
      await secondProject.cleanup();
      await firstProject.cleanup();
    }
  });

  test("keeps the draft when the host changes", async ({ page }) => {
    const project: SeededWorkspace = await seedWorkspace({
      repoPrefix: "new-workspace-draft-host-",
    });
    const secondaryServerId = "new-workspace-draft-secondary-host";

    try {
      await seedSavedSettingsHosts(page, [
        {
          serverId: getServerId(),
          label: "Primary host",
          endpoint: `127.0.0.1:${getE2EDaemonPort()}`,
        },
        {
          serverId: secondaryServerId,
          label: "Secondary host",
          endpoint: "127.0.0.1:9",
        },
      ]);

      await gotoAppShell(page);
      await waitForSidebarHydration(page);
      await openGlobalNewWorkspaceComposer(page);

      await fillNewWorkspaceDraft(page, DRAFT);
      await selectNewWorkspaceHost(page, "Secondary host");

      await expectNewWorkspaceDraft(page, DRAFT);
    } finally {
      await project.cleanup();
    }
  });

  test("does not restore a submitted draft after deferred publication", async ({ page }) => {
    const project = await seedWorkspace({ repoPrefix: "new-workspace-submitted-draft-" });

    try {
      await startWithoutRememberedModel(page);
      await gotoAppShell(page);
      await waitForSidebarHydration(page);
      await openNewWorkspaceComposer(page, {
        projectKey: project.projectKey,
        projectDisplayName: project.projectDisplayName,
      });

      await chooseModel(page, "mock", "Ten second stream");
      const composer = page.getByRole("textbox", { name: "Message agent..." });
      const createButton = page.getByTestId("workspace-create-submit");
      await expect(composer).toBeEditable({ timeout: 30_000 });
      await expect(createButton).toBeEnabled({ timeout: 30_000 });

      await composer.evaluate((element, draft) => {
        if (!(element instanceof HTMLTextAreaElement)) {
          throw new Error("Composer input is not a textarea");
        }
        const valueSetter = Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        )?.set;
        if (!valueSetter) throw new Error("Textarea value setter is unavailable");
        valueSetter.call(element, draft);
        element.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            data: draft,
            inputType: "insertText",
          }),
        );
        const button = document.querySelector('[data-testid="workspace-create-submit"]');
        if (!(button instanceof HTMLElement)) {
          throw new Error("Create button is unavailable");
        }
        button.click();
      }, DRAFT);

      await page.waitForURL((url) => url.pathname.includes("/workspace/"), { timeout: 30_000 });
      await openGlobalNewWorkspaceComposer(page);
      await expectNewWorkspaceDraft(page, "");
    } finally {
      await project.cleanup();
    }
  });
});

test("fullscreen creation returns inline and keeps submission locked when reopened", async ({
  page,
}) => {
  const project = await seedWorkspace({ repoPrefix: "fullscreen-submit-pending-" });
  const delay = await delayBrowserWorkspaceCreatedResponse(page);
  try {
    await gotoAppShell(page);
    await waitForSidebarHydration(page);
    await openNewWorkspaceComposer(page, project);
    await resizeComposerViewport(page, "portrait");
    await fillNewWorkspaceDraft(page, DRAFT);
    await enterComposerFullscreen(page);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await delay.waitForCreateRequest();

    await test.step("submission returns inline with the original draft and spinner", async () => {
      await expect(page.getByTestId("composer-fullscreen")).toHaveCount(0);
      await expect(composerLocator(page)).toHaveValue(DRAFT);
      await expect(composerLocator(page)).not.toBeEditable();
      await expect(page.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
      await expect(page.getByRole("progressbar")).toBeVisible();
    });
    await test.step("fullscreen can reopen while pending without unlocking or duplicating submission", async () => {
      await enterComposerFullscreen(page);
      await expect(page.getByTestId("composer-fullscreen")).toBeVisible();
      await expect(composerLocator(page)).toHaveValue(DRAFT);
      await expect(composerLocator(page)).not.toBeEditable();
      await expect(page.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
      await expect(page.getByRole("progressbar")).toBeVisible();
      await exitComposerFullscreen(page);
    });
    delay.release();
    await page.waitForURL((url) => url.pathname.includes("/workspace/"));
    await expect(composerLocator(page)).toHaveValue("");
    await expect(composerLocator(page)).toBeEditable();
    expect(delay.agentRequests).toHaveLength(1);
  } finally {
    delay.release();
    await project.cleanup();
  }
});

test("a second New workspace screen opens empty while a creation is pending", async ({ page }) => {
  const project = await seedWorkspace({ repoPrefix: "new-workspace-second-screen-" });
  const delay = await delayBrowserWorkspaceCreatedResponse(page);
  try {
    await gotoAppShell(page);
    await waitForSidebarHydration(page);
    await openNewWorkspaceComposer(page, project);
    await fillNewWorkspaceDraft(page, DRAFT);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await delay.waitForCreateRequest();

    await test.step("the pending prompt is not offered again", async () => {
      await openGlobalNewWorkspaceComposer(page);
      await expectNewWorkspaceDraft(page, "");
      await expect(composerLocator(page)).toBeEditable();
    });
    await test.step("the first creation finishing keeps the prompt typed on the second screen", async () => {
      await fillNewWorkspaceDraft(page, "Write the release notes.");
      delay.release();
      // The first screen was replaced, so its creation finishes in the background, without
      // taking the user off the screen they are typing on.
      await waitForTypedTextToReachDraft(page);
      await expect(page).toHaveURL(/\/new(?:\?.*)?$/);
      await expectNewWorkspaceDraft(page, "Write the release notes.");
      await expect(composerLocator(page)).toBeEditable();
    });
    expect(delay.agentRequests).toHaveLength(1);
  } finally {
    delay.release();
    await project.cleanup();
  }
});

test.describe("New workspace creation failure", () => {
  test("gives the prompt and its image back, editable", async ({
    creation,
    workspaceProvision,
    page,
  }) => {
    await creation.openWorkspaceForm("local");
    await fillNewWorkspaceDraft(page, DRAFT);
    await attachComposerTestImage(page);
    await workspaceProvision.hold();
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(composerLocator(page)).not.toBeEditable();

    await workspaceProvision.fail();

    await expect(
      page.getByTestId("composer-error").filter({ visible: true }).first(),
    ).toContainText("Workspace provisioning failed for test");
    await expect(composerLocator(page)).toHaveValue(DRAFT);
    await expect(composerLocator(page)).toBeEditable();
    await expect(
      page.getByTestId("composer-image-attachment-pill").filter({ visible: true }),
    ).toHaveCount(1);
  });

  test("keeps the failed prompt on its screen and under Drafts when another screen typed a newer one", async ({
    creation,
    workspaceProvision,
    page,
  }) => {
    await creation.openWorkspaceForm("local");
    await fillNewWorkspaceDraft(page, DRAFT);
    await attachComposerTestImage(page);
    await workspaceProvision.hold();
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await openGlobalNewWorkspaceComposer(page);
    await fillNewWorkspaceDraft(page, "Write the release notes.");
    await waitForTypedTextToReachDraft(page);
    await workspaceProvision.fail();

    await expectNewWorkspaceDraft(page, "Write the release notes.");
    await expect(
      page
        .locator('[data-testid^="sidebar-draft-row-new-workspace:draft:"]:visible')
        .filter({ hasText: "Please investigate the workspace startup failure." }),
    ).toBeVisible();

    // Opening another New workspace replaced the failed screen; its prompt waits under Drafts.
    await page
      .locator('[data-testid^="sidebar-draft-row-new-workspace:draft:"]:visible')
      .filter({ hasText: "Please investigate the workspace startup failure." })
      .click();
    await expectNewWorkspaceDraft(page, DRAFT);
    await expect(composerLocator(page)).toBeEditable();
    await expect(
      page.getByTestId("composer-image-attachment-pill").filter({ visible: true }),
    ).toHaveCount(1);
  });
});

// Typed text reaches the draft after the next paint (AfterPaintPublication): one frame, then a task.
async function waitForTypedTextToReachDraft(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
