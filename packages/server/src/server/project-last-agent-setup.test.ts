import { readFile, writeFile } from "node:fs/promises";

import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { PARENT_AGENT_ID_LABEL } from "@getpaseo/protocol/agent-labels";
import { createTestLogger } from "../test-utils/test-logger.js";
import type { AgentProfile } from "@getpaseo/protocol/messages";
import type { AgentSubscriber, ManagedAgent } from "./agent/agent-manager.js";
import {
  matchAgentProfile,
  setupProjectLastAgentSetupRecorder,
  type ProjectLastAgentSetupRecorder,
} from "./project-last-agent-setup.js";
import {
  createPersistedWorkspaceRecord,
  FileBackedProjectRegistry,
  FileBackedWorkspaceRegistry,
} from "./workspace-registry.js";
import type { ProjectUpdate } from "./workspace-reconciliation-service.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

const CREATED = "2026-11-18T08:00:00.000Z";

function makeAgent(input: {
  id: string;
  provider?: string;
  model?: string;
  promptedAt: string | null;
  workspaceId?: string;
  labels?: Record<string, string>;
  internal?: boolean;
}): ManagedAgent {
  return {
    id: input.id,
    provider: input.provider ?? "claude",
    workspaceId: input.workspaceId ?? "ws-1",
    config: { provider: input.provider ?? "claude", model: input.model, thinkingOptionId: "high" },
    currentModeId: "auto",
    controls: [{ type: "toggle", key: "fast", label: "Fast" }],
    effectiveOptions: { fast: true },
    lastUserMessageAt: input.promptedAt ? new Date(input.promptedAt) : null,
    labels: input.labels ?? {},
    internal: input.internal,
  } as ManagedAgent;
}

