import { beforeEach, describe, expect, it } from "vitest";
import {
  shouldSeedWorkspaceSetupTab,
  shouldShowWorkspaceSetup,
  useWorkspaceSetupStore,
} from "./workspace-setup-store";

describe("workspace-setup-store", () => {
  beforeEach(() => {
    useWorkspaceSetupStore.setState({
      snapshots: {},
      surfacedFailedSetupKeys: new Set(),
    });
  });

  it("uses directory metadata to surface failures without requesting setup details", () => {
    for (const status of [null, "running", "completed", "failed", "blocked"] as const) {
      expect(shouldShowWorkspaceSetup(status)).toBe(status !== null);
      expect(shouldSeedWorkspaceSetupTab(status)).toBe(status === "failed" || status === "blocked");
    }
    expect(shouldShowWorkspaceSetup(null, false)).toBe(true);
    const identity = { serverId: "server-1", workspaceId: "42", status: "failed" as const };
    expect(useWorkspaceSetupStore.getState().snapshots).toEqual({});
    expect(useWorkspaceSetupStore.getState().claimFailedSetupSurface(identity)).toBe(true);
    expect(useWorkspaceSetupStore.getState().claimFailedSetupSurface(identity)).toBe(false);
    useWorkspaceSetupStore.getState().applySetupStatus({ ...identity, status: "running" });
    expect(useWorkspaceSetupStore.getState().claimFailedSetupSurface(identity)).toBe(true);
    expect(useWorkspaceSetupStore.getState().snapshots).toEqual({});
  });
  it("replaces cached setup details with an empty reconnect snapshot", () => {
    const identity = { serverId: "server", workspaceId: "workspace" };
    const store = useWorkspaceSetupStore.getState();
    store.applySnapshot({
      ...identity,
      snapshot: {
        status: "failed",
        error: "previous setup failed",
        detail: {
          type: "worktree_setup",
          worktreePath: "/workspace",
          branchName: "main",
          commands: [],
          log: "previous output",
        },
      },
    });
    expect(Object.values(useWorkspaceSetupStore.getState().snapshots)).toHaveLength(1);
    store.applySnapshot({ ...identity, snapshot: null });
    expect(useWorkspaceSetupStore.getState().snapshots).toEqual({});
  });
});
