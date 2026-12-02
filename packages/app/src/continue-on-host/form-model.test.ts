import { describe, expect, it } from "vitest";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import {
  canForkOnAnotherHost,
  CONTEXT_CHAR_LIMIT,
  deriveContinueRequestKey,
  listDestinationHosts,
  measureContext,
  openContinueForm,
  pickAgent,
  pickInitialHost,
  parseProviderHint,
  pickProject,
  type ContinueHostInput,
  type ContinueProject,
  type ContinueSource,
  withContinuePrompt,
} from "./form-model";

const SOURCE: ContinueSource = {
  serverId: "work-box",
  hostLabel: "work-box",
  agentId: "agent-1",
  cwd: "/home/me/shop-api",
  provider: "claude",
  model: "opus",
  projectKey: "remote:github.com/acme/shop-api",
  boundary: { messageId: "msg-7", cursor: null },
  context: "User: hi\nClaude: hello",
  contextTitle: "Chat history",
};

function hostInput(serverId: string, overrides: Partial<ContinueHostInput> = {}) {
  return { serverId, label: serverId, isOnline: true, supportsKeyedCreate: true, ...overrides };
}

function project(projectId: string, overrides: Partial<ContinueProject> = {}): ContinueProject {
  return {
    projectId,
    projectKey: null,
    label: projectId,
    rootPath: `/src/${projectId}`,
    isGit: true,
    ...overrides,
  };
}

function entry(
  provider: string,
  models: string[],
  overrides: Partial<ProviderSnapshotEntry> = {},
): ProviderSnapshotEntry {
  return {
    provider,
    status: "ready",
    enabled: true,
    models: models.map((id, index) => ({
      provider,
      id,
      label: id,
      ...(index === 0 ? { isDefault: true } : {}),
    })),
    ...overrides,
  };
}

describe("canForkOnAnotherHost", () => {
  it("hides the target with one host and shows it with two", () => {
    expect(canForkOnAnotherHost(1)).toBe(false);
    expect(canForkOnAnotherHost(2)).toBe(true);
  });
});

describe("listDestinationHosts", () => {
  it("drops the source and keeps offline and outdated hosts as unavailable", () => {
    const hosts = listDestinationHosts(
      [
        hostInput("work-box"),
        hostInput("macbook"),
        hostInput("studio-pc", { isOnline: false, supportsKeyedCreate: false }),
        hostInput("old-box", { supportsKeyedCreate: false }),
      ],
      "work-box",
    );
    expect(hosts).toEqual([
      { serverId: "macbook", label: "macbook", availability: "online" },
      { serverId: "studio-pc", label: "studio-pc", availability: "offline" },
      { serverId: "old-box", label: "old-box", availability: "outdated" },
    ]);
  });
});

describe("pickInitialHost", () => {
  const hosts = listDestinationHosts(
    [hostInput("macbook"), hostInput("studio-pc"), hostInput("laptop", { isOnline: false })],
    "work-box",
  );

  it("prefers the host last picked from this source", () => {
    expect(pickInitialHost(hosts, "studio-pc")).toBe("studio-pc");
  });

  it("falls back to the first online host when the remembered one is offline", () => {
    expect(pickInitialHost(hosts, "laptop")).toBe("macbook");
  });

  it("prefers the agent's suggested host, matched by label, over the remembered one", () => {
    expect(pickInitialHost(hosts, "studio-pc", "MacBook")).toBe("macbook");
  });

  it("ignores a suggested host that is offline or unknown", () => {
    expect(pickInitialHost(hosts, "studio-pc", "laptop")).toBe("studio-pc");
    expect(pickInitialHost(hosts, "studio-pc", "nas")).toBe("studio-pc");
  });

  it("picks nothing when no host can take the agent", () => {
    const offline = listDestinationHosts([hostInput("a", { isOnline: false })], "work-box");
    expect(pickInitialHost(offline, null)).toBeNull();
  });
});