describe("setupProjectLastAgentSetupRecorder", () => {
  let dir: string;
  let projectRegistry: FileBackedProjectRegistry;
  let emit: AgentSubscriber;
  let recorder: ProjectLastAgentSetupRecorder;
  let updates: ProjectUpdate[];
  let projectId: string;
  let projectMutations: number;
  let profiles: AgentProfile[];

  beforeEach(async () => {
    dir = await createTempDir("project-last-agent-setup-", { cleanup: "manual" });
    const logger = createTestLogger();
    projectRegistry = new FileBackedProjectRegistry(path.join(dir, "projects.json"), logger);
    const workspaceRegistry = new FileBackedWorkspaceRegistry(
      path.join(dir, "workspaces.json"),
      logger,
    );
    await projectRegistry.initialize();
    await workspaceRegistry.initialize();
    const project = await projectRegistry.getOrCreateActiveByRoot({
      rootPath: "/repo",
      kind: "git",
      displayName: "repo",
      timestamp: CREATED,
    });
    projectId = project.projectId;
    await workspaceRegistry.upsert(
      createPersistedWorkspaceRecord({
        workspaceId: "ws-1",
        projectId,
        cwd: "/repo",
        kind: "local_checkout",
        displayName: "repo",
        createdAt: CREATED,
        updatedAt: CREATED,
      }),
    );
    await workspaceRegistry.upsert(
      createPersistedWorkspaceRecord({
        workspaceId: "ws-background",
        projectId,
        cwd: "/repo",
        kind: "directory",
        displayName: "heartbeat",
        background: true,
        createdAt: CREATED,
        updatedAt: CREATED,
      }),
    );
    updates = [];
    profiles = [];
    projectMutations = 0;
    projectRegistry.subscribeToMutations(() => {
      projectMutations += 1;
    });
    recorder = setupProjectLastAgentSetupRecorder({
      agentManager: {
        subscribe: (callback) => {
          emit = callback;
          return () => {};
        },
      },
      workspaceRegistry,
      projectRegistry,
      getAgentProfiles: () => profiles,
      logger,
      onProjectUpdate: (update) => updates.push(update),
    });
  });

  afterEach(async () => {
    recorder.close();
    await removeTempDir(dir);
  });

  async function lastSetup() {
    await recorder.flush();
    return (await projectRegistry.get(projectId))?.lastAgentSetup ?? null;
  }

  test("saves a prompted top-level agent's setup on its project and publishes it", async () => {
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "a", model: "claude-opus-5-5", promptedAt: "2026-11-19T09:00:00Z" }),
    });

    expect(await lastSetup()).toEqual({
      provider: "claude",
      model: "claude-opus-5-5",
      modeId: "auto",
      thinkingOptionId: "high",
      featureValues: { fast: true },
      promptedAt: "2026-11-19T09:00:00.000Z",
      agentId: "a",
    });
    expect(updates).toHaveLength(1);
    const reloaded = new FileBackedProjectRegistry(
      path.join(dir, "projects.json"),
      createTestLogger(),
    );
    expect((await reloaded.get(projectId))?.lastAgentSetup?.model).toBe("claude-opus-5-5");
    // Mutation listeners re-describe every workspace of the project; a prompt must not wake them.
    expect(projectMutations).toBe(0);
    expect(updates[0]).toMatchObject({
      kind: "upsert",
      project: { lastAgentSetup: { model: "claude-opus-5-5" } },
    });
  });

  test("keeps the latest prompt when an older agent reports afterwards", async () => {
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "new", model: "claude-opus-5-5", promptedAt: "2026-11-19T09:00:00Z" }),
    });
    emit({
      type: "agent_state",
      agent: makeAgent({
        id: "old",
        provider: "codex",
        model: "gpt-6-astra",
        promptedAt: "2026-11-18T15:00:00Z",
      }),
    });

    expect(await lastSetup()).toMatchObject({ provider: "claude", model: "claude-opus-5-5" });
    expect(updates).toHaveLength(1);
  });

  test("writes once per prompt, not on every state change", async () => {
    const agent = makeAgent({ id: "a", model: "m", promptedAt: "2026-11-19T09:00:00Z" });
    emit({ type: "agent_state", agent });
    emit({ type: "agent_state", agent });
    await recorder.flush();
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "a", model: "m2", promptedAt: "2026-11-19T10:00:00Z" }),
    });

    expect(await lastSetup()).toMatchObject({ model: "m2" });
    expect(updates).toHaveLength(2);
  });

  describe("agent profiles", () => {
    const opus: AgentProfile = {
      id: "opus",
      name: "opus",
      provider: "claude",
      model: "opus-1",
      modeId: "auto",
      thinkingOptionId: "high",
    };
    const prompt = (id: string, model: string, hour: string) =>
      emit({
        type: "agent_state",
        agent: makeAgent({ id, model, promptedAt: `2026-11-19T${hour}:00:00Z` }),
      });

    test("saves the profile an agent runs with, and none once its model differs", async () => {
      profiles = [opus];
      prompt("a", "opus-1", "09");
      expect(await lastSetup()).toMatchObject({ profileId: "opus" });

      prompt("a", "haiku", "10");
      expect(await lastSetup()).not.toHaveProperty("profileId");
    });

    test("keeps the profile when its unchanged agent is prompted after the profile is edited", async () => {
      profiles = [opus];
      prompt("a", "opus-1", "09");
      await recorder.flush();
      profiles = [{ ...opus, model: "opus-2" }];

      prompt("a", "opus-1", "10");
      expect(await lastSetup()).toMatchObject({ model: "opus-1", profileId: "opus" });

      // A new agent on the old model was a choice against the profile.
      prompt("b", "opus-1", "11");
      expect(await lastSetup()).not.toHaveProperty("profileId");
    });

    test("matches every value a profile names and prefers the profile naming the most", () => {
      const agent = makeAgent({ id: "a", model: "opus-1", promptedAt: null });
      const match = (...candidates: AgentProfile[]) =>
        matchAgentProfile(agent, candidates)?.id ?? null;
      const loose = { ...opus, id: "loose", modeId: "", thinkingOptionId: undefined };

      expect(match(loose, opus)).toBe("opus");
      expect(match(loose)).toBe("loose");
      expect(match({ ...opus, thinkingOptionId: "low" })).toBeNull();
      expect(match({ ...opus, provider: "codex" })).toBeNull();
      expect(match({ ...opus, options: { fast: true } })).toBe("opus");
      expect(match({ ...opus, options: { fast: false } })).toBeNull();
      expect(match({ ...opus, systemPrompt: "Review only" })).toBeNull();
      expect(match({ ...loose, model: undefined })).toBeNull();
    });
  });

  test("ignores subagents, internal and unprompted agents, unknown and background workspaces", async () => {
    const promptedAt = "2026-11-19T09:00:00Z";
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "child", promptedAt, labels: { [PARENT_AGENT_ID_LABEL]: "p" } }),
    });
    emit({ type: "agent_state", agent: makeAgent({ id: "internal", promptedAt, internal: true }) });
    emit({ type: "agent_state", agent: makeAgent({ id: "fresh", promptedAt: null }) });
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "lost", promptedAt, workspaceId: "nope" }),
    });
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "heartbeat", promptedAt, workspaceId: "ws-background" }),
    });

    expect(await lastSetup()).toBeNull();
    expect(updates).toHaveLength(0);
  });

  test("skips an archived project", async () => {
    await projectRegistry.archive(projectId, "2026-11-19T08:00:00.000Z");
    emit({
      type: "agent_state",
      agent: makeAgent({ id: "a", model: "m", promptedAt: "2026-11-19T09:00:00Z" }),
    });

    expect(await lastSetup()).toBeNull();
    expect(updates).toHaveLength(0);
  });

  test("reads an unreadable saved setup as none instead of dropping the project", async () => {
    const file = path.join(dir, "projects.json");
    const [record] = JSON.parse(await readFile(file, "utf8"));
    record.lastAgentSetup = { provider: "future", featureValues: { level: 3 } };
    await writeFile(file, JSON.stringify([record]));
    const reloaded = new FileBackedProjectRegistry(file, createTestLogger());

    expect(await reloaded.list()).toEqual([
      expect.objectContaining({ projectId, lastAgentSetup: null }),
    ]);
  });
});
