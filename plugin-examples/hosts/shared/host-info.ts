import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Answered by this plugin's copy on each host. */
export const hostInfo = defineRpc({
  name: "host.info",
  input: z.object({}),
  output: z.object({ hostname: z.string() }),
});
