import { describe, expect, it } from "vitest";
import type { ToastApi } from "@/components/toast-host";
import { archiveForkSource, type ForkArchivePorts } from "./archive-fork-source";
import type { ForkSource } from "./fork-host";

const SOURCE: ForkSource = {
  serverId: "work-box",
  agentId: "agent-1",
  workspaceId: "ws-1",
  cwd: "/home/me/shop-api",
  provider: "claude",
  model: "claude-opus-5-5",
};
const ELSEWHERE = { serverId: "laptop", workspaceId: "ws-9" };

function harness(input: {
  kind?: "worktree" | "local_checkout" | null;
  isDirty?: boolean;
  confirmAnswer?: boolean;
  connected?: boolean;
  archiveFails?: boolean;
}) {
  const calls: string[] = [];
  const errors: string[] = [];
  const client = {
    getCheckoutStatus: async () => ({ isDirty: input.isDirty ?? false, aheadOfOrigin: 0 }),
    archiveAgent: async (agentId: string) => {
      calls.push(`agent:${agentId}`);
    },
  };
  const ports: ForkArchivePorts = {
    getClient: () =>
      input.connected === false
        ? null
        : (client as unknown as NonNullable<ReturnType<ForkArchivePorts["getClient"]>>),
    getWorkspace: () =>
      input.kind === null
        ? null
        : {
            workspaceKind: input.kind ?? "local_checkout",
            workspaceDirectory: "/wt",
            name: "shop",
          },
    runAttempt: async ({ confirm, archive }) => {
      if (confirm && !(await confirm({ onAwaitingConfirmation: () => undefined }))) return;
      await archive();
    },
    archiveWorkspace: async ({ workspace }) => {
      if (input.archiveFails) throw new Error("host said no");
      calls.push(`workspace:${workspace.serverId}/${workspace.workspaceId}`);
    },
    confirmRisk: async (risk) => {
      calls.push(`confirm:${risk.isDirty ? "dirty" : "clean"}`);
      return input.confirmAnswer ?? true;
    },
  };
  const toast = { error: (message: string) => errors.push(message) } as unknown as ToastApi;
  const run = (source: ForkSource = SOURCE, created = ELSEWHERE) =>
    archiveForkSource(
      {
        source,
        created,
        toast,
        failureMessage: (reason) => `failed: ${reason}`,
        hostDisconnectedMessage: "disconnected",
      },
      ports,
    );
  return { calls, errors, run };
}

describe("archiveForkSource", () => {
  it("archives a project-directory workspace without asking", async () => {
    const { calls, run } = harness({ kind: "local_checkout" });
    await run();
    expect(calls).toEqual(["workspace:work-box/ws-1"]);
  });

  it("asks before archiving a worktree, as the sidebar does", async () => {
    const { calls, run } = harness({ kind: "worktree", isDirty: true });
    await run();
    expect(calls).toEqual(["confirm:dirty", "workspace:work-box/ws-1"]);
  });

  it("keeps the worktree when the confirm is declined", async () => {
    const { calls, run } = harness({ kind: "worktree", isDirty: true, confirmAnswer: false });
    await run();
    expect(calls).toEqual(["confirm:dirty"]);
  });

  it("archives only the agent when the source has no workspace", async () => {
    const { calls, run } = harness({});
    await run({ ...SOURCE, workspaceId: null });
    expect(calls).toEqual(["agent:agent-1"]);
  });

  it("says so when the source host is disconnected", async () => {
    const { calls, errors, run } = harness({ connected: false });
    await run();
    expect(calls).toEqual([]);
    expect(errors).toEqual(["failed: disconnected"]);
  });

  it("reports a failed archive once", async () => {
    const { errors, run } = harness({ archiveFails: true });
    await run();
    expect(errors).toEqual(["failed: host said no"]);
  });
});
