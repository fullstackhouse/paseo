// Temporary evidence capture for PR #347; not committed.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "../support/fixtures";
import { gotoAppShell, openSettings } from "../support/helpers/app";
import { addConnectedHostAndReload } from "../support/helpers/hosts";
import { startIsolatedHostDaemon } from "../support/helpers/isolated-host-daemon";
import { connectNewWorkspaceDaemonClient } from "../support/helpers/new-workspace";
import { pluginRequirements } from "../support/helpers/plugin-fixture";
import {
  openHostSection,
  removeHostFromHostPage,
  selectSettingsHost,
} from "../support/helpers/settings";

const OUT = "/tmp/pr347-evidence";
const id = "every-host";

const client = `import { useHosts, getPluginRpc } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { useEffect, useState } from "react";
import { View, Text } from "react-native";
const whoami = defineRpc({ name: "whoami", input: z.object({}), output: z.object({ label: z.string() }) });
function OneHost({ theme, host }) {
  return <View style={{ padding: 24 }}><Text style={{ color: theme.colors.foreground }}>{"Default screen on " + host.label}</Text></View>;
}
function EveryHost({ theme, host }) {
  const hosts = useHosts();
  const [answers, setAnswers] = useState({});
  const [opened] = useState(() => new Date().toISOString().slice(11, 19));
  const key = hosts.map((h) => h.serverId + ":" + h.status).join(",");
  useEffect(() => {
    for (const h of hosts) {
      const set = (text) => setAnswers((current) => ({ ...current, [h.serverId]: text }));
      try {
        getPluginRpc(h.serverId).rpc(whoami, {}).then((r) => set("answered by the plugin on " + r.label), (e) => set(e.code + ": " + e.message));
      } catch (e) { set(e.code + ": " + e.message); }
    }
  }, [key]);
  const color = { color: theme.colors.foreground };
  return <View style={{ padding: 24, gap: 10 }}>
    <Text style={color}>{"Bundle supplied by: " + host.label}</Text>
    <Text style={color}>{"Screen mounted at " + opened}</Text>
    {hosts.map((h) => <Text key={h.serverId} style={color}>{h.label + " (" + h.status + "): " + (answers[h.serverId] ?? "...")}</Text>)}
  </View>;
}
function Item({ currentScreen, openScreen }) {
  return <SidebarRow icon="Server" active={currentScreen?.screenId === "one"} onPress={() => openScreen({ screenId: "one" })} />;
}
function AllItem({ currentScreen, openScreen }) {
  return <SidebarRow icon="Globe" active={currentScreen?.screenId === "all"} onPress={() => openScreen({ screenId: "all" })} />;
}
export default function contribute(plugin) {
  plugin.addScreen({ id: "one", title: "Default screen", Component: OneHost });
  plugin.addScreen({ id: "all", title: "Every host", Component: EveryHost, hostPicker: false });
  plugin.addSidebarHeaderItem({ id: "one", title: "Default screen", Component: Item });
  plugin.addSidebarHeaderItem({ id: "all", title: "Every host", Component: AllItem });
  return () => {};
}`;

const server = (label: string) => `import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
const whoami = defineRpc({ name: "whoami", input: z.object({}), output: z.object({ label: z.string() }) });
export default function contribute(server) {
  server.handle(whoami, () => ({ label: ${JSON.stringify(label)} }));
  return () => {};
}`;

async function writePlugin(label: string) {
  const directory = await mkdtemp(path.join(tmpdir(), `paseo-pr347-${label}-`));
  await writeFile(path.join(directory, "paseo-plugin.json"), JSON.stringify({ id, requirements: pluginRequirements }));
  await writeFile(path.join(directory, "index.client.tsx"), client);
  await writeFile(path.join(directory, "index.server.ts"), server(label));
  return directory;
}

