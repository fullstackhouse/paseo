import type { Href } from "expo-router";
import { describe, expect, it } from "vitest";
import { buildWorkspaceArchiveRedirectRoute } from "@/utils/workspace-archive-navigation";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import {
  redirectIfArchivingActiveWorkspace,
  type RedirectIfArchivingActiveWorkspaceDeps,
} from "@/utils/workspace-archive-redirect";

function workspace(
  input: Partial<WorkspaceDescriptor> & Pick<WorkspaceDescriptor, "id">,
): WorkspaceDescriptor {
  return {
    createdAt: null,
    lastUserMessageAt: null,
    id: input.id,
    projectId: input.projectId ?? "project-1",
    projectDisplayName: input.projectDisplayName ?? "Project",
    projectRootPath: input.projectRootPath ?? "/repo",
    workspaceDirectory: input.workspaceDirectory ?? input.projectRootPath ?? "/repo",
    projectKind: input.projectKind ?? "git",
    workspaceKind: input.workspaceKind ?? "worktree",
    name: input.name ?? input.id,
    status: input.status ?? "done",
    archivingAt: input.archivingAt ?? null,
    statusEnteredAt: null,
    diffStat: input.diffStat ?? null,
    scripts: input.scripts ?? [],
  };
}

describe("buildWorkspaceArchiveRedirectRoute", () => {
  it("redirects an archived worktree to the new workspace screen for the same project", () => {
    const workspaces = [
      workspace({ id: "/repo", workspaceKind: "checkout", name: "main" }),
      workspace({ id: "/repo/.paseo/worktrees/feature", name: "feature" }),
    ];

    expect(
      buildWorkspaceArchiveRedirectRoute({
        serverId: "server-1",
        archivedWorkspaceId: "/repo/.paseo/worktrees/feature",
        workspaces,
      }),
    ).toBe("/new?serverId=server-1&dir=%2Frepo&name=Project&projectId=project-1");
  });

  it("redirects to the new workspace route when no sibling workspace target exists", () => {
    const workspaces = [
      workspace({
        id: "/repo/.paseo/worktrees/feature",
        name: "feature",
        projectRootPath: "/repo",
      }),
    ];

    expect(
      buildWorkspaceArchiveRedirectRoute({
        serverId: "server-1",
        archivedWorkspaceId: "/repo/.paseo/worktrees/feature",
        workspaces,
      }),
    ).toBe("/new?serverId=server-1&dir=%2Frepo&name=Project&projectId=project-1");
  });

  it("redirects to the new workspace route instead of another workspace", () => {
    const workspaces = [
      workspace({
        id: "/notes",
        projectId: "notes",
        projectRootPath: "/notes",
        projectKind: "directory",
        workspaceKind: "checkout",
      }),
    ];

    expect(
      buildWorkspaceArchiveRedirectRoute({
        serverId: "server-1",
        archivedWorkspaceId: "/notes",
        workspaces,
      }),
    ).toBe("/new?serverId=server-1&dir=%2Fnotes&name=Project&projectId=notes");
  });

  it("redirects a workspace with no project to New workspace on its host, with no project", () => {
    const scratchDirectory = "/home/me/.paseo/workspaces/scratch";
    const workspaces = [
      {
        ...workspace({ id: "scratch", workspaceKind: "directory" }),
        projectId: null,
        projectDisplayName: null,
        projectRootPath: null,
        projectKind: null,
        workspaceDirectory: scratchDirectory,
      },
    ];

    expect(
      buildWorkspaceArchiveRedirectRoute({
        serverId: "server-1",
        archivedWorkspaceId: "scratch",
        workspaces,
      }),
    ).toBe("/new?serverId=server-1");
  });
});

function createFakeRouter(
  workspaces: WorkspaceDescriptor[],
  sidebarIds: string[] = [],
): {
  deps: RedirectIfArchivingActiveWorkspaceDeps;
  routes: string[];
} {
  const routes: string[] = [];
  return {
    routes,
    deps: {
      navigateToRoute: (route: Href) => {
        routes.push(String(route));
      },
      navigateToWorkspace: (target, surface) => {
        routes.push(`workspace:${target.workspaceId}${surface ? `@${surface}` : ""}`);
      },
      readWorkspaces: () => workspaces,
      readSidebarTargets: () =>
        sidebarIds.map((workspaceId) => ({ serverId: "server-1", workspaceId })),
    },
  };
}

