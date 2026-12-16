import { describe, expect, it } from "vitest";
import type { ProjectSummary } from "@/utils/projects";
import {
  buildProjectNameByCwd,
  buildScheduleProjectTargets,
  placeScheduleFolder,
} from "./schedule-project-targets";

function makeProject(overrides: Partial<ProjectSummary>): ProjectSummary {
  return {
    viewKey: "proj",
    projectName: "Project",
    hosts: [],
    totalWorkspaceCount: 0,
    hostCount: 0,
    onlineHostCount: 0,
    ...overrides,
  };
}

function makeHost(overrides: Partial<ProjectSummary["hosts"][number]>) {
  return {
    serverId: "host-1",
    projectId: "project-1",
    projectName: "Project",
    projectCustomName: null,
    serverName: "Host 1",
    isOnline: true,
    repoRoot: "/tmp/project",
    workspaceCount: 0,
    workspaces: [],
    ...overrides,
  };
}

describe("buildScheduleProjectTargets", () => {
  it("emits one target per online host with a repo root", () => {
    const targets = buildScheduleProjectTargets([
      makeProject({
        projectName: "Alpha",
        hosts: [
          makeHost({ projectName: "Alpha on Host 1", repoRoot: "/tmp/alpha" }),
          makeHost({ serverId: "host-2", projectName: "Alpha on Host 2" }),
        ],
      }),
    ]);
    expect(targets).toHaveLength(2);
    expect(targets[0]).toMatchObject({
      serverId: "host-1",
      cwd: "/tmp/alpha",
      projectName: "Alpha on Host 1",
    });
  });

  it("skips offline hosts and blank repo roots", () => {
    const targets = buildScheduleProjectTargets([
      makeProject({
        hosts: [makeHost({ isOnline: false }), makeHost({ serverId: "host-3", repoRoot: "   " })],
      }),
    ]);
    expect(targets).toHaveLength(0);
  });
});

describe("placeScheduleFolder", () => {
  const byCwd = buildProjectNameByCwd(
    buildScheduleProjectTargets([
      makeProject({
        projectName: "Grouped Alpha",
        hosts: [makeHost({ projectName: "Alpha on Host 1", repoRoot: "/tmp/alpha" })],
      }),
    ]),
  );

  it("names a project root by the host's project", () => {
    expect(
      placeScheduleFolder({ serverId: "host-1", cwd: " /tmp/alpha ", projectNameByCwd: byCwd }),
    ).toEqual({ name: "Alpha on Host 1", path: "/tmp/alpha", isProjectRoot: true });
  });

  it("names any other folder after itself, shortened", () => {
    expect(
      placeScheduleFolder({ serverId: "host-1", cwd: "/Users/sam/api", projectNameByCwd: byCwd }),
    ).toEqual({ name: "api", path: "~/api", isProjectRoot: false });
    expect(
      placeScheduleFolder({ serverId: "host-2", cwd: "/tmp/alpha", projectNameByCwd: byCwd }),
    ).toEqual({ name: "alpha", path: "/tmp/alpha", isProjectRoot: false });
  });

  it("knows no project for a blank folder", () => {
    expect(placeScheduleFolder({ serverId: "host-1", cwd: "  ", projectNameByCwd: byCwd })).toEqual(
      { name: null, path: null, isProjectRoot: false },
    );
  });
});