test("PR #347 evidence: host picker default, opt-out and fallback", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 760 });
  const primary = await connectNewWorkspaceDaemonClient({ ownProjects: false });
  const secondary = await startIsolatedHostDaemon("pr347-secondary");
  const remote = await connectNewWorkspaceDaemonClient({ port: secondary.port, ownProjects: false });
  const dirs = [await writePlugin("Primary"), await writePlugin("Secondary")];
  const previous = await primary.getDaemonConfig();
  try {
    await primary.patchDaemonConfig({ pluginsEnabled: true });
    await primary.installDirectoryPlugin(dirs[0]!);
    await remote.patchDaemonConfig({ pluginsEnabled: true });
    await remote.installDirectoryPlugin(dirs[1]!);
    await gotoAppShell(page);
    await addConnectedHostAndReload(page, {
      serverId: secondary.serverId,
      label: "Secondary",
      port: secondary.port,
      primaryLabel: "Primary",
    });
    const picker = page.getByTestId("plugin-host-filter-trigger").filter({ visible: true });

    // 1. Default screen: two hosts have it, so the header has the host picker.
    await page.getByRole("button", { name: "Default screen", exact: true }).click();
    await expect(page.getByText(/^Default screen on /).filter({ visible: true })).toBeVisible();
    await expect(picker).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: `${OUT}/1-default-screen-has-host-picker.png` });

    // 2. hostPicker: false: no picker; the screen reaches both hosts with getPluginRpc.
    await page.getByRole("button", { name: "Every host", exact: true }).click();
    const fromPrimary = page.getByText("Primary (online): answered by the plugin on Primary").filter({ visible: true });
    const fromSecondary = page.getByText("Secondary (online): answered by the plugin on Secondary").filter({ visible: true });
    await expect(fromPrimary).toBeVisible({ timeout: 30_000 });
    await expect(fromSecondary).toBeVisible({ timeout: 30_000 });
    await expect(picker).toHaveCount(0);
    await page.screenshot({ path: `${OUT}/2-every-host-screen-no-picker.png` });

    async function serveFromSecondary() {
      await page.getByRole("button", { name: "Default screen", exact: true }).click();
      await expect(picker).toBeVisible({ timeout: 30_000 });
      await picker.click();
      await page.getByText("Secondary", { exact: true }).filter({ visible: true }).last().click();
      await expect(page.getByText("Default screen on Secondary").filter({ visible: true })).toBeVisible();
      await page.getByRole("button", { name: "Every host", exact: true }).click();
      await expect(page.getByText("Bundle supplied by: Secondary").filter({ visible: true })).toBeVisible();
      await expect(fromPrimary).toBeVisible({ timeout: 30_000 });
    }

    // 3. Serve the opted-out screen from Secondary: pick Secondary on the default screen, then open it.
    await serveFromSecondary();
    await page.screenshot({ path: `${OUT}/3-every-host-screen-from-secondary.png` });

    // 5. The plugin is removed from the bundle host: the screen opens through Primary.
    await remote.removePlugin(id);
    await expect(page.getByText("Bundle supplied by: Primary").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/^Secondary \(online\): plugin_unavailable: /).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
    await expect(picker).toHaveCount(0);
    await page.screenshot({ path: `${OUT}/5-plugin-removed-on-bundle-host-fallback-to-primary.png` });

    // Put it back on Secondary for the next steps.
    await remote.installDirectoryPlugin(dirs[1]!);
    await serveFromSecondary();
    const mounted = await page.getByText(/^Screen mounted at /).filter({ visible: true }).innerText();
    const pluginUrl = page.url();

    // 4. The bundle host drops offline: the screen stays mounted on it with its state.
    await remote.close().catch(() => undefined);
    await secondary.close();
    await expect(page.getByText(/^Secondary \((offline|error|connecting)\): /).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Bundle supplied by: Secondary").filter({ visible: true })).toBeVisible();
    await expect(page.getByText(mounted, { exact: true }).filter({ visible: true })).toBeVisible();
    await page.screenshot({ path: `${OUT}/4-bundle-host-offline-screen-kept.png` });

  } finally {
    await remote.close().catch(() => undefined);
    await secondary.close().catch(() => undefined);
    await primary.removePlugin(id).catch(() => undefined);
    await primary.patchDaemonConfig({ pluginsEnabled: previous.config.pluginsEnabled ?? false });
    await primary.close();
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  }
});