function archiveActive(workspaceId: string, deps: RedirectIfArchivingActiveWorkspaceDeps) {
  return redirectIfArchivingActiveWorkspace(
    {
      serverId: "server-1",
      workspaceId,
      activeWorkspaceSelection: { serverId: "server-1", workspaceId },
    },
    deps,
  );
}

describe("redirectIfArchivingActiveWorkspace", () => {
  it("does not replace the route when archiving an inactive workspace", () => {
    const { deps, routes } = createFakeRouter([
      workspace({ id: "main", workspaceKind: "local_checkout" }),
      workspace({ id: "feature", name: "feature" }),
    ]);

    expect(
      redirectIfArchivingActiveWorkspace(
        {
          serverId: "server-1",
          workspaceId: "feature",
          activeWorkspaceSelection: { serverId: "server-1", workspaceId: "main" },
        },
        deps,
      ),
    ).toBe(false);

    expect(routes).toEqual([]);
  });

  it("replaces the route at action time when archiving the active workspace", () => {
    const { deps, routes } = createFakeRouter([
      workspace({ id: "main", workspaceKind: "local_checkout" }),
      workspace({ id: "feature", name: "feature" }),
    ]);

    expect(
      redirectIfArchivingActiveWorkspace(
        {
          serverId: "server-1",
          workspaceId: "feature",
          activeWorkspaceSelection: { serverId: "server-1", workspaceId: "feature" },
        },
        deps,
      ),
    ).toBe(true);

    expect(routes).toEqual(["/new?serverId=server-1&dir=%2Frepo&name=Project&projectId=project-1"]);
  });

  it("opens the sidebar row below the archived workspace", () => {
    const { deps, routes } = createFakeRouter(
      [workspace({ id: "a" }), workspace({ id: "b" }), workspace({ id: "c" })],
      ["a", "b", "c"],
    );

    expect(archiveActive("b", deps)).toBe(true);
    expect(routes).toEqual(["workspace:c"]);
  });

  it("opens the row above when the archived workspace is last", () => {
    const { deps, routes } = createFakeRouter(
      [workspace({ id: "a" }), workspace({ id: "b" })],
      ["a", "b"],
    );

    archiveActive("b", deps);
    expect(routes).toEqual(["workspace:a"]);
  });

  it("skips rows that are archiving too", () => {
    const { deps, routes } = createFakeRouter(
      [
        workspace({ id: "a" }),
        workspace({ id: "b" }),
        workspace({ id: "c", archivingAt: "2026-12-22T00:00:00Z" }),
        workspace({ id: "d" }),
        workspace({ id: "e" }),
      ],
      ["a", "b", "c", "d", "e"],
    );

    redirectIfArchivingActiveWorkspace(
      {
        serverId: "server-1",
        workspaceId: "b",
        activeWorkspaceSelection: { serverId: "server-1", workspaceId: "b" },
        alsoArchiving: [{ serverId: "server-1", workspaceId: "d" }],
      },
      deps,
    );
    expect(routes).toEqual(["workspace:e"]);
  });

  it("falls back to the new workspace screen when no other row is left", () => {
    const { deps, routes } = createFakeRouter([workspace({ id: "feature" })], ["feature"]);

    archiveActive("feature", deps);
    expect(routes).toEqual(["/new?serverId=server-1&dir=%2Frepo&name=Project&projectId=project-1"]);
  });

  it("opens the next workspace behind the sidebar when the archive started there", () => {
    const { deps, routes } = createFakeRouter(
      [workspace({ id: "a" }), workspace({ id: "b" })],
      ["a", "b"],
    );

    redirectIfArchivingActiveWorkspace(
      {
        serverId: "server-1",
        workspaceId: "a",
        activeWorkspaceSelection: { serverId: "server-1", workspaceId: "a" },
        surface: "sidebar",
      },
      deps,
    );
    expect(routes).toEqual(["workspace:b@sidebar"]);
  });
});
