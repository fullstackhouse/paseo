import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { installDaemonWebSocketGate } from "../support/helpers/daemon-websocket-gate";
import { addConnectedHostAndReload } from "../support/helpers/hosts";
import { startIsolatedHostDaemon } from "../support/helpers/isolated-host-daemon";
import { buildAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { connectNewWorkspaceDaemonClient } from "../support/helpers/new-workspace";
import { approveClientPluginsInUi } from "../support/helpers/plugin-execution-approval";
import { pluginRequirements } from "../support/helpers/plugin-fixture";
import { installHostClientsScenario, readHost } from "../support/helpers/plugin-hosts";
import { getServerId } from "../support/helpers/server-id";
import { expectSheetAtSnap, sheet, sheetHeader } from "../support/helpers/sheet";
import { closeMobileAgentSidebar, openMobileAgentSidebar } from "../support/helpers/sidebar";

const LINK_PLUGIN_ID = "review-links-e2e";
const PR_URL = "https://git.example/acme/shop/pull/7";
const linkPluginSource = `import { Text, View } from "react-native";
export default function contribute(client) {
  client.addScreen({
    id: "review",
    title: "Review",
    Component: ({ params, host }) => (
      <View><Text>{"Review of " + params.pr + " on " + host.id}</Text></View>
    ),
  });
  client.addSidebarItem({ id: "review", title: "Reviews", icon: "Eye", surface: "review" });
  client.addLinkHandler({
    id: "pull-request",
    title: "Open in Review",
    match: (url) => url.includes("/pull/"),
    open({ url, sourceWorkspace, openScreen }) {
      openScreen({
        screenId: "review",
        params: { pr: url },
        workspaceId: sourceWorkspace?.workspaceId,
        workspaceServerId: sourceWorkspace?.serverId,
      });
    },
  });
  return () => {};
}`;

test("plugin discovers offline hosts and borrows another host without installing there", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const hosts = await installHostClientsScenario(page);
  try {
    await hosts.expectOnline();
    await readHost(page, "selected", "selected:plugins=true");
    await readHost(page, "Secondary", `${hosts.serverId}:plugins=false`);
    await hosts.disposeSecondaryAndExpectObservationReleased();
    await readHost(page, "Secondary", `${hosts.serverId}:plugins=false`);
    await readHost(page, "missing", "Unknown Paseo host: missing");
    await hosts.reloadAndExpectObservationReleased();
    await readHost(page, "Secondary", `${hosts.serverId}:plugins=false`);
    await page.screenshot({ path: test.info().outputPath("two-hosts.png") });
    await hosts.restartSecondary();
    await hosts.expectOnline();
    await readHost(page, "Secondary", `${hosts.serverId}:plugins=false`);
    await hosts.useCompactLayout();
    await readHost(page, "Secondary", `${hosts.serverId}:plugins=false`);
    await page.screenshot({ path: test.info().outputPath("two-hosts-compact.png") });
    await hosts.disconnectSecondary();
    await readHost(page, "Secondary", `Paseo host is disconnected: ${hosts.serverId}`);
    await readHost(page, "selected", "selected:plugins=true");
  } finally {
    await hosts.close();
  }
});

