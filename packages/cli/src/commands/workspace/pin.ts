import type { Command } from "commander";
import { connectToDaemon, getDaemonHost } from "../../utils/client.js";
import type { DaemonTarget } from "../../utils/daemon-target.js";
import type { CommandError, OutputSchema, SingleResult } from "../../output/index.js";

interface WorkspacePinResult {
  workspaceId: string;
  /** When the workspace was pinned; null once it is unpinned. */
  pinnedAt: string | null;
}

const workspacePinSchema: OutputSchema<WorkspacePinResult> = {
  idField: "workspaceId",
  columns: [
    { header: "WORKSPACE ID", field: "workspaceId", width: 20 },
    { header: "PINNED AT", field: "pinnedAt", width: 26 },
  ],
};

export interface WorkspacePinOptions {
  host?: string;
  daemonTarget: DaemonTarget;
}

export function runPinCommand(
  workspaceId: string,
  options: WorkspacePinOptions,
  _command: Command,
): Promise<SingleResult<WorkspacePinResult>> {
  return setWorkspacePinned({ workspaceId, pinned: true, options });
}

export function runUnpinCommand(
  workspaceId: string,
  options: WorkspacePinOptions,
  _command: Command,
): Promise<SingleResult<WorkspacePinResult>> {
  return setWorkspacePinned({ workspaceId, pinned: false, options });
}

async function setWorkspacePinned(input: {
  workspaceId: string;
  pinned: boolean;
  options: WorkspacePinOptions;
}): Promise<SingleResult<WorkspacePinResult>> {
  const { workspaceId, pinned, options } = input;
  const host = getDaemonHost({ target: options.daemonTarget });
  const client = await connectToDaemon({ target: options.daemonTarget }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw {
      code: "DAEMON_NOT_RUNNING",
      message: `Cannot connect to daemon at ${host}: ${message}`,
      details: "Start the daemon with: paseo daemon start",
    } satisfies CommandError;
  });
  try {
    const { pinnedAt } = await client.setWorkspacePinned(workspaceId, pinned);
    return { type: "single", data: { workspaceId, pinnedAt }, schema: workspacePinSchema };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw {
      code: pinned ? "WORKSPACE_PIN_FAILED" : "WORKSPACE_UNPIN_FAILED",
      message,
    } satisfies CommandError;
  } finally {
    await client.close().catch(() => undefined);
  }
}
