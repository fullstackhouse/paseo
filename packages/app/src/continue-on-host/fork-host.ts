import type { FileReadResult } from "@getpaseo/client/internal/daemon-client";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import type { WorkspaceDraftTabSetup } from "@/workspace-tabs/model";
import { pickAgent, type ContinueSource } from "./form-model";
import { readHistoryImages, type HistoryImage } from "./history-images";

/** The forked agent, as Fork in a new workspace needs it when the workspace goes to another host. */
export type ForkSource = Pick<ContinueSource, "serverId" | "cwd" | "provider" | "model">;

/** The fork's new workspace goes to a host other than the forked agent's. */
export function isForkSourceOnOtherHost(
  source: ForkSource | null | undefined,
  serverId: string,
): source is ForkSource {
  return source != null && source.serverId !== serverId;
}

/**
 * The fork's agent setup on the host its new workspace goes to. Another host gets the source's
 * provider and model when it has them, else its own default (as in Continue on another host);
 * mode and thinking are left to that host.
 */
export function resolveForkSetupForHost(input: {
  setup: WorkspaceDraftTabSetup;
  source: ForkSource | null | undefined;
  serverId: string;
  entries: readonly ProviderSnapshotEntry[] | null | undefined;
}): WorkspaceDraftTabSetup {
  const { setup, source } = input;
  if (!isForkSourceOnOtherHost(source, input.serverId)) return setup;
  // Until that host has settled the source's provider, keep it rather than fall back to another.
  const sourceEntry = input.entries?.find((entry) => entry.provider === source.provider);
  const settled = input.entries && sourceEntry?.status !== "loading";
  const choice = settled ? pickAgent(source, input.entries!) : null;
  const provider = choice?.provider ?? setup.provider;
  return {
    ...setup,
    provider,
    model: choice?.model ?? null,
    modeId: null,
    thinkingOptionId: null,
    providerOptions: provider === setup.provider ? setup.providerOptions : {},
  };
}

/**
 * A forked chat links images that only the source host can open. When the fork goes to another
 * host, read them from the source so the new agent gets image data.
 */
export async function readForkHistoryImages(input: {
  source: ForkSource | null | undefined;
  serverId: string;
  attachments: readonly AgentAttachment[] | undefined;
  readFile: ((cwd: string, path: string, maxBytes: number) => Promise<FileReadResult>) | null;
}): Promise<HistoryImage[]> {
  const { source, readFile } = input;
  if (!isForkSourceOnOtherHost(source, input.serverId) || !readFile) return [];
  const history = input.attachments?.find(
    (attachment) => attachment.type === "text" && attachment.contextKind === "chat_history",
  );
  if (!history || history.type !== "text") return [];
  return readHistoryImages({ text: history.text, sourceCwd: source.cwd, readFile });
}
