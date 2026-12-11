import { describe, expect, it } from "vitest";
import type { NavigateToWorkspaceInput } from "@/stores/navigation-active-workspace-store/navigation";
import { openRemoteWorkspaceFile } from "./remote-file-open";

function open(path: string, workspaceRoot: string | undefined, lineStart?: number) {
  const recovered: unknown[] = [];
  const navigated: NavigateToWorkspaceInput[] = [];
  openRemoteWorkspaceFile(
    {
      serverId: "host-1",
      workspaceId: "ws-1",
      workspaceRoot,
      target: { raw: path, path, lineStart },
    },
    {
      requestWorkspaceRecovery: (input) => recovered.push(input),
      navigateToWorkspace: (input) => navigated.push(input),
    },
  );
  return { recovered, navigated };
}

describe("openRemoteWorkspaceFile", () => {
  it("opens a path outside the workspace by its absolute path", () => {
    const { recovered, navigated } = open("/tmp/mockups/screenshots/crop.jpg", "/repo/app");
    expect(recovered).toEqual([{ serverId: "host-1", workspaceId: "ws-1" }]);
    expect(navigated).toEqual([
      {
        serverId: "host-1",
        workspaceId: "ws-1",
        target: { kind: "file", path: "/tmp/mockups/screenshots/crop.jpg" },
      },
    ]);
  });

  it("opens a workspace path relative to the workspace, keeping its line", () => {
    const { navigated } = open("/repo/app/src/index.ts", "/repo/app", 12);
    expect(navigated[0]?.target).toEqual({ kind: "file", path: "src/index.ts", lineStart: 12 });
  });

  it("opens an absolute path when the workspace directory is unknown", () => {
    const { navigated } = open("/tmp/mockups/index.html", undefined);
    expect(navigated[0]?.target).toEqual({ kind: "file", path: "/tmp/mockups/index.html" });
  });

  it("opens the workspace for a folder", () => {
    const { navigated } = open("/tmp/mockups/", "/repo/app");
    expect(navigated).toEqual([{ serverId: "host-1", workspaceId: "ws-1" }]);
  });
});