describe("pickProject", () => {
  const projects = [
    project("docs-site", { projectKey: "remote:github.com/acme/docs-site" }),
    project("shop-api", { projectKey: "remote:github.com/acme/shop-api" }),
  ];

  it("preselects the project with the source's git remote", () => {
    expect(pickProject(projects, SOURCE.projectKey)?.projectId).toBe("shop-api");
  });

  it("leaves Project unselected when no remote matches", () => {
    expect(pickProject(projects, "remote:github.com/acme/other")).toBeNull();
  });

  it("falls back to the suggested project's name when no remote matches", () => {
    expect(pickProject(projects, "remote:github.com/acme/other", "Docs-Site")?.projectId).toBe(
      "docs-site",
    );
    expect(pickProject(projects, SOURCE.projectKey, "docs-site")?.projectId).toBe("shop-api");
    expect(pickProject(projects, null, "missing")).toBeNull();
  });

  it("never matches local path keys, which name a folder on the source host", () => {
    const local = [project("scratch", { projectKey: "/home/me/scratch" })];
    expect(pickProject(local, "/home/me/scratch")).toBeNull();
  });
});

describe("pickAgent", () => {
  it("keeps the source provider and model when the destination has them", () => {
    expect(
      pickAgent(SOURCE, [entry("codex", ["gpt"]), entry("claude", ["sonnet", "opus"])]),
    ).toEqual({ provider: "claude", model: "opus" });
  });

  it("uses the source provider's default model when the model is missing", () => {
    expect(pickAgent(SOURCE, [entry("claude", ["sonnet"])])).toEqual({
      provider: "claude",
      model: "sonnet",
    });
  });

  it("falls back to the destination's first ready provider", () => {
    expect(
      pickAgent(SOURCE, [
        entry("claude", ["opus"], { status: "unavailable" }),
        entry("codex", ["gpt"]),
      ]),
    ).toEqual({ provider: "codex", model: "gpt" });
  });

  it("picks nothing when the destination has no ready provider", () => {
    expect(pickAgent(SOURCE, [entry("claude", ["opus"], { enabled: false })])).toBeNull();
  });
});

describe("deriveContinueRequestKey", () => {
  const base = { sourceServerId: "work-box", agentId: "agent-1", attempt: 0 };

  it("derives the same key for the same source agent, boundary and attempt", () => {
    const boundary = { messageId: "msg-7", cursor: null };
    expect(deriveContinueRequestKey({ ...base, boundary })).toBe(
      deriveContinueRequestKey({ ...base, boundary: { ...boundary } }),
    );
  });

  it("changes with the boundary, the agent and the attempt", () => {
    const key = deriveContinueRequestKey({
      ...base,
      boundary: { messageId: "msg-7", cursor: null },
    });
    const keys = [
      deriveContinueRequestKey({ ...base, boundary: { messageId: "msg-8", cursor: null } }),
      deriveContinueRequestKey({
        ...base,
        boundary: { messageId: "msg-7", cursor: { epoch: "e1", seq: 4 } },
      }),
      deriveContinueRequestKey({
        ...base,
        agentId: "agent-2",
        boundary: { messageId: "msg-7", cursor: null },
      }),
      deriveContinueRequestKey({
        ...base,
        attempt: 1,
        boundary: { messageId: "msg-7", cursor: null },
      }),
    ];
    expect(new Set([key, ...keys]).size).toBe(5);
  });
});

describe("measureContext", () => {
  it("warns near the cap and refuses past it", () => {
    expect(measureContext("x".repeat(100))).toBe("ok");
    expect(measureContext("x".repeat(18_500))).toBe("warn");
    expect(measureContext("x".repeat(CONTEXT_CHAR_LIMIT))).toBe("warn");
    expect(measureContext("x".repeat(CONTEXT_CHAR_LIMIT + 1))).toBe("over");
  });
});

