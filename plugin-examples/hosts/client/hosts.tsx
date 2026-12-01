import {
  getPaseoClient,
  getPluginRpc,
  useHosts,
  usePaseo,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { hostInfo } from "../shared/host-info";

/** Asks this plugin's copy on one host for its machine name. Apps without `getPluginRpc` say so. */
async function readHostname(serverId: string): Promise<string> {
  if (getPluginRpc === undefined) return "Update Paseo to call plugins on another host";
  try {
    const { hostname } = await getPluginRpc(serverId).rpc(hostInfo, {});
    return `${serverId} runs on ${hostname}`;
  } catch (error) {
    // `code` tells an offline host from one without this plugin; the host's answer is data from that host.
    const code = (error as { code?: unknown }).code;
    if (code === "plugin_unavailable") return `${serverId} does not run this plugin`;
    return error instanceof Error ? error.message : String(error);
  }
}

export function Hosts({ theme }: PluginSurfaceProps) {
  const hosts = useHosts();
  const selected = usePaseo();
  const [result, setResult] = useState("");
  const list = useCallback(
    async (serverId?: string) => {
      try {
        const client = serverId ? getPaseoClient(serverId) : selected;
        const { entries } = await client.agents.list();
        setResult(`${serverId ?? "Selected host"}: ${entries.length} agents`);
      } catch (error) {
        setResult(error instanceof Error ? error.message : String(error));
      }
    },
    [selected],
  );
  const styles = useMemo(
    () => ({
      root: { padding: 16, gap: 12, backgroundColor: theme.colors.surface0 },
      text: { color: theme.colors.foreground },
    }),
    [theme],
  );
  const listSelected = useCallback(() => {
    void list();
  }, [list]);
  const rows = hosts.map((host) => ({
    serverId: host.serverId,
    label: host.label,
    status: host.status,
    onPress() {
      void list(host.serverId);
    },
    onAskPlugin() {
      void readHostname(host.serverId).then(setResult);
    },
  }));
  return (
    <View style={styles.root}>
      <Pressable accessibilityRole="button" onPress={listSelected}>
        <Text style={styles.text}>List selected host agents</Text>
      </Pressable>
      {rows.map((host) => (
        <View key={host.serverId}>
          <Pressable accessibilityRole="button" onPress={host.onPress}>
            <Text style={styles.text}>
              {host.label}: {host.status}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={host.onAskPlugin}>
            <Text style={styles.text}>Ask its plugin for the machine name</Text>
          </Pressable>
        </View>
      ))}
      <Text style={styles.text}>{result}</Text>
    </View>
  );
}
