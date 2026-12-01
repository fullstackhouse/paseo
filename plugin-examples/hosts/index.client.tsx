import { useCallback } from "react";
import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Hosts } from "./client/hosts";

function HostsItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const open = useCallback(() => openScreen({ screenId: "main" }), [openScreen]);
  return <SidebarRow icon="Server" active={currentScreen?.screenId === "main"} onPress={open} />;
}

export default function contribute(client: PluginClientContext) {
  // The screen lists every host itself, so it opts out of the header's host picker.
  client.addScreen({ id: "main", title: "Host agents", Component: Hosts, hostPicker: false });
  client.addSidebarHeaderItem({ id: "hosts", title: "Host agents", Component: HostsItem });
  return () => {};
}
