import { describe, expect, it } from "vitest";
import { filePathFromFileUrl, findWorkspaceForFile } from "./file-url-link";

describe("filePathFromFileUrl", () => {
  it("reads the path of a file URL", () => {
    expect(filePathFromFileUrl("file:///repo/.ai/prototypes/x/index.html#L1")).toBe(
      "/repo/.ai/prototypes/x/index.html",
    );
    expect(filePathFromFileUrl("file:///repo/my%20notes.md")).toBe("/repo/my notes.md");
    expect(filePathFromFileUrl("file:///C:/repo/a.html")).toBe("C:/repo/a.html");
  });

  it("ignores other URLs", () => {
    expect(filePathFromFileUrl("https://example.com/a.html")).toBeNull();
    expect(filePathFromFileUrl("file://server/share/a.html")).toBeNull();
    expect(filePathFromFileUrl("file:///")).toBeNull();
  });
});

describe("findWorkspaceForFile", () => {
  const hosts = [
    {
      serverId: "srv_1",
      workspaces: [
        { id: "wks_root", workspaceDirectory: "/src/repo" },
        { id: "wks_tree", workspaceDirectory: "/src/repo/.wt/feature/" },
      ],
    },
    { serverId: "srv_2", workspaces: [{ id: "wks_other", workspaceDirectory: "/src/other" }] },
  ];

  it("opens the file in the deepest workspace that holds it", () => {
    expect(findWorkspaceForFile("/src/repo/.wt/feature/docs/a.html", hosts)).toEqual({
      serverId: "srv_1",
      workspaceId: "wks_tree",
      path: "docs/a.html",
    });
    expect(findWorkspaceForFile("/src/other/a.html", hosts)).toEqual({
      serverId: "srv_2",
      workspaceId: "wks_other",
      path: "a.html",
    });
  });

  it("finds nothing for a file outside every workspace", () => {
    expect(findWorkspaceForFile("/src/repository/a.html", hosts)).toBeNull();
    expect(findWorkspaceForFile("/src/repo", hosts)).toBeNull();
  });
});