describe("openContinueForm", () => {
  function openReady() {
    const model = openContinueForm({
      source: SOURCE,
      hosts: [hostInput("work-box"), hostInput("macbook")],
      rememberedServerId: null,
    });
    model.applyProjects("macbook", {
      status: "loaded",
      projects: [project("shop-api", { projectKey: SOURCE.projectKey })],
    });
    model.applyProviderSnapshot("macbook", [entry("claude", ["opus"])]);
    return model;
  }

  it("is ready to start once host, project and agent resolve", () => {
    const state = openReady().getState();
    expect(state.selectedServerId).toBe("macbook");
    expect(state.project?.projectId).toBe("shop-api");
    expect(state.agent).toEqual({ provider: "claude", model: "opus" });
    expect(state.where).toBe("worktree");
    expect(state.canStart).toBe(true);
  });

  it("keeps Start agent disabled until a project is picked when none matched", () => {
    const model = openContinueForm({
      source: SOURCE,
      hosts: [hostInput("work-box"), hostInput("macbook")],
      rememberedServerId: null,
    });
    model.applyProjects("macbook", { status: "loaded", projects: [project("docs-site")] });
    model.applyProviderSnapshot("macbook", [entry("claude", ["opus"])]);
    expect(model.getState().project).toBeNull();
    expect(model.getState().canStart).toBe(false);
    model.setProject("docs-site");
    expect(model.getState().canStart).toBe(true);
  });

  it("disables Start agent when the context is over the cap or the host goes offline", () => {
    const model = openReady();
    model.setContext("x".repeat(CONTEXT_CHAR_LIMIT + 1));
    expect(model.getState().contextTone).toBe("over");
    expect(model.getState().canStart).toBe(false);
    model.setContext("brief");
    model.applyHosts([hostInput("work-box"), hostInput("macbook", { isOnline: false })]);
    expect(model.getState().canStart).toBe(false);
  });

  it("starts the next attempt under a new key only after a definite failure", () => {
    const model = openReady();
    model.beginStart();
    expect(model.getState().locked).toBe(true);
    model.markOutcomeUnknown();
    expect(model.getState()).toMatchObject({ attempt: 0, locked: true, canStart: true });
    model.beginStart();
    model.failStart("project folder not found");
    expect(model.getState()).toMatchObject({
      attempt: 1,
      locked: false,
      start: { kind: "failed", reason: "project folder not found" },
    });
  });

  it("keeps the agent the user picked when the provider list refreshes", () => {
    const model = openReady();
    model.setAgent({ provider: "codex", model: "gpt" });
    model.applyProviderSnapshot("macbook", [entry("claude", ["opus"]), entry("codex", ["gpt"])]);
    expect(model.getState().agent).toEqual({ provider: "codex", model: "gpt" });
  });

  it("starts non-git projects in their main folder", () => {
    const model = openReady();
    model.applyProjects("macbook", {
      status: "loaded",
      projects: [project("notes", { isGit: false })],
    });
    model.setProject("notes");
    expect(model.getState().where).toBe("main");
  });
});

describe("withContinuePrompt", () => {
  it("ends the history with the instruction line, ready to type after", () => {
    expect(
      withContinuePrompt("User: fix the build\nAssistant: done\n\n", "Continue from here:"),
    ).toBe("User: fix the build\nAssistant: done\n\nContinue from here: ");
  });
});

describe("parseProviderHint", () => {
  it("splits provider and model, and accepts a bare provider", () => {
    expect(parseProviderHint("claude/opus")).toEqual({ provider: "claude", model: "opus" });
    expect(parseProviderHint(" codex ")).toEqual({ provider: "codex", model: null });
    expect(parseProviderHint("")).toBeNull();
    expect(parseProviderHint(undefined)).toBeNull();
  });
});

describe("openContinueForm with a suggestion", () => {
  it("preselects the suggested host, project and provider", () => {
    const model = openContinueForm({
      source: {
        ...SOURCE,
        projectKey: null,
        provider: "codex",
        model: "gpt-5",
        boundary: { messageId: null, cursor: null },
        suggestion: { id: "sug_1", hints: { host: "studio-pc", project: "shop-api" } },
      },
      hosts: [hostInput("work-box"), hostInput("macbook"), hostInput("studio-pc")],
      rememberedServerId: "macbook",
    });
    model.applyProjects("studio-pc", {
      status: "loaded",
      projects: [project("docs-site"), project("shop-api")],
    });
    model.applyProviderSnapshot("studio-pc", [
      entry("claude", ["opus"]),
      entry("codex", ["gpt-5"]),
    ]);
    const state = model.getState();
    expect(state.selectedServerId).toBe("studio-pc");
    expect(state.project?.projectId).toBe("shop-api");
    expect(state.agent).toEqual({ provider: "codex", model: "gpt-5" });
  });
});
