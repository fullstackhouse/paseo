import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readHostInfo } from "./server/host-info";
import { hostInfo } from "./shared/host-info";

export default function contribute(server: PluginServerContext) {
  server.handle(hostInfo, readHostInfo);
  return () => {};
}