test("a link in another host's chat opens the plugin's screen as a tab beside that chat", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const directory = await mkdtemp(path.join(tmpdir(), "paseo-review-links-"));
  const primary = await connectNewWorkspaceDaemonClient({ ownProjects: false });
  const secondary = await startIsolatedHostDaemon("review-links-secondary");
  const previous = await primary.getDaemonConfig();
  try {
    await writeFile(
      path.join(directory, "paseo-plugin.json"),
      JSON.stringify({ id: LINK_PLUGIN_ID, requirements: pluginRequirements }),
    );
    await writeFile(path.join(directory, "index.client.tsx"), linkPluginSource);
    await primary.patchDaemonConfig({ pluginsEnabled: true });
    await primary.installDirectoryPlugin(directory);
    const chat = await seedMockAgentWorkspace({
      repoPrefix: "review-links-",
      title: "Chat on the other host",
      port: secondary.port,
      featureValues: {
        mockStreamingAssistantResponse: `Opened [the PR](${PR_URL}).`,
        mockStreamingAssistantIntervalMs: 5,
      },
    });
    await chat.client.sendAgentMessage(chat.agentId, "Open a PR.");
    await chat.client.waitForFinish(chat.agentId, 30_000);

    const primaryGate = await installDaemonWebSocketGate(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoAppShell(page);
    await approveClientPluginsInUi(page, [LINK_PLUGIN_ID]);
    const secondaryHost = {
      serverId: secondary.serverId,
      label: "Secondary",
      port: secondary.port,
      primaryLabel: "Primary",
    };
    await addConnectedHostAndReload(page, {
      ...secondaryHost,
      destination: buildAgentRoute(chat.workspaceId, chat.agentId, secondary.serverId),
    });

    const link = page.getByRole("link", { name: "the PR", exact: true });
    const reviewTab = page
      .getByTestId(/^workspace-tab-plugin_screen_/)
      .filter({ visible: true })
      .first();
    const review = page
      .getByText(`Review of ${PR_URL} on ${getServerId()}`, { exact: true })
      .filter({ visible: true });
    const chatWorkspace = new RegExp(`/${secondary.serverId}/workspace/`);

    // Until the primary host's plugin has loaded, the link goes to the browser.
    await expect(page.getByRole("button", { name: "Reviews", exact: true })).toBeVisible();
    await link.click();
    await expect(review).toBeVisible();
    await expect(reviewTab).toBeVisible();
    await expect(page).toHaveURL(chatWorkspace);
    await page.screenshot({ path: test.info().outputPath("review-tab-on-other-host.png") });

    // A plain reload would drop the second host from the seeded registry.
    await addConnectedHostAndReload(page, secondaryHost);
    await expect(review).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(chatWorkspace);

    await test.step("The tab names the plugin's host while that host is unreachable", async () => {
      await primaryGate.drop();
      await addConnectedHostAndReload(page, secondaryHost);
      await expect(
        page.getByText("Waiting for Primary…", { exact: true }).filter({ visible: true }),
      ).toBeVisible({ timeout: 30_000 });
      await page.screenshot({ path: test.info().outputPath("review-tab-host-unreachable.png") });
      primaryGate.restore();
      await expect(review).toBeVisible({ timeout: 30_000 });
    });

    await test.step("A compact window opens the screen in a sheet over the chat", async () => {
      // With the tab still open, the click would switch to it instead.
      await reviewTab.hover();
      await page
        .getByTestId(/^workspace-plugin-close-/)
        .filter({ visible: true })
        .click({ timeout: 10_000 });
      await expect(reviewTab).toHaveCount(0);
      await page.setViewportSize({ width: 390, height: 844 });
      await addConnectedHostAndReload(page, {
        ...secondaryHost,
        destination: buildAgentRoute(chat.workspaceId, chat.agentId, secondary.serverId),
      });
      await expect(link).toBeVisible({ timeout: 30_000 });
      // Until the primary host's plugin has loaded, the link goes to the browser.
      await openMobileAgentSidebar(page);
      await expect(page.getByRole("button", { name: "Reviews", exact: true })).toBeInViewport();
      await closeMobileAgentSidebar(page);
      await link.click();
      await expect(sheet(page, "Review")).toContainText(`Review of ${PR_URL} on ${getServerId()}`);
      await expect(page).toHaveURL(chatWorkspace);
      await expectSheetAtSnap(page, "Review");
      await page.screenshot({ path: test.info().outputPath("review-sheet-compact.png") });
      await sheetHeader(page, "Review").getByRole("button", { name: "Open as tab" }).click();
      await expect(sheet(page, "Review")).toHaveCount(0);
      await expect(review).toBeVisible();
    });
  } finally {
    await secondary.close();
    await primary.removePlugin(LINK_PLUGIN_ID).catch(() => undefined);
    await primary.patchDaemonConfig({ pluginsEnabled: previous.config.pluginsEnabled ?? false });
    await primary.close();
    await rm(directory, { recursive: true, force: true });
  }
});
