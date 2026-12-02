import { describe, expect, it } from "vitest";
import type { PaseoAppLink } from "@/utils/paseo-app-link";
import type { WorkspaceFileTarget } from "@/utils/file-url-link";
import {
  openLinkWith,
  openPaseoAppLinkWith,
  type AppLinkNavigation,
  type LinkOpeners,
} from "./open-paseo-app-link";

function recordingOpeners(): LinkOpeners & {
  appLinks: PaseoAppLink[];
  files: WorkspaceFileTarget[];
  externalUrls: string[];
} {
  const appLinks: PaseoAppLink[] = [];
  const files: WorkspaceFileTarget[] = [];
  const externalUrls: string[] = [];
  return {
    appLinks,
    files,
    externalUrls,
    openAppLink: (link) => {
      appLinks.push(link);
    },
    findWorkspaceFile: (path) =>
      path.startsWith("/repo/")
        ? { serverId: "srv_1", workspaceId: "wks_1", path: path.slice("/repo/".length) }
        : null,
    openWorkspaceFile: (target) => {
      files.push(target);
    },
    openExternal: async (url) => {
      externalUrls.push(url);
    },
  };
}

describe("openLinkWith", () => {
  it("opens a paseo agent link in the app", async () => {
    const openers = recordingOpeners();
    await openLinkWith("paseo://h/srv_1/agent/agent-1", openers);
    expect(openers.appLinks).toEqual([{ kind: "agent", serverId: "srv_1", agentId: "agent-1" }]);
    expect(openers.externalUrls).toEqual([]);
  });

  it("opens a paseo workspace link in the app", async () => {
    const openers = recordingOpeners();
    await openLinkWith("paseo://h/srv_1/workspace/wks_1", openers);
    expect(openers.appLinks).toEqual([
      { kind: "workspace", serverId: "srv_1", workspaceId: "wks_1" },
    ]);
    expect(openers.externalUrls).toEqual([]);
  });

  it("opens a file link in the workspace that holds the file", async () => {
    const openers = recordingOpeners();
    await openLinkWith("file:///repo/.ai/prototypes/x/index.html", openers);
    expect(openers.files).toEqual([
      { serverId: "srv_1", workspaceId: "wks_1", path: ".ai/prototypes/x/index.html" },
    ]);
    expect(openers.externalUrls).toEqual([]);
  });

  it("hands a file link outside every workspace to the external opener", async () => {
    const openers = recordingOpeners();
    await openLinkWith("file:///elsewhere/a.html", openers);
    expect(openers.files).toEqual([]);
    expect(openers.externalUrls).toEqual(["file:///elsewhere/a.html"]);
  });

  it("hands other links to the external opener", async () => {
    const openers = recordingOpeners();
    await openLinkWith("https://github.com/org/repo/pull/1", openers);
    expect(openers.externalUrls).toEqual(["https://github.com/org/repo/pull/1"]);
    expect(openers.appLinks).toEqual([]);
  });

  it("does not open a paseo:// link to anything but a workspace or agent in the app", async () => {
    const openers = recordingOpeners();
    await openLinkWith("paseo://h/srv_1/settings/general", openers);
    expect(openers.appLinks).toEqual([]);
    expect(openers.externalUrls).toEqual(["paseo://h/srv_1/settings/general"]);
  });
});

function recordingNavigation(): AppLinkNavigation & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    requestWorkspaceRecovery: ({ serverId, workspaceId }) => {
      calls.push(`recovery ${serverId}/${workspaceId}`);
    },
    navigateToWorkspace: ({ serverId, workspaceId }) => {
      calls.push(`workspace ${serverId}/${workspaceId}`);
    },
    navigateToAgent: ({ serverId, agentId }) => {
      calls.push(`agent ${serverId}/${agentId}`);
    },
  };
}

describe("openPaseoAppLinkWith", () => {
  it("requests the recovery state, then navigates to the workspace", () => {
    const navigation = recordingNavigation();
    openPaseoAppLinkWith(
      { kind: "workspace", serverId: "srv_1", workspaceId: "wks_1" },
      navigation,
    );
    expect(navigation.calls).toEqual(["recovery srv_1/wks_1", "workspace srv_1/wks_1"]);
  });

  it("navigates to the agent", () => {
    const navigation = recordingNavigation();
    openPaseoAppLinkWith({ kind: "agent", serverId: "srv_1", agentId: "agent-1" }, navigation);
    expect(navigation.calls).toEqual(["agent srv_1/agent-1"]);
  });
});
