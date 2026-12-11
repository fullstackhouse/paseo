import { describe, expect, it } from "vitest";
import type { FileReadResult } from "@getpaseo/client/internal/daemon-client";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import type { WorkspaceDraftTabSetup } from "@/workspace-tabs/model";
import {
  pickAgent,
  readForkHistoryImages,
  resolveForkSetupForHost,
  type ForkSource,
} from "./fork-host";

const SOURCE: ForkSource = {
  serverId: "work-box",
  agentId: "agent-1",
  workspaceId: "ws-1",
  cwd: "/home/me/shop-api",
  provider: "claude",
  model: "claude-opus-5-5",
};

const SETUP: WorkspaceDraftTabSetup = {
  provider: "claude",
  cwd: "/home/me/shop-api",
  modeId: "bypassPermissions",
  model: "opus",
  thinkingOptionId: "high",
  providerOptions: { fast: true },
};

function entry(
  provider: string,
  models: string[],
  overrides: Partial<ProviderSnapshotEntry> = {},
): ProviderSnapshotEntry {
  return {
    provider,
    status: "ready",
    enabled: true,
    ...overrides,
    models: models.map((id, index) => ({
      provider,
      id,
      label: id,
      ...(index === 0 ? { isDefault: true } : {}),
    })),
  };
}

describe("pickAgent", () => {
  const source = { provider: "claude", model: "opus" };

  it("keeps the source provider and model when the host has them", () => {
    expect(
      pickAgent(source, [entry("codex", ["gpt"]), entry("claude", ["sonnet", "opus"])]),
    ).toEqual({ provider: "claude", model: "opus" });
  });

  it("uses the source provider's default model when the model is missing", () => {
    expect(pickAgent(source, [entry("claude", ["sonnet"])])).toEqual({
      provider: "claude",
      model: "sonnet",
    });
  });

  it("falls back to the host's first ready provider", () => {
    expect(
      pickAgent(source, [
        entry("claude", ["opus"], { status: "unavailable" }),
        entry("codex", ["gpt"]),
      ]),
    ).toEqual({ provider: "codex", model: "gpt" });
  });

  it("picks nothing when the host has no ready provider", () => {
    expect(pickAgent(source, [entry("claude", ["opus"], { enabled: false })])).toBeNull();
  });
});

describe("resolveForkSetupForHost", () => {
  it("keeps the source agent's whole setup on the source host", () => {
    expect(
      resolveForkSetupForHost({ setup: SETUP, source: SOURCE, serverId: "work-box", entries: [] }),
    ).toBe(SETUP);
  });

  it("keeps the source model on another host that has it, leaving mode and thinking to it", () => {
    expect(
      resolveForkSetupForHost({
        setup: SETUP,
        source: SOURCE,
        serverId: "laptop",
        entries: [entry("claude", ["claude-sonnet-5-5", "claude-opus-5-5"])],
      }),
    ).toEqual({
      ...SETUP,
      model: "claude-opus-5-5",
      modeId: null,
      thinkingOptionId: null,
    });
  });

  it("picks a model the other host has", () => {
    expect(
      resolveForkSetupForHost({
        setup: SETUP,
        source: SOURCE,
        serverId: "laptop",
        entries: [entry("claude", ["claude-sonnet-5-5"])],
      }).model,
    ).toBe("claude-sonnet-5-5");
  });

  it("switches provider when the other host lacks the source's, dropping its options", () => {
    expect(
      resolveForkSetupForHost({
        setup: SETUP,
        source: SOURCE,
        serverId: "laptop",
        entries: [entry("codex", ["gpt-6"])],
      }),
    ).toMatchObject({ provider: "codex", model: "gpt-6", providerOptions: {} });
  });

  it("keeps the source provider while the other host is still loading it", () => {
    expect(
      resolveForkSetupForHost({
        setup: SETUP,
        source: SOURCE,
        serverId: "laptop",
        entries: [{ ...entry("claude", []), status: "loading" }, entry("codex", ["gpt-6"])],
      }),
    ).toMatchObject({ provider: "claude", model: null });
  });

  it("leaves the model open until the other host's providers load", () => {
    expect(
      resolveForkSetupForHost({ setup: SETUP, source: SOURCE, serverId: "laptop", entries: null }),
    ).toMatchObject({ provider: "claude", model: null, modeId: null });
  });
});

describe("readForkHistoryImages", () => {
  const IMAGE = `/tmp/paseo-attachments-x1/${"a".repeat(64)}.png`;
  const history: AgentAttachment = {
    type: "text",
    mimeType: "text/plain",
    contextKind: "chat_history",
    title: "Chat history",
    text: `[User] look ![image](${IMAGE})`,
  };
  const reads: string[] = [];
  const readFile = async (_cwd: string, path: string): Promise<FileReadResult> => {
    reads.push(path);
    return {
      bytes: new Uint8Array([104, 105]),
      mime: "image/png",
      size: 2,
      path,
      kind: "image",
      modifiedAt: "2026-12-09T00:00:00.000Z",
    };
  };

  it("reads the history's images from the source host for another host", async () => {
    await expect(
      readForkHistoryImages({
        source: SOURCE,
        serverId: "laptop",
        attachments: [history],
        readFile,
      }),
    ).resolves.toEqual([{ data: "aGk=", mimeType: "image/png" }]);
    expect(reads).toEqual([IMAGE]);
  });

  it("reads nothing on the source host, without the history, or with the source offline", async () => {
    const cases = [
      { source: SOURCE, serverId: "work-box", attachments: [history], readFile },
      { source: SOURCE, serverId: "laptop", attachments: [], readFile },
      { source: null, serverId: "laptop", attachments: [history], readFile },
      { source: SOURCE, serverId: "laptop", attachments: [history], readFile: null },
    ];
    for (const input of cases) {
      await expect(readForkHistoryImages(input)).resolves.toEqual([]);
    }
  });
});
