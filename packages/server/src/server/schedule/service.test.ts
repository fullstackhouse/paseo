import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { setWorkspaceBackground } from "../workspace-background.js";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { deriveAgentStateBucket } from "@getpaseo/protocol/agent-state-bucket";
import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import { AgentManager } from "../agent/agent-manager.js";
import { AgentStorage } from "../agent/agent-storage.js";
import { createAgentCommand } from "../agent/create-agent/create.js";
import { startAgentRun } from "../agent/agent-prompt.js";
import { ensureAgentLoaded } from "../agent/agent-loading.js";
import { archiveAgentCommand, cancelAgentRunCommand } from "../agent/lifecycle-command.js";
import { createTestAgentMessages } from "../test-utils/agent-messages.js";
import type {
  AgentCapabilityFlags,
  AgentClient,
  AgentMode,
  AgentModelDefinition,
  AgentPermissionRequest,
  AgentPermissionResponse,
  AgentPersistenceHandle,
  AgentPromptInput,
  AgentRunOptions,
  AgentRunResult,
  AgentSession,
  AgentSessionConfig,
  AgentStreamEvent,
} from "../agent/agent-sdk-types.js";
import { createTestAgentClients } from "../test-utils/fake-agent-client.js";
import { createTestLogger } from "../../test-utils/test-logger.js";
import { ProviderSnapshotManager } from "../agent/provider-snapshot-manager.js";
import { createWorkspaceProvisioningService } from "../session/workspace-provisioning/workspace-provisioning-service.js";
import { resolveWorkspaceIdForPath } from "../resolve-workspace-id-for-path.js";
import { createNoopWorkspaceGitService } from "../test-utils/workspace-git-service-stub.js";
import {
  type PersistedWorkspaceRecord,
  FileBackedProjectRegistry,
  FileBackedWorkspaceRegistry,
} from "../workspace-registry.js";
import { archiveByScope, type ActiveWorkspaceRef } from "../workspace-archive-service.js";
import { createTestProjectConfigStore } from "../../test-utils/project-config-store.js";
import {
  ScheduleService,
  ScheduleTargetGoneError,
  type ScheduleServiceOptions,
} from "./service.js";
import { ScheduleStore } from "./store.js";
import { ForegroundPromptStart } from "../agent/agent-run-state.js";
import type {
  CreateScheduleInput,
  ScheduleExecutionResult,
  ScheduleRunAttentionInput,
  StoredSchedule,
} from "@getpaseo/protocol/schedule/types";
import type { ScheduleRunFinishInput } from "./service.js";

interface ScheduleServiceInternals {
  executeSchedule(schedule: StoredSchedule, runId: string): Promise<ScheduleExecutionResult>;
}

class OverlappingTickRunner {
  private resolveFirstRunStarted: () => void = () => {};
  private resolveFirstRunBlocked: () => void = () => {};
  private laterScheduleRunCount = 0;

  readonly firstRunStarted = new Promise<void>((resolve) => {
    this.resolveFirstRunStarted = resolve;
  });
  private readonly firstRunBlocked = new Promise<void>((resolve) => {
    this.resolveFirstRunBlocked = resolve;
  });

  async run(schedule: StoredSchedule): Promise<ScheduleExecutionResult> {
    if (schedule.prompt === "block the first tick") {
      this.resolveFirstRunStarted();
      await this.firstRunBlocked;
    } else {
      this.laterScheduleRunCount += 1;
    }
    return { agentId: null, output: "ok" };
  }

  unblockFirstRun(): void {
    this.resolveFirstRunBlocked();
  }

  get laterScheduleRuns(): number {
    return this.laterScheduleRunCount;
  }
}

const SCHEDULE_TEST_CAPABILITIES: AgentCapabilityFlags = {
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsDynamicModes: true,
  supportsMcpServers: false,
  supportsReasoningStream: false,
  supportsToolInvocations: true,
};

const NO_UNATTENDED_SCHEDULE_POLICY: Pick<ProviderSnapshotManager, "resolveCreateConfig"> = {
  async resolveCreateConfig(input) {
    return {
      modeId: input.unattended ? input.requestedMode : "interactive",
      providerOptions: input.providerOptions,
    };
  },
};

const TEST_CLAUDE_PROVIDER_DEFINITION = {
  enabled: true,
};

let workspaceArchiveInProgress = false;

type TestScheduleServiceOptions = Omit<
  ScheduleServiceOptions,
  | "createAgent"
  | "createDirectoryWorkspace"
  | "createPaseoWorktreeWorkspace"
  | "archiveWorkspace"
  | "revealWorkspace"
  | "waitForResume"
  | "willResume"
> & {
  agentManager: AgentManager;
  providerSnapshotManager: Pick<ProviderSnapshotManager, "resolveCreateConfig">;
  createAgent?: ScheduleServiceOptions["createAgent"];
  createDirectoryWorkspace?: ScheduleServiceOptions["createDirectoryWorkspace"];
  createPaseoWorktreeWorkspace?: ScheduleServiceOptions["createPaseoWorktreeWorkspace"];
  archiveWorkspace?: ScheduleServiceOptions["archiveWorkspace"];
  revealWorkspace?: ScheduleServiceOptions["revealWorkspace"];
  waitForResume?: ScheduleServiceOptions["waitForResume"];
  willResume?: ScheduleServiceOptions["willResume"];
};

const EVERY_MINUTE = { type: "every" as const, everyMs: 60_000 };

function createScheduleService(options: TestScheduleServiceOptions): ScheduleService {
  let workspaceCounter = 0;
  const workspaces = new Map<string, PersistedWorkspaceRecord>();
  const workspaceGitService = createNoopWorkspaceGitService();
  const createDefaultWorkspace: ScheduleServiceOptions["createDirectoryWorkspace"] = async (
    input,
  ) => {
    const timestamp = new Date().toISOString();
    const workspaceId = `wks_schedule_test_${++workspaceCounter}`;
    const workspace: PersistedWorkspaceRecord = {
      workspaceId,
      projectId: "test-project",
      cwd: input.cwd,
      kind: "directory",
      displayName: "test-project",
      title: input.firstAgentContext.prompt,
      branch: null,
      baseBranch: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
      background: input.background,
    };
    workspaces.set(workspaceId, workspace);
    return workspace;
  };
  const listActiveWorkspaces = async (): Promise<ActiveWorkspaceRef[]> =>
    Array.from(workspaces.values())
      .filter((workspace) => !workspace.archivedAt)
      .map((workspace) => ({
        workspaceId: workspace.workspaceId,
        cwd: workspace.cwd,
        kind: workspace.kind,
      }));
  const archiveDefaultWorkspace: ScheduleServiceOptions["archiveWorkspace"] = async (
    workspaceId,
  ) => {
    workspaceArchiveInProgress = true;
    try {
      await archiveByScope(
        {
          github: { invalidate: () => {} } as never,
          workspaceGitService,
          agentManager: options.agentManager,
          agentStorage: options.agentStorage,
          findWorkspaceIdForCwd: async (cwd) =>
            Array.from(workspaces.values()).find((workspace) => workspace.cwd === cwd)
              ?.workspaceId ?? null,
          listActiveWorkspaces,
          archiveWorkspaceRecord: async (id) => {
            const workspace = workspaces.get(id);
            if (workspace) {
              workspaces.set(id, { ...workspace, archivedAt: new Date().toISOString() });
            }
          },
          emitWorkspaceUpdatesForWorkspaceIds: async () => {},
          markWorkspaceArchiving: () => {},
          clearWorkspaceArchiving: () => {},
          killTerminalsForWorkspace: async () => {},
          assertWorkspaceAutomationAllowed: async () => {},
          isCheckoutUntrusted: async () => false,
          projectConfigStore: createTestProjectConfigStore(),
          sessionLogger: options.logger,
        },
        {
          scope: { kind: "workspace", workspaceId },
          requestId: "schedule-service-test",
        },
      );
    } finally {
      workspaceArchiveInProgress = false;
    }
  };
  return new ScheduleService({
    ...options,
    getAgentProfiles: options.getAgentProfiles ?? (() => []),
    createAgent:
      options.createAgent ??
      ((input) =>
        createAgentCommand(
          {
            agentManager: options.agentManager,
            agentStorage: options.agentStorage,
            logger: options.logger,
            providerSnapshotManager: options.providerSnapshotManager as ProviderSnapshotManager,
          },
          input,
        )),
    createDirectoryWorkspace: options.createDirectoryWorkspace ?? createDefaultWorkspace,
    createPaseoWorktreeWorkspace:
      options.createPaseoWorktreeWorkspace ??
      (async (input) => {
        const workspace = await createDefaultWorkspace(input);
        return {
          workspace,
          worktree: { branchName: "schedule-test", worktreePath: workspace.cwd },
          intent: { kind: "branch-off", baseBranch: "main", branchName: "schedule-test" },
          repoRoot: workspace.cwd,
          created: true,
        };
      }),
    archiveWorkspace: options.archiveWorkspace ?? archiveDefaultWorkspace,
    waitForResume: options.waitForResume ?? (async () => {}),
    willResume: options.willResume ?? (() => false),
    revealWorkspace:
      options.revealWorkspace ??
      (async (workspaceId) => {
        const workspace = workspaces.get(workspaceId);
        if (workspace) workspaces.set(workspaceId, { ...workspace, background: false });
      }),
  });
}

async function createRegistryBackedScheduleWorkspaceDeps(rootDir: string): Promise<{
  workspaceRegistry: FileBackedWorkspaceRegistry;
  createDirectoryWorkspace: ScheduleServiceOptions["createDirectoryWorkspace"];
  createArchiveWorkspace: (input: {
    agentManager: AgentManager;
    agentStorage: AgentStorage;
    logger?: ScheduleServiceOptions["logger"];
    // Archiving from the app confirms past warnings, such as a running agent.
    force?: boolean;
  }) => ScheduleServiceOptions["archiveWorkspace"];
  createRevealWorkspace: (agentManager: AgentManager) => ScheduleServiceOptions["revealWorkspace"];
}> {
  const workspaceRegistry = new FileBackedWorkspaceRegistry(
    join(rootDir, "projects", "workspaces.json"),
    createTestLogger(),
  );
  const projectRegistry = new FileBackedProjectRegistry(
    join(rootDir, "projects", "projects.json"),
    createTestLogger(),
  );
  await workspaceRegistry.initialize();
  await projectRegistry.initialize();
  const workspaceGitService = createNoopWorkspaceGitService();
  const workspaceProvisioning = createWorkspaceProvisioningService({
    unarchiveWorkspaceAgents: async () => {},
    projectRegistry,
    workspaceRegistry,
    workspaceGitService,
    isDirectory: async () => true,
  });
  return {
    workspaceRegistry,
    createDirectoryWorkspace: async (input) => {
      return workspaceProvisioning.createWorkspaceForDirectory(
        input.cwd,
        input.firstAgentContext.prompt,
        undefined,
        { background: input.background },
      );
    },
    createRevealWorkspace: (agentManager) => async (workspaceId) => {
      await setWorkspaceBackground({ workspaceRegistry, agentManager }, workspaceId, false);
    },
    createArchiveWorkspace:
      ({ agentManager, agentStorage, logger = createTestLogger(), force }) =>
      async (workspaceId) => {
        workspaceArchiveInProgress = true;
        try {
          await archiveByScope(
            {
              github: { invalidate: () => {} } as never,
              workspaceGitService,
              agentManager,
              agentStorage,
              findWorkspaceIdForCwd: async (cwd) =>
                resolveWorkspaceIdForPath(cwd, await workspaceRegistry.listAll()),
              listActiveWorkspaces: async () =>
                (await workspaceRegistry.listAll())
                  .filter((workspace) => !workspace.archivedAt)
                  .map((workspace) => ({
                    workspaceId: workspace.workspaceId,
                    cwd: workspace.cwd,
                    kind: workspace.kind,
                  })),
              archiveWorkspaceRecord: async (id) => {
                await workspaceRegistry.archive(id, new Date().toISOString());
              },
              emitWorkspaceUpdatesForWorkspaceIds: async () => {},
              markWorkspaceArchiving: () => {},
              clearWorkspaceArchiving: () => {},
              killTerminalsForWorkspace: async () => {},
              assertWorkspaceAutomationAllowed: async () => {},
              isCheckoutUntrusted: async () => false,
              sessionLogger: logger,
            },
            {
              scope: { kind: "workspace", workspaceId },
              requestId: "schedule-service-test",
              force,
            },
          );
        } finally {
          workspaceArchiveInProgress = false;
        }
      },
  };
}

function buildAgentRecord(params: {
  id: string;
  cwd: string;
  iso: string;
  archivedAt?: string | null;
}) {
  return {
    id: params.id,
    provider: "claude",
    cwd: params.cwd,
    createdAt: params.iso,
    updatedAt: params.iso,
    lastActivityAt: params.iso,
    lastUserMessageAt: null,
    title: params.id,
    labels: {},
    lastStatus: "closed" as const,
    lastModeId: "default",
    config: { modeId: "default" },
    runtimeInfo: null,
    features: [],
    persistence: null,
    requiresAttention: false,
    attentionReason: null,
    attentionTimestamp: null,
    internal: false,
    archivedAt: params.archivedAt ?? null,
  };
}

/** A turn that stays open while the test raises prompts, answers them and ends it. */
class PromptingScheduleSession implements AgentSession {
  readonly provider = "claude";
  readonly capabilities = SCHEDULE_TEST_CAPABILITIES;
  private readonly subscribers = new Set<(event: AgentStreamEvent) => void>();
  private readonly pending = new Map<string, AgentPermissionRequest>();
  private turnId: string | null = null;
  private turnCount = 0;
  /** Holds back what the manager reads after an answer, so a test can look in between. */
  modesReady: Promise<void> = Promise.resolve();
  /** Holds an interrupt open before it drops the prompt. */
  interruptReady: Promise<void> = Promise.resolve();

  constructor(
    readonly id: string,
    private readonly onTurnStarted: () => void,
  ) {}

  async run(): Promise<AgentRunResult> {
    throw new Error("Scheduled runs start turns through startTurn");
  }

  async startTurn(): Promise<{ turnId: string }> {
    const turnId = `${this.id}-turn-${++this.turnCount}`;
    this.turnId = turnId;
    setImmediate(() => {
      this.emit({ type: "turn_started", provider: this.provider, turnId });
      this.onTurnStarted();
    });
    return { turnId };
  }

  ask(id: string, title: string): void {
    const request: AgentPermissionRequest = {
      id,
      provider: this.provider,
      name: "Bash",
      kind: "tool",
      title,
    };
    this.pending.set(id, request);
    this.emit({
      type: "permission_requested",
      provider: this.provider,
      request,
      turnId: this.currentTurnId(),
    });
  }

  complete(text: string): void {
    const turnId = this.currentTurnId();
    this.emit({
      type: "timeline",
      provider: this.provider,
      turnId,
      item: { type: "assistant_message", text },
    });
    this.emit({ type: "turn_completed", provider: this.provider, turnId });
  }

  /** Replaces the background work the session reports running. */
  setBackgroundWork(...ids: string[]): void {
    this.emit({
      type: "background_work",
      provider: this.provider,
      items: ids.map((id) => ({ id, kind: "other", description: id })),
    });
  }

  async respondToPermission(requestId: string, response: AgentPermissionResponse): Promise<void> {
    this.pending.delete(requestId);
    this.emit({
      type: "permission_resolved",
      provider: this.provider,
      requestId,
      resolution: response,
      turnId: this.currentTurnId(),
    });
  }

  subscribe(callback: (event: AgentStreamEvent) => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  async *streamHistory(): AsyncGenerator<AgentStreamEvent> {}

  async getRuntimeInfo() {
    return { provider: this.provider, sessionId: this.id, model: null, modeId: null };
  }

  async getAvailableModes(): Promise<AgentMode[]> {
    await this.modesReady;
    return [];
  }

  async getCurrentMode(): Promise<string | null> {
    return null;
  }

  async setMode(): Promise<void> {}

  getPendingPermissions(): AgentPermissionRequest[] {
    return Array.from(this.pending.values());
  }

  describePersistence(): AgentPersistenceHandle {
    return { provider: this.provider, sessionId: this.id };
  }

  /** Like Codex, drops an open prompt without reporting it resolved. */
  async interrupt(): Promise<void> {
    await this.interruptReady;
    this.pending.clear();
    this.emit({
      type: "turn_canceled",
      provider: this.provider,
      reason: "interrupted",
      turnId: this.currentTurnId(),
    });
  }

  async close(): Promise<void> {}

  private currentTurnId(): string {
    if (!this.turnId) throw new Error(`${this.id} has no turn`);
    return this.turnId;
  }

  private emit(event: AgentStreamEvent): void {
    for (const subscriber of this.subscribers) subscriber(event);
  }
}

function waitForPendingReplacement(manager: AgentManager, agentId: string): Promise<true> {
  return vi.waitUntil(() => manager.getAgent(agentId)?.pendingTurnClaim === "replacement");
}

// Starting a run creates an agent, a workspace and a session. vi.waitFor's default 1 s is too short
// for that on a loaded windows-latest runner.
const RUN_START_TIMEOUT_MS = 10_000;

/** Hands out one prompting session per run, in the order the runs start. */
class PromptingScheduleClient implements AgentClient {
  readonly provider = "claude";
  readonly capabilities = SCHEDULE_TEST_CAPABILITIES;
  readonly started: PromptingScheduleSession[] = [];
  private sessionCount = 0;

  async createSession(): Promise<AgentSession> {
    const session: PromptingScheduleSession = new PromptingScheduleSession(
      `prompting-session-${++this.sessionCount}`,
      () => this.started.push(session),
    );
    return session;
  }

  async resumeSession(): Promise<AgentSession> {
    return this.createSession();
  }

  async fetchCatalog(): Promise<{ models: AgentModelDefinition[]; modes: AgentMode[] }> {
    return { models: [], modes: [] };
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async turn(index: number): Promise<PromptingScheduleSession> {
    return vi.waitFor(
      () => {
        const session = this.started[index];
        if (!session) throw new Error(`Run ${index + 1} has not started its turn`);
        return session;
      },
      { timeout: RUN_START_TIMEOUT_MS },
    );
  }
}

describe("ScheduleService", () => {
  let tempDir: string;
  let agentStorage: AgentStorage;
  let now: Date;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "schedule-service-test-"));
    await mkdir(join(tempDir, "agents"), { recursive: true });
    agentStorage = new AgentStorage(join(tempDir, "agents"), createTestLogger());
    await agentStorage.initialize();
    now = new Date("2026-01-01T00:00:00.000Z");
  });

  afterEach(async () => {
    // Drain pending background persists before deleting the dir to avoid
    // ENOTEMPTY races when AgentManager flushes a snapshot mid-cleanup.
    await agentStorage.flush();
    await rm(tempDir, { recursive: true, force: true });
  });

  test("ticks due schedules and records run history on disk", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async (schedule) => ({
        agentId: "00000000-0000-0000-0000-000000000001",
        output: `ran:${schedule.prompt}`,
      }),
    });

    const created = await service.create({
      prompt: "Review new PRs",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: tempDir,
        },
      },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs).toHaveLength(1);
    expect(inspected.runs[0]).toMatchObject({
      status: "succeeded",
      agentId: "00000000-0000-0000-0000-000000000001",
      output: "ran:Review new PRs",
    });
    expect(inspected.nextRunAt).toBe("2026-01-01T00:02:00.000Z");
  });

  test.each(["new-agent", "agent", "maxRuns: 1"] as const)(
    "dispatches a shared cron slot only once for %s after an earlier tick resumes",
    async (targetKind) => {
      const runner = new OverlappingTickRunner();
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        now: () => now,
        runner: (schedule) => runner.run(schedule),
      });
      const cadence = { type: "cron" as const, expression: "0 6 * * 1", timezone: "Europe/Prague" };
      await service.create({
        prompt: "block the first tick",
        cadence,
        target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      });
      // Give the later schedule a distinct creation time so file ordering cannot affect the race.
      now = new Date("2026-01-01T00:00:01.000Z");
      const agentId = "00000000-0000-0000-0000-000000000001";
      await agentStorage.upsert(
        buildAgentRecord({ id: agentId, cwd: tempDir, iso: now.toISOString() }),
      );
      const later = await service.create({
        prompt: "later due schedule",
        cadence,
        target:
          targetKind === "agent"
            ? { type: "agent", agentId }
            : { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
        maxRuns: targetKind === "maxRuns: 1" ? 1 : undefined,
      });
      now = new Date("2026-01-05T05:00:00.000Z");
      const delayedTick = service.tick();
      await runner.firstRunStarted;
      try {
        now = new Date("2026-01-05T05:00:01.000Z");
        await service.tick();
      } finally {
        runner.unblockFirstRun();
        await delayedTick;
      }
      const result = await service.inspect(later.id);
      expect.soft(runner.laterScheduleRuns).toBe(1);
      expect.soft(result.runs).toHaveLength(1);
      expect.soft(result.runs.map((run) => run.scheduledFor)).toEqual(["2026-01-05T05:00:00.000Z"]);
      expect(result.nextRunAt).toBe(
        targetKind === "maxRuns: 1" ? null : "2026-01-12T05:00:00.000Z",
      );
      expect(result.status).toBe(targetKind === "maxRuns: 1" ? "completed" : "active");
    },
  );

  test("advances the next scheduled slot past a run that crosses a cadence boundary", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        now = new Date("2026-01-01T00:02:00.000Z");
        return { agentId: null, output: "ok" };
      },
    });

    const created = await service.create({
      prompt: "long-running task",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    expect((await service.inspect(created.id)).nextRunAt).toBe("2026-01-01T00:03:00.000Z");
  });

  test("runs a sparse cron slot and the next due schedule on the same tick", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "done" }),
    });
    now = new Date("2030-03-31T23:58:00.000Z");
    const target = { type: "new-agent", config: { provider: "claude", cwd: tempDir } } as const;
    const sparse = await service.create({
      prompt: "Run when April 1 falls on Monday",
      cadence: { type: "cron", expression: "0 0 */31 4 1", timezone: "UTC" },
      target,
    });
    now = new Date("2030-03-31T23:59:00.000Z");
    const later = await service.create({
      prompt: "Run every day at midnight",
      cadence: { type: "cron", expression: "0 0 * * *", timezone: "UTC" },
      target,
    });

    now = new Date("2030-04-01T00:00:00.000Z");
    await service.tick();

    expect(await service.inspect(sparse.id)).toMatchObject({
      nextRunAt: "2041-04-01T00:00:00.000Z",
      runs: [{ status: "succeeded", scheduledFor: now.toISOString() }],
    });
    expect(await service.inspect(later.id)).toMatchObject({
      nextRunAt: "2030-04-02T00:00:00.000Z",
      runs: [{ status: "succeeded", scheduledFor: now.toISOString() }],
    });
  });

  test("runs the final allowed cron slot without requiring another occurrence", async () => {
    let dispatches = 0;
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        dispatches += 1;
        return { agentId: null, output: "done" };
      },
    });
    const created = await service.create({
      prompt: "Run once on January 5 when it is Monday",
      cadence: { type: "cron", expression: "0 6 5 1 1" },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    now = new Date("2026-01-05T06:00:00.000Z");
    await service.tick();
    const result = await service.inspect(created.id);
    expect(dispatches).toBe(1);
    expect(result.status).toBe("completed");
    expect(result.nextRunAt).toBeNull();
    expect(result.runs).toHaveLength(1);
    expect(result.runs[0].status).toBe("succeeded");
  });

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps firing future slots after an outcome could not be saved",
    async () => {
      const schedulesDir = join(tempDir, "schedules");
      let dispatches = 0;
      const failOutcomeWrite = async (): Promise<ScheduleExecutionResult> => {
        dispatches += 1;
        if (dispatches === 1) {
          await chmod(schedulesDir, 0o555);
        }
        return { agentId: null, output: "done" };
      };
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        now: () => now,
        runner: failOutcomeWrite,
      });
      const created = await service.create({
        prompt: "Check status each minute",
        runOnCreate: false,
        cadence: { type: "every", everyMs: 60_000 },
        target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      });
      now = new Date("2026-01-01T00:01:00.000Z");
      try {
        await expect(service.tick()).rejects.toThrow();
      } finally {
        await chmod(schedulesDir, 0o755);
      }
      expect((await service.inspect(created.id)).runs[0].status).toBe("running");
      now = new Date("2026-01-01T00:02:00.000Z");
      await service.tick();
      const result = await service.inspect(created.id);
      expect(dispatches).toBe(2);
      expect(result.runs.map((run) => run.scheduledFor)).toEqual([
        "2026-01-01T00:01:00.000Z",
        "2026-01-01T00:02:00.000Z",
      ]);
      expect(result.nextRunAt).toBe("2026-01-01T00:03:00.000Z");
    },
  );

  test.each([
    { maxRuns: 1, status: "completed", nextRunAt: null },
    { maxRuns: 2, status: "active", nextRunAt: "2026-01-19T06:00:00.000Z" },
    { maxRuns: null, status: "active", nextRunAt: "2026-01-19T06:00:00.000Z" },
    { maxRuns: 3, status: "active", nextRunAt: "2026-01-12T06:02:00.000Z", interval: true },
  ])("recovers an interrupted final slot ($maxRuns)", async ({ interval, ...expected }) => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "done" }),
    });
    const created = await service.create({
      prompt: "Run once",
      cadence: { type: "cron", expression: "0 6 5 1 1" },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    now = new Date("2026-01-05T06:00:00.000Z");
    const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
    await store.update(created.id, (schedule) => ({
      ...schedule,
      cadence: interval ? { type: "every", everyMs: 60_000 } : schedule.cadence,
      maxRuns: expected.maxRuns,
      nextRunAt: null,
      runs: [
        {
          id: "interrupted-final-slot",
          scheduledFor: now.toISOString(),
          startedAt: now.toISOString(),
          endedAt: null,
          status: "running",
          agentId: null,
          output: null,
          error: null,
        },
      ],
    }));
    // Restart after the following Monday's slot has also passed.
    now = new Date("2026-01-12T06:01:30.000Z");
    const restartedService = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "done" }),
    });
    await restartedService.start();
    try {
      const result = await restartedService.inspect(created.id);
      expect(result).toMatchObject(expected);
      expect(result.runs).toHaveLength(1);
      expect(result.runs[0].status).toBe("failed");
    } finally {
      await restartedService.stop();
    }
  });

  test.each([2, null])(
    "keeps a next slot when the final run's limit changes to %s",
    async (maxRuns) => {
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        now: () => now,
        runner: async (schedule) => {
          await service.update({ id: schedule.id, maxRuns });
          return { agentId: null, output: "done" };
        },
      });
      const created = await service.create({
        prompt: "Allow more runs during execution",
        runOnCreate: false,
        cadence: { type: "every", everyMs: 60_000 },
        target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
        maxRuns: 1,
      });
      now = new Date("2026-01-01T00:01:30.000Z");
      await service.tick();
      const result = await service.inspect(created.id);
      expect(result.status).toBe("active");
      expect(result.nextRunAt).toBe("2026-01-01T00:02:00.000Z");
      expect(result.runs).toHaveLength(1);
    },
  );

  test("pause and resume update persisted schedule state", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({
        agentId: null,
        output: "ok",
      }),
    });

    const created = await service.create({
      prompt: "Check status",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: tempDir,
        },
      },
    });

    const paused = await service.pause(created.id);
    expect(paused.status).toBe("paused");
    expect(paused.nextRunAt).toBeNull();

    now = new Date("2026-01-01T00:03:00.000Z");
    const resumed = await service.resume(created.id);
    expect(resumed.status).toBe("active");
    expect(resumed.nextRunAt).toBe("2026-01-01T00:04:00.000Z");
  });

  test("lists and stops an active heartbeat while the agent is idle", async () => {
    const logger = createTestLogger();
    const manager = new AgentManager({
      logger,
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const agent = await manager.createAgent({ provider: "claude", cwd: tempDir }, undefined, {
      workspaceId: undefined,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger,
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });
    const input = {
      prompt: "Private heartbeat instruction",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agent.id },
    } as const;
    const created = await service.create(input);

    expect(
      deriveAgentStateBucket({
        status: "idle",
        backgroundWork: manager.getAgentBackgroundWorkSummary(agent.id),
      }),
    ).toBe("done");
    const items = manager.listAgentBackgroundWork(agent.id);
    expect(items).toEqual([
      expect.objectContaining({
        kind: "heartbeat",
        description: null,
        canStop: true,
        startedAt: created.createdAt,
      }),
    ]);
    expect(JSON.stringify(items)).not.toContain(created.prompt);
    await service.update({ id: created.id, name: "Status check" });
    expect(manager.listAgentBackgroundWork(agent.id)).toEqual([
      expect.objectContaining({ description: "Status check", startedAt: created.createdAt }),
    ]);
    const replacement = await service.createOrReplace({ ...input, name: "Status check" });
    expect(replacement.id).toBe(created.id);
    expect(manager.listAgentBackgroundWork(agent.id)).toHaveLength(1);
    await service.pause(created.id);
    expect(manager.listAgentBackgroundWork(agent.id)).toEqual([]);
    await service.resume(created.id);
    const [firstResume] = manager.listAgentBackgroundWork(agent.id);
    const pausing = service.pause(created.id);
    const resuming = service.resume(created.id);
    const staleStop = expect(
      manager.stopAgentBackgroundWork({
        agentId: agent.id,
        itemId: firstResume.id,
        stopToken: firstResume.stopToken!,
        canManageAutomation: true,
      }),
    ).rejects.toThrow("Background work is no longer available to stop");
    await Promise.all([pausing, resuming, staleStop]);
    const [resumed] = manager.listAgentBackgroundWork(agent.id);
    await manager.stopAgentBackgroundWork({
      agentId: agent.id,
      itemId: resumed.id,
      stopToken: resumed.stopToken!,
      canManageAutomation: true,
    });
    await expect(service.inspect(created.id)).rejects.toThrow(`Schedule not found: ${created.id}`);
    expect(manager.listAgentBackgroundWork(agent.id)).toEqual([]);

    const deleted = await service.createOrReplace({ ...input, name: "Another check" });
    expect(manager.listAgentBackgroundWork(agent.id)).toHaveLength(1);
    await service.delete(deleted.id);
    expect(manager.listAgentBackgroundWork(agent.id)).toEqual([]);
  });

  test("removes heartbeats when they expire or finish their last run", async () => {
    const logger = createTestLogger();
    const manager = new AgentManager({ logger, clients: createTestAgentClients() });
    const agent = await manager.createAgent({ provider: "claude", cwd: tempDir }, undefined, {
      workspaceId: undefined,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger,
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: agent.id, output: "done" }),
    });
    const input = {
      prompt: "Check",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agent.id },
    } as const;
    const expiring = await service.create({
      ...input,
      expiresAt: "2026-01-01T00:00:30.000Z",
      runOnCreate: false,
    });
    const finite = await service.create({ ...input, maxRuns: 1 });
    expect(manager.listAgentBackgroundWork(agent.id)).toHaveLength(2);

    now = new Date("2026-01-01T00:00:30.000Z");
    await service.tick();

    expect(await service.inspect(expiring.id)).toMatchObject({ status: "completed", runs: [] });
    expect(await service.inspect(finite.id)).toMatchObject({
      status: "completed",
      runs: [{ status: "succeeded" }],
    });
    expect(manager.listAgentBackgroundWork(agent.id)).toEqual([]);
  });

  test("an agent's heartbeat count follows create, pause, resume, delete and expiry, and never makes it wait", async () => {
    const logger = createTestLogger();
    const manager = new AgentManager({ logger, clients: createTestAgentClients() });
    const agent = await manager.createAgent({ provider: "claude", cwd: tempDir }, undefined, {
      workspaceId: undefined,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger,
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: agent.id, output: "done" }),
    });
    const heartbeatCount = () => manager.getAgentBackgroundWorkSummary(agent.id)?.heartbeatCount;
    const input = {
      prompt: "Check",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agent.id },
      runOnCreate: false,
    } as const;

    const kept = await service.create(input);
    const expiring = await service.create({ ...input, expiresAt: "2026-01-01T00:00:30.000Z" });
    expect(heartbeatCount()).toBe(2);
    expect(manager.getAgentWaitingOn(agent.id)).toBe(0);
    expect(
      deriveAgentStateBucket({
        status: "idle",
        backgroundWork: manager.getAgentBackgroundWorkSummary(agent.id),
        waitingOn: manager.getAgentWaitingOn(agent.id),
      }),
    ).toBe("done");

    await service.pause(kept.id);
    expect(heartbeatCount()).toBe(1);
    await service.resume(kept.id);
    expect(heartbeatCount()).toBe(2);

    now = new Date("2026-01-01T00:00:30.000Z");
    await service.tick();
    expect(await service.inspect(expiring.id)).toMatchObject({ status: "completed" });
    expect(heartbeatCount()).toBe(1);

    await service.delete(kept.id);
    expect(heartbeatCount()).toBeUndefined();
  });

  test("lets an already launched heartbeat turn finish after Stop deletes its schedule", async () => {
    const logger = createTestLogger();
    const manager = new AgentManager({ logger, clients: createTestAgentClients() });
    const agent = await manager.createAgent({ provider: "claude", cwd: tempDir }, undefined, {
      workspaceId: undefined,
    });
    const runner = new OverlappingTickRunner();
    const service = createScheduleService({
      paseoHome: tempDir,
      logger,
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: (schedule) => runner.run(schedule),
    });
    const created = await service.create({
      prompt: "block the first tick",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agent.id },
    });
    const tick = service.tick();
    await runner.firstRunStarted;
    try {
      const [item] = manager.listAgentBackgroundWork(agent.id);
      await manager.stopAgentBackgroundWork({
        agentId: agent.id,
        itemId: item.id,
        stopToken: item.stopToken!,
        canManageAutomation: true,
      });
    } finally {
      runner.unblockFirstRun();
      await tick;
    }
    await expect(service.inspect(created.id)).rejects.toThrow(`Schedule not found: ${created.id}`);
    expect(manager.listAgentBackgroundWork(agent.id)).toEqual([]);
  });

  test("completes schedules when max runs is reached", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({
        agentId: null,
        output: "done",
      }),
    });

    const created = await service.create({
      prompt: "One shot",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("completed");
    expect(inspected.nextRunAt).toBeNull();
  });

  test("executes new-agent schedules through AgentManager with real fake clients", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const created = await service.create({
      prompt: "Respond with exactly hello",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs).toHaveLength(1);
    expect(inspected.runs[0]?.status).toBe("succeeded");
    expect(inspected.runs[0]?.agentId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  describe("following an agent profile", () => {
    const REVIEWER: AgentProfile = {
      id: "p1",
      name: "reviewer",
      provider: "claude",
      model: "model-1",
      modeId: "auto",
      thinkingOptionId: "medium",
      systemPrompt: "Be brief.",
    };

    function setup(initial: AgentProfile[]) {
      let profiles = initial;
      const createAgent = vi.fn<ScheduleServiceOptions["createAgent"]>(async () => {
        throw new Error("stop after the agent config is known");
      });
      const createDirectoryWorkspace = vi.fn<ScheduleServiceOptions["createDirectoryWorkspace"]>(
        async (input) => ({ workspaceId: "ws", cwd: input.cwd }) as PersistedWorkspaceRecord,
      );
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        now: () => now,
        getAgentProfiles: () => profiles,
        createAgent,
        createDirectoryWorkspace,
        archiveWorkspace: async () => {},
      });
      const target = {
        type: "new-agent" as const,
        config: { provider: "claude", profileId: "p1", cwd: tempDir },
      };
      return {
        service,
        createAgent,
        createDirectoryWorkspace,
        target,
        runNext: async () => {
          now = new Date(now.getTime() + 60_000);
          await service.tick();
        },
        setProfiles: (next: AgentProfile[]) => {
          profiles = next;
        },
        create: () => service.create({ prompt: "Review", cadence: EVERY_MINUTE, target }),
        lastConfig: () => {
          const input = createAgent.mock.lastCall?.[0];
          return input?.kind === "mcp" ? input.config : undefined;
        },
      };
    }

    const configOf = (schedule: StoredSchedule) =>
      schedule.target.type === "new-agent" ? schedule.target.config : null;

    test("each run uses what the profile holds then", async () => {
      const { service, create, lastConfig, runNext, setProfiles } = setup([REVIEWER]);
      const { id } = await create();
      await runNext();
      expect(lastConfig()).toMatchObject({
        provider: "claude",
        model: "model-1",
        modeId: "auto",
        thinkingOptionId: "medium",
        systemPrompt: "Be brief.",
      });

      setProfiles([{ id: "p1", name: "reviewer", provider: "codex", model: "model-2" }]);
      expect(configOf(await service.inspect(id))).toMatchObject({
        provider: "codex",
        model: "model-2",
      });
      await runNext();
      expect(lastConfig()).toMatchObject({ provider: "codex", model: "model-2" });
      // Values the profile no longer sets don't linger from the schedule's copy.
      expect(lastConfig()?.modeId).toBeUndefined();
      expect(lastConfig()?.thinkingOptionId).toBeUndefined();
      expect(lastConfig()?.systemPrompt).toBeUndefined();
    });

    test("a deleted profile fails the run before anything is created and keeps the schedule", async () => {
      const { service, create, createAgent, createDirectoryWorkspace, runNext, setProfiles } =
        setup([REVIEWER]);
      const { id } = await create();
      setProfiles([]);
      await runNext();

      const schedule = await service.inspect(id);
      expect(schedule.status).toBe("active");
      expect(schedule.runs.at(-1)).toMatchObject({
        status: "failed",
        error: expect.stringContaining("Agent profile p1 no longer exists"),
        attention: { reason: "failed" },
      });
      expect(createAgent).not.toHaveBeenCalled();
      expect(createDirectoryWorkspace).not.toHaveBeenCalled();
      expect(configOf(schedule)?.model).toBe("model-1");
    });

    test("create and update refuse an unknown profile", async () => {
      const { service, create, setProfiles } = setup([REVIEWER]);
      const { id } = await create();
      await expect(service.update({ id, newAgentConfig: { profileId: "nope" } })).rejects.toThrow(
        "Agent profile nope no longer exists",
      );
      setProfiles([]);
      await expect(create()).rejects.toThrow("Agent profile p1 no longer exists");
    });

    test("sending back the shown values keeps following; a different one stops", async () => {
      const { service, create, setProfiles } = setup([REVIEWER]);
      const { id } = await create();
      setProfiles([{ ...REVIEWER, model: "model-2" }]);
      const kept = await service.update({
        id,
        newAgentConfig: { provider: "claude", model: "model-2", modeId: "auto", cwd: tempDir },
      });
      expect(configOf(kept)?.profileId).toBe("p1");

      const left = await service.update({ id, newAgentConfig: { model: "model-9" } });
      expect(configOf(left)).toMatchObject({ model: "model-9", modeId: "auto" });
      expect(configOf(left)?.profileId).toBeUndefined();
    });

    test("an older form's defaults for what the profile leaves open keep following", async () => {
      const { service, create, lastConfig, runNext } = setup([
        { id: "p1", name: "reviewer", provider: "claude", model: "model-1" },
      ]);
      const { id } = await create();
      const saved = await service.update({
        id,
        prompt: "Review again",
        newAgentConfig: {
          provider: "claude",
          model: "model-1",
          modeId: "default",
          thinkingOptionId: "low",
        },
      });
      expect(configOf(saved)?.profileId).toBe("p1");
      await runNext();
      expect(lastConfig()?.modeId).toBeUndefined();

      const chosen = await service.update({ id, newAgentConfig: { modeId: "plan" } });
      expect(configOf(chosen)).toMatchObject({ model: "model-1", modeId: "plan" });
      expect(configOf(chosen)?.profileId).toBeUndefined();
    });

    test("leaving for another provider drops the profile's prompt, options, mode and thinking", async () => {
      const { service, create } = setup([{ ...REVIEWER, options: { allowedTools: ["Bash"] } }]);
      const { id } = await create();
      const left = await service.update({
        id,
        newAgentConfig: { profileId: null, provider: "codex", model: "model-9" },
      });
      expect(configOf(left)).toEqual({ provider: "codex", model: "model-9", cwd: tempDir });
    });

    test("null stops following and keeps the profile's current values", async () => {
      const { service, create, setProfiles } = setup([REVIEWER]);
      const { id } = await create();
      setProfiles([{ ...REVIEWER, model: "model-2" }]);
      await service.update({ id, newAgentConfig: { profileId: null } });
      setProfiles([{ ...REVIEWER, model: "model-3" }]);
      const config = configOf(await service.inspect(id));
      expect(config?.profileId).toBeUndefined();
      expect(config?.model).toBe("model-2");
    });

    test("re-registering after the profile changed refreshes the same schedule", async () => {
      const { service, target, setProfiles } = setup([REVIEWER]);
      const input = { name: "babysit", prompt: "Review", cadence: EVERY_MINUTE, target };
      const first = await service.createOrReplace(input);
      setProfiles([{ ...REVIEWER, model: "model-2" }]);
      const second = await service.createOrReplace(input);
      expect(second.id).toBe(first.id);
      expect(await service.list()).toHaveLength(1);
    });
  });

  test("delivers agent-target schedules through the steer-or-interrupt path", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const agent = await manager.createAgent({ provider: "claude", cwd: tempDir }, undefined, {
      workspaceId: undefined,
    });
    const steerOrReplace = vi.spyOn(manager, "steerOrReplaceActiveTurn");
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });
    await service.start();
    onTestFinished(() => service.stop());
    const schedule = await service.create({
      prompt: "Check scheduled work",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agent.id },
    });

    await service.runOnce(schedule.id);

    expect(steerOrReplace).toHaveBeenCalledTimes(1);
    expect(steerOrReplace.mock.calls[0]).toEqual([
      agent.id,
      expect.stringContaining(`Schedule fired (id=${schedule.id}, run=`),
      { origin: { kind: "system" } },
      expect.any(ForegroundPromptStart),
    ]);
  });

  test("titles scheduled new agents from the schedule prompt", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const created = await service.create({
      prompt: "Audit flaky checkout flow\n\nReport only blockers.",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    const agentId = inspected.runs[0]?.agentId;
    expect(agentId).toMatch(/^[0-9a-f-]{36}$/);
    const storedAgent = await agentStorage.get(agentId!);
    expect(storedAgent?.title).toBe("Audit flaky checkout flow");
  });

  test("new-agent schedule records create no workspace until run time", async () => {
    const { workspaceRegistry, createDirectoryWorkspace: createScheduleDirectoryWorkspace } =
      await createRegistryBackedScheduleWorkspaceDeps(tempDir);
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "server-owned workspace happens at run time",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      runOnCreate: false,
    });

    expect(created.target.config).toMatchObject({
      provider: "claude",
      model: "test-model",
      cwd: tempDir,
    });
    expect(await workspaceRegistry.listAll()).toEqual([]);
  });

  test("archiveOnFinish=false local runs create one active workspace per run", async () => {
    const {
      workspaceRegistry,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      createArchiveWorkspace,
    } = await createRegistryBackedScheduleWorkspaceDeps(tempDir);
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      archiveWorkspace: createArchiveWorkspace({
        agentManager: manager,
        agentStorage,
      }),
      now: () => now,
    });

    const created = await service.create({
      prompt: "repeat in separate workspaces",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
          archiveOnFinish: false,
          isolation: "local",
        },
      },
      maxRuns: 2,
    });

    await service.tick();
    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs).toHaveLength(2);
    const firstAgent = await agentStorage.get(inspected.runs[0]!.agentId!);
    const secondAgent = await agentStorage.get(inspected.runs[1]!.agentId!);
    expect(firstAgent?.workspaceId).toMatch(/^wks_/);
    expect(secondAgent?.workspaceId).toMatch(/^wks_/);
    expect(firstAgent?.workspaceId).not.toBe(secondAgent?.workspaceId);
    expect(firstAgent?.archivedAt ?? null).toBeNull();
    expect(secondAgent?.archivedAt ?? null).toBeNull();
    expect(await workspaceRegistry.listAll()).toEqual([
      expect.objectContaining({
        workspaceId: firstAgent?.workspaceId,
        cwd: tempDir,
        archivedAt: null,
      }),
      expect.objectContaining({
        workspaceId: secondAgent?.workspaceId,
        cwd: tempDir,
        archivedAt: null,
      }),
    ]);
  });

  test("archiveOnFinish=true archives the run workspace through workspace archive", async () => {
    const {
      workspaceRegistry,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      createArchiveWorkspace,
    } = await createRegistryBackedScheduleWorkspaceDeps(tempDir);
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const archiveAgent = manager.archiveAgent.bind(manager);
    manager.archiveAgent = async (agentId) => {
      if (!workspaceArchiveInProgress) {
        throw new Error("scheduled runs must archive workspaces, not agents directly");
      }
      return archiveAgent(agentId);
    };
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      archiveWorkspace: createArchiveWorkspace({
        agentManager: manager,
        agentStorage,
      }),
      now: () => now,
    });

    const created = await service.create({
      prompt: "archive the run workspace",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
          isolation: "local",
        },
      },
      maxRuns: 1,
    });

    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs[0]?.status).toBe("succeeded");
    const agentId = inspected.runs[0]?.agentId;
    expect(agentId).toMatch(/^[0-9a-f-]{36}$/);
    const storedAgent = await agentStorage.get(agentId!);
    expect(storedAgent?.workspaceId).toMatch(/^wks_/);
    expect(storedAgent?.archivedAt).toEqual(expect.any(String));
    expect(await workspaceRegistry.get(storedAgent!.workspaceId!)).toEqual(
      expect.objectContaining({
        workspaceId: storedAgent?.workspaceId,
        archivedAt: expect.any(String),
      }),
    );
  });

  test("a run a plugin flags as needing you keeps its workspace until you resolve it", async () => {
    const {
      workspaceRegistry,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      createArchiveWorkspace,
    } = await createRegistryBackedScheduleWorkspaceDeps(tempDir);
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const hookInputs: ScheduleRunFinishInput[] = [];
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      archiveWorkspace: createArchiveWorkspace({ agentManager: manager, agentStorage }),
      resolveRunAttention: async (input) => {
        hookInputs.push(input);
        return { reason: "plugin", message: "1 open ask" };
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "leave an ask",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", model: "test-model", cwd: tempDir, isolation: "local" },
      },
      maxRuns: 1,
    });
    await service.tick();

    const inspected = await service.inspect(created.id);
    const run = inspected.runs[0]!;
    expect(run.status).toBe("succeeded");
    expect(run.attention).toEqual({ reason: "plugin", message: "1 open ask", resolvedAt: null });
    expect(hookInputs).toEqual([
      expect.objectContaining({ runId: run.id, agentId: run.agentId, attention: null }),
    ]);
    const storedAgent = await agentStorage.get(run.agentId!);
    expect(storedAgent?.archivedAt ?? null).toBeNull();
    expect((await workspaceRegistry.get(run.workspaceId!))?.archivedAt ?? null).toBeNull();

    const resolved = await service.resolveRunAttention({ scheduleId: created.id, runId: run.id });
    expect(resolved.runs[0]?.attention).toEqual({
      reason: "plugin",
      message: "1 open ask",
      resolvedAt: now.toISOString(),
    });
  });

  test("archiving a kept run workspace resolves its attention", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      resolveRunAttention: async () => ({ reason: "plugin", message: null }),
      now: () => now,
    });
    const created = await service.create({
      prompt: "leave an ask",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    await service.tick();
    const run = (await service.inspect(created.id)).runs[0]!;
    expect(run.attention?.resolvedAt).toBeNull();

    await service.resolveRunsForWorkspace(run.workspaceId!);

    expect((await service.inspect(created.id)).runs[0]?.attention?.resolvedAt).toBe(
      now.toISOString(),
    );
  });

  describe("sidebar visibility", () => {
    async function createVisibilitySchedule(
      options: {
        archiveOnFinish?: boolean;
        attention?: ScheduleRunAttentionInput | null;
      } = {},
    ) {
      const {
        workspaceRegistry,
        createDirectoryWorkspace,
        createArchiveWorkspace,
        createRevealWorkspace,
      } = await createRegistryBackedScheduleWorkspaceDeps(tempDir);
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: createTestAgentClients(),
        registry: agentStorage,
      });
      const backgroundAtFinish: Array<boolean | undefined> = [];
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        createDirectoryWorkspace,
        archiveWorkspace: createArchiveWorkspace({ agentManager: manager, agentStorage }),
        revealWorkspace: createRevealWorkspace(manager),
        resolveRunAttention: async (input) => {
          backgroundAtFinish.push((await workspaceRegistry.get(input.workspaceId!))?.background);
          return options.attention ?? null;
        },
        now: () => now,
      });
      const created = await service.create({
        prompt: "check on things",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: {
            provider: "claude",
            model: "test-model",
            cwd: tempDir,
            isolation: "local",
            archiveOnFinish: options.archiveOnFinish,
          },
        },
        maxRuns: 1,
      });
      await service.tick();
      const run = (await service.inspect(created.id)).runs[0]!;
      const workspace = await workspaceRegistry.get(run.workspaceId!);
      return { run, workspace, backgroundAtFinish };
    }

    test("a run that needs nothing stays hidden until it is archived", async () => {
      const { run, workspace, backgroundAtFinish } = await createVisibilitySchedule();

      expect(run.status).toBe("succeeded");
      expect(backgroundAtFinish).toEqual([true]);
      expect(workspace).toMatchObject({ background: true, archivedAt: expect.any(String) });
    });

    test("a run that needs you shows up in the sidebar when it ends", async () => {
      const { run, workspace, backgroundAtFinish } = await createVisibilitySchedule({
        attention: { reason: "plugin", message: "1 open ask" },
      });

      expect(run.attention?.reason).toBe("plugin");
      expect(backgroundAtFinish).toEqual([true]);
      expect(workspace).toMatchObject({ background: false, archivedAt: null });
      expect((await agentStorage.get(run.agentId!))?.background ?? false).toBe(false);
    });

    test("a run kept with archiveOnFinish=false is visible from the start", async () => {
      const { workspace, backgroundAtFinish } = await createVisibilitySchedule({
        archiveOnFinish: false,
      });

      expect(backgroundAtFinish).toEqual([false]);
      expect(workspace).toMatchObject({ background: false, archivedAt: null });
    });

    test("a run whose archive fails shows up instead of lingering hidden", async () => {
      const revealed: string[] = [];
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({
          logger: createTestLogger(),
          clients: createTestAgentClients(),
          registry: agentStorage,
        }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        archiveWorkspace: async () => {
          throw new Error("archive failed");
        },
        revealWorkspace: async (workspaceId) => {
          revealed.push(workspaceId);
        },
        now: () => now,
      });
      const created = await service.create({
        prompt: "check on things",
        cadence: { type: "every", everyMs: 60_000 },
        target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
        maxRuns: 1,
      });
      await service.tick();

      const run = (await service.inspect(created.id)).runs[0]!;
      expect(run.status).toBe("succeeded");
      expect(revealed).toEqual([run.workspaceId]);
    });

    test("worktree runs create a background worktree", async () => {
      const inputs: Array<{ background: boolean }> = [];
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: createTestAgentClients(),
        registry: agentStorage,
      });
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        createPaseoWorktreeWorkspace: async (input) => {
          inputs.push({ background: input.background });
          const timestamp = new Date().toISOString();
          const workspace: PersistedWorkspaceRecord = {
            workspaceId: "wks_schedule_worktree",
            projectId: "test-project",
            cwd: input.cwd,
            kind: "worktree",
            displayName: "test-project",
            title: null,
            branch: "schedule-test",
            baseBranch: "main",
            createdAt: timestamp,
            updatedAt: timestamp,
            archivedAt: null,
            background: input.background,
          };
          return {
            workspace,
            worktree: { branchName: "schedule-test", worktreePath: input.cwd },
            intent: { kind: "branch-off", baseBranch: "main", branchName: "schedule-test" },
            repoRoot: input.cwd,
            created: true,
          };
        },
        archiveWorkspace: async () => {},
        now: () => now,
      });
      await service.create({
        prompt: "check CI",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: { provider: "claude", model: "test-model", cwd: tempDir, isolation: "worktree" },
        },
        maxRuns: 1,
      });
      await service.tick();

      expect(inputs).toEqual([{ background: true }]);
    });
  });

  describe("a run that stops on a permission prompt", () => {
    const ALLOW: AgentPermissionResponse = { behavior: "allow" };

    async function createPromptingSchedule(
      options: {
        maxRuns?: number;
        resolveRunAttention?: ScheduleServiceOptions["resolveRunAttention"];
        createDirectoryWorkspace?: ScheduleServiceOptions["createDirectoryWorkspace"];
      } = {},
    ) {
      const client = new PromptingScheduleClient();
      const revealed: string[] = [];
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: { claude: client },
        registry: agentStorage,
      });
      const archived: string[] = [];
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        resolveRunAttention: options.resolveRunAttention,
        createDirectoryWorkspace: options.createDirectoryWorkspace,
        archiveWorkspace: async (workspaceId) => {
          archived.push(workspaceId);
        },
        revealWorkspace: async (workspaceId) => {
          revealed.push(workspaceId);
        },
        now: () => now,
      });
      // runOnce waits until the service is dispatching.
      await service.start();
      onTestFinished(() => service.stop());
      const { id } = await service.create({
        prompt: "ask for permission",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: { provider: "claude", model: "test-model", cwd: tempDir },
        },
        maxRuns: options.maxRuns,
      });
      const runs = async () => (await service.inspect(id)).runs;
      /** Starts the due run and returns once it waits on its first prompt. */
      const startBlockedRun = async (index: number) => {
        const tick = service.tick();
        const session = await client.turn(index);
        session.ask(`perm-${index}`, `Prompt ${index}`);
        await tick;
        const run = (await runs())[index]!;
        return { session, runId: run.id, agentId: run.agentId!, workspaceId: run.workspaceId! };
      };
      const waitForRun = (index: number, expected: object) =>
        vi.waitFor(async () => expect((await runs())[index]).toMatchObject(expected), {
          timeout: RUN_START_TIMEOUT_MS,
        });
      const waitForRevealed = (workspaceIds: string[]) =>
        vi.waitFor(() => expect(revealed).toEqual(workspaceIds), { timeout: RUN_START_TIMEOUT_MS });
      return {
        client,
        manager,
        service,
        id,
        archived,
        revealed,
        runs,
        startBlockedRun,
        waitForRun,
        waitForRevealed,
      };
    }

    test("needs you and stays running until its turn ends, then is archived", async () => {
      const finishInputs: ScheduleRunFinishInput[] = [];
      const t = await createPromptingSchedule({
        resolveRunAttention: async (input) => {
          finishInputs.push(input);
          return input.attention;
        },
      });
      const run = await t.startBlockedRun(0);

      expect((await t.runs())[0]).toMatchObject({
        status: "running",
        endedAt: null,
        output: null,
        attention: {
          reason: "permission",
          message: "Waiting for permission: Prompt 0",
          resolvedAt: null,
        },
      });
      expect(finishInputs).toEqual([]);
      expect(t.archived).toEqual([]);

      now = new Date("2026-01-01T00:00:20.000Z");
      await t.manager.respondToPermission(run.agentId, "perm-0", ALLOW);
      await t.waitForRun(0, {
        status: "running",
        attention: { reason: "permission", resolvedAt: "2026-01-01T00:00:20.000Z" },
      });

      now = new Date("2026-01-01T00:00:40.000Z");
      run.session.complete("all done");
      await t.waitForRun(0, {
        status: "succeeded",
        endedAt: "2026-01-01T00:00:40.000Z",
        output: "all done",
        attention: null,
      });
      expect(finishInputs).toEqual([
        expect.objectContaining({ runId: run.runId, agentId: run.agentId, attention: null }),
      ]);
      expect(t.archived).toEqual([run.workspaceId]);
    });

    test("shows its workspace while it waits, once, and keeps it shown after the answer", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);

      await t.waitForRevealed([run.workspaceId]);
      await t.manager.respondToPermission(run.agentId, "perm-0", ALLOW);
      run.session.complete("all done");
      await t.waitForRun(0, { status: "succeeded", attention: null });
      expect(t.revealed).toEqual([run.workspaceId]);
    });

    test("shows a hidden run's workspace when you message its agent", async () => {
      const t = await createPromptingSchedule();
      const tick = t.service.tick();
      const session = await t.client.turn(0);
      await t.waitForRun(0, { agentId: expect.any(String) });
      const run = (await t.runs())[0]!;
      expect(t.revealed).toEqual([]);

      await startAgentRun(t.manager, run.agentId!, "also check the docs", createTestLogger(), {
        activeTurnBehavior: "steer",
        runOptions: { origin: { kind: "human" } },
      });
      await t.waitForRevealed([run.workspaceId!]);
      session.complete("done");
      await tick;
      await t.waitForRun(0, { status: "failed" });
      // You took the run over, so it isn't archived from under you.
      expect(t.archived).toEqual([]);
    });

    test("doesn't block later runs until it is answered, then does until its turn ends", async () => {
      const t = await createPromptingSchedule();
      const first = await t.startBlockedRun(0);

      now = new Date("2026-01-01T00:01:00.000Z");
      const second = await t.startBlockedRun(1);
      expect(await t.runs()).toHaveLength(2);

      await t.manager.respondToPermission(first.agentId, "perm-0", ALLOW);
      now = new Date("2026-01-01T00:02:00.000Z");
      await t.service.tick();
      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");
      expect(await t.runs()).toHaveLength(2);

      first.session.complete("first done");
      await t.waitForRun(0, { status: "succeeded", output: "first done" });
      await t.waitForRun(1, { status: "running" });

      now = new Date("2026-01-01T00:03:00.000Z");
      await t.startBlockedRun(2);
      expect(await t.runs()).toMatchObject([
        { status: "succeeded" },
        { id: second.runId, status: "running" },
        { status: "running" },
      ]);
    });

    test("an old run that ends doesn't let a third run start beside a newer one", async () => {
      const t = await createPromptingSchedule();
      const first = await t.startBlockedRun(0);

      now = new Date("2026-01-01T00:01:00.000Z");
      const secondTick = t.service.tick();
      const second = await t.client.turn(1);
      await t.manager.respondToPermission(first.agentId, "perm-0", ALLOW);
      first.session.complete("first done");
      await t.waitForRun(0, { status: "succeeded" });

      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");

      second.complete("second done");
      await secondTick;
      await t.waitForRun(1, { status: "succeeded", output: "second done" });
    });

    test("a newer run that ends doesn't let a third run start beside an answered one", async () => {
      const t = await createPromptingSchedule();
      const first = await t.startBlockedRun(0);

      now = new Date("2026-01-01T00:01:00.000Z");
      const secondTick = t.service.tick();
      const second = await t.client.turn(1);
      await t.manager.respondToPermission(first.agentId, "perm-0", ALLOW);
      second.complete("second done");
      await secondTick;

      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");

      first.session.complete("first done");
      await t.waitForRun(0, { status: "succeeded", output: "first done" });
    });

    test("needs you again for each prompt, and shows the one still open", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);
      run.session.ask("perm-parallel", "Parallel prompt");
      await t.manager.respondToPermission(run.agentId, "perm-0", ALLOW);
      await t.waitForRun(0, {
        attention: { message: "Waiting for permission: Parallel prompt", resolvedAt: null },
      });

      await t.manager.respondToPermission(run.agentId, "perm-parallel", ALLOW);
      await t.waitForRun(0, { attention: { resolvedAt: now.toISOString() } });
      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");

      run.session.ask("perm-later", "Later prompt");
      await t.waitForRun(0, {
        status: "running",
        attention: { message: "Waiting for permission: Later prompt", resolvedAt: null },
      });

      now = new Date("2026-01-01T00:01:00.000Z");
      await t.startBlockedRun(1);
      expect(await t.runs()).toHaveLength(2);
    });

    test("keeps running after a denied prompt until its turn ends", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);

      await t.manager.respondToPermission(run.agentId, "perm-0", { behavior: "deny" });
      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");

      run.session.complete("worked around it");
      await t.waitForRun(0, {
        status: "succeeded",
        output: "worked around it",
        attention: null,
      });
    });

    test("fails without needing you when its workspace is archived while it waits", async () => {
      const { createDirectoryWorkspace, createArchiveWorkspace } =
        await createRegistryBackedScheduleWorkspaceDeps(tempDir);
      const t = await createPromptingSchedule({ createDirectoryWorkspace });
      const run = await t.startBlockedRun(0);

      await createArchiveWorkspace({
        agentManager: t.manager,
        agentStorage,
        force: true,
      })(run.workspaceId);

      await t.waitForRun(0, {
        status: "failed",
        error: "Archived before the scheduled run finished",
        attention: null,
      });
      now = new Date("2026-01-01T00:01:00.000Z");
      await t.startBlockedRun(1);
      expect(await t.runs()).toHaveLength(2);
    });

    test("fails like any canceled run when only its agent is archived while it waits", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);

      await archiveAgentCommand(
        { agentManager: t.manager, agentStorage, logger: createTestLogger() },
        run.agentId,
      );

      await t.waitForRun(0, { status: "failed", attention: { reason: "failed" } });
      expect(t.archived).toEqual([]);
      now = new Date("2026-01-01T00:01:00.000Z");
      await t.startBlockedRun(1);
      expect(await t.runs()).toHaveLength(2);
    });

    test("blocks later runs as soon as an answer is submitted", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);
      let releaseModes = () => {};
      run.session.modesReady = new Promise((resolve) => {
        releaseModes = resolve;
      });

      const answered = t.manager.respondToPermission(run.agentId, "perm-0", ALLOW);
      now = new Date("2026-01-01T00:01:00.000Z");
      try {
        await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");
        expect(run.session.getPendingPermissions()).toEqual([]);
        await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");
      } finally {
        releaseModes();
      }
      await answered;
      run.session.complete("done");
      await t.waitForRun(0, { status: "succeeded" });
    });

    const replaceTurn = (manager: AgentManager, agentId: string) =>
      startAgentRun(manager, agentId, "do it another way", createTestLogger(), {
        replaceRunning: true,
        activeTurnBehavior: "interrupt",
      });

    test("blocks later runs until a turn that replaced its turn ends, past new prompts", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);

      await replaceTurn(t.manager, run.agentId);
      await t.client.turn(1);
      await t.waitForRun(0, { status: "running", attention: { resolvedAt: now.toISOString() } });
      now = new Date("2026-01-01T00:01:00.000Z");
      await t.service.tick();
      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");
      expect(await t.runs()).toHaveLength(1);

      run.session.ask("perm-replacement", "Replacement prompt");
      await t.waitForRun(0, {
        status: "running",
        attention: {
          message: "Waiting for permission: Replacement prompt",
          resolvedAt: null,
        },
      });
      await t.manager.respondToPermission(run.agentId, "perm-replacement", ALLOW);
      await t.waitForRun(0, { status: "running", attention: { resolvedAt: now.toISOString() } });
      await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");

      run.session.complete("did it another way");
      await t.waitForRun(0, { status: "failed" });
    });

    test("blocks later runs while a message is still interrupting its turn", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);
      let releaseInterrupt = () => {};
      run.session.interruptReady = new Promise((resolve) => {
        releaseInterrupt = resolve;
      });

      const replaced = replaceTurn(t.manager, run.agentId);
      try {
        await waitForPendingReplacement(t.manager, run.agentId);
        expect(run.session.getPendingPermissions()).toHaveLength(1);
        await expect(t.service.runOnce(t.id)).rejects.toThrow("already running");
      } finally {
        releaseInterrupt();
      }
      await replaced;
      await t.client.turn(1);
      run.session.complete("did it another way");
      await t.waitForRun(0, { status: "failed" });
    });

    test("fails without needing you when archived during a turn that replaced its turn", async () => {
      const { createDirectoryWorkspace, createArchiveWorkspace } =
        await createRegistryBackedScheduleWorkspaceDeps(tempDir);
      const t = await createPromptingSchedule({ createDirectoryWorkspace });
      const run = await t.startBlockedRun(0);
      await replaceTurn(t.manager, run.agentId);
      await t.client.turn(1);

      await createArchiveWorkspace({
        agentManager: t.manager,
        agentStorage,
        force: true,
      })(run.workspaceId);

      await t.waitForRun(0, {
        status: "failed",
        error: "Archived before the scheduled run finished",
        attention: null,
      });
    });

    test("ends when Stop withdraws a message that is still interrupting its turn", async () => {
      const t = await createPromptingSchedule();
      const run = await t.startBlockedRun(0);
      const logger = createTestLogger();
      const messages = createTestAgentMessages({
        agentManager: t.manager,
        agentStorage,
        logger,
      });
      let releaseInterrupt = () => {};
      run.session.interruptReady = new Promise((resolve) => {
        releaseInterrupt = resolve;
      });

      void messages.enqueue({
        recipientId: run.agentId,
        source: { kind: "agent-message", agentId: "00000000-0000-0000-0000-000000000001" },
        text: "do it another way",
        activeTurnBehavior: "interrupt",
      });
      await waitForPendingReplacement(t.manager, run.agentId);
      const stopped = cancelAgentRunCommand({ agentManager: t.manager, logger }, run.agentId);
      releaseInterrupt();
      await stopped;

      await t.waitForRun(0, { status: "failed" });
      expect(t.manager.getAgent(run.agentId)?.lifecycle).toBe("idle");
      expect(t.manager.hasInFlightRun(run.agentId)).toBe(false);
      now = new Date("2026-01-01T00:01:00.000Z");
      await t.startBlockedRun(1);
      expect(await t.runs()).toHaveLength(2);
    });

    test("counts towards maxRuns while it waits", async () => {
      const t = await createPromptingSchedule({ maxRuns: 2 });
      const first = await t.startBlockedRun(0);

      now = new Date("2026-01-01T00:01:00.000Z");
      const secondTick = t.service.tick();
      (await t.client.turn(1)).complete("second done");
      await secondTick;
      expect(await t.service.inspect(t.id)).toMatchObject({ status: "active", nextRunAt: null });

      now = new Date("2026-01-01T00:05:00.000Z");
      await t.service.tick();
      expect(await t.runs()).toHaveLength(2);

      await t.manager.respondToPermission(first.agentId, "perm-0", ALLOW);
      first.session.complete("first done");
      await t.waitForRun(0, { status: "succeeded" });
      expect((await t.service.inspect(t.id)).status).toBe("completed");
    });

    test.each([
      ["active", null],
      ["expired", "2025-12-31T00:00:00.000Z"],
    ])("can't be run by hand past maxRuns while it waits (%s)", async (_state, expiresAt) => {
      const t = await createPromptingSchedule({ maxRuns: 1 });
      await t.startBlockedRun(0);
      await t.service.update({ id: t.id, expiresAt });

      await expect(t.service.runOnce(t.id)).rejects.toThrow("has started all its runs");
      expect(await t.runs()).toHaveLength(1);
    });

    test("completes its schedule when a manual run is the last to end", async () => {
      const t = await createPromptingSchedule({ maxRuns: 2 });
      const manual = t.service.runOnce(t.id);
      const first = await t.client.turn(0);
      first.ask("perm-manual", "Manual prompt");
      await manual;
      const { agentId } = (await t.runs())[0]!;

      const tick = t.service.tick();
      (await t.client.turn(1)).complete("scheduled done");
      await tick;
      expect((await t.service.inspect(t.id)).status).toBe("active");

      await t.manager.respondToPermission(agentId!, "perm-manual", ALLOW);
      first.complete("manual done");
      await t.waitForRun(0, { status: "succeeded" });
      expect(await t.service.inspect(t.id)).toMatchObject({
        status: "completed",
        nextRunAt: null,
      });
    });

    test.each([5, null])("starts later runs once maxRuns becomes %s", async (maxRuns) => {
      const t = await createPromptingSchedule({ maxRuns: 1 });
      await t.startBlockedRun(0);
      expect((await t.service.inspect(t.id)).nextRunAt).toBeNull();

      const updated = await t.service.update({ id: t.id, maxRuns });
      expect(updated.nextRunAt).toBe("2026-01-01T00:01:00.000Z");

      now = new Date("2026-01-01T00:01:00.000Z");
      await t.startBlockedRun(1);
      expect(await t.runs()).toHaveLength(2);
    });

    test.each([
      ["waiting", false],
      ["answered", true],
    ])("fails but keeps its workspace when the daemon restarts (%s)", async (_state, answered) => {
      const t = await createPromptingSchedule();
      const first = await t.startBlockedRun(0);
      now = new Date("2026-01-01T00:01:00.000Z");
      await t.startBlockedRun(1);
      if (answered) {
        await t.manager.respondToPermission(first.agentId, "perm-0", ALLOW);
        await t.waitForRun(0, { attention: { resolvedAt: now.toISOString() } });
      }

      const archived: string[] = [];
      const restarted = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        archiveWorkspace: async (workspaceId) => {
          archived.push(workspaceId);
        },
        now: () => now,
      });
      await restarted.start();
      await restarted.stop();

      const interrupted = {
        status: "failed",
        error: "Daemon restarted before the scheduled run completed",
        attention: { reason: "failed", resolvedAt: null },
      };
      expect((await restarted.inspect(t.id)).runs).toMatchObject([interrupted, interrupted]);
      expect(archived).toEqual([]);
    });
  });

  describe("a run whose agent waits on work it started", () => {
    /** A run whose first turn ended with a subagent still working. */
    async function startWaitingRun(
      options: { resolveRunAttention?: ScheduleServiceOptions["resolveRunAttention"] } = {},
    ) {
      const client = new PromptingScheduleClient();
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: { claude: client },
        registry: agentStorage,
      });
      const archived: string[] = [];
      const revealed: string[] = [];
      const resumed = new Set<string>();
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        resolveRunAttention: options.resolveRunAttention,
        archiveWorkspace: async (workspaceId) => {
          archived.push(workspaceId);
        },
        revealWorkspace: async (workspaceId) => {
          revealed.push(workspaceId);
        },
        willResume: (agentId) => resumed.has(agentId),
        workEndGraceMs: 50,
        now: () => now,
      });
      const { id } = await service.create({
        prompt: "triage",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: { provider: "claude", model: "test-model", cwd: tempDir },
        },
      });
      const ticked = service.tick();
      const session = await client.turn(0);
      session.setBackgroundWork("subagent");
      session.complete("waiting for the subagent");
      // The tick lets go of a run that waits, so other schedules go on.
      await ticked;
      const runs = async () => (await service.inspect(id)).runs;
      const run = (await runs())[0]!;
      const wake = async () => {
        await startAgentRun(manager, run.agentId!, "Subagent finished.", createTestLogger(), {
          runOptions: { origin: { kind: "system" } },
        });
        await client.turn(1);
      };
      const waitForRun = (expected: object) =>
        vi.waitFor(async () => expect((await runs())[0]).toMatchObject(expected), {
          timeout: RUN_START_TIMEOUT_MS,
        });
      return {
        client,
        manager,
        service,
        session,
        runs,
        run,
        wake,
        waitForRun,
        archived,
        revealed,
        resumed,
      };
    }

    test("stays running and hidden until the turn that work starts ends", async () => {
      const t = await startWaitingRun();
      expect(t.run).toMatchObject({ status: "running", endedAt: null });
      expect(t.archived).toEqual([]);

      await t.wake();
      t.session.setBackgroundWork();
      t.session.complete("report");

      await t.waitForRun({ status: "succeeded", output: "report", attention: null });
      expect(t.archived).toEqual([t.run.workspaceId]);
      expect(t.revealed).toEqual([]);
    });

    test("survives the gap between work ending and the turn it starts", async () => {
      const t = await startWaitingRun();
      t.session.setBackgroundWork();
      await t.wake();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await t.runs())[0]).toMatchObject({ status: "running" });
      expect(t.archived).toEqual([]);

      t.session.complete("report");
      await t.waitForRun({ status: "succeeded", output: "report" });
    });

    test("ends when the work ends without starting a turn", async () => {
      const t = await startWaitingRun();
      t.session.setBackgroundWork();
      await t.waitForRun({ status: "succeeded", output: "waiting for the subagent" });
      expect(t.archived).toEqual([t.run.workspaceId]);
    });

    test("shows up at once when a plugin flags it, and keeps its workspace", async () => {
      const t = await startWaitingRun({
        resolveRunAttention: async () => ({ reason: "plugin", message: "1 open ask" }),
      });
      await t.waitForRun({ status: "succeeded", attention: { reason: "plugin" } });
      expect(t.revealed).toEqual([t.run.workspaceId]);
      expect(t.archived).toEqual([]);
    });

    test("doesn't block the next run while it waits", async () => {
      const t = await startWaitingRun();
      now = new Date("2026-01-01T00:01:00.000Z");
      const ticked = t.service.tick();
      (await t.client.turn(1)).complete("second");
      await ticked;
      expect(await t.runs()).toMatchObject([{ status: "running" }, { status: "succeeded" }]);
    });

    test("fails and keeps its workspace when you stop a later turn", async () => {
      const t = await startWaitingRun();
      await t.wake();
      await t.manager.cancelAgentRun(t.run.agentId!);
      await t.waitForRun({ status: "failed" });
      expect(t.archived).toEqual([]);
      expect(t.revealed).toEqual([t.run.workspaceId]);
    });

    test.each([
      { resume: true, status: "running", revealed: false },
      { resume: false, status: "failed", revealed: true },
    ])(
      "keeps its workspace through a shutdown (resume: $resume)",
      async ({ resume, status, revealed }) => {
        const t = await startWaitingRun();
        if (resume) t.resumed.add(t.run.agentId!);
        t.service.prepareForShutdown();
        await t.manager.closeAgent(t.run.agentId!);
        await new Promise((resolve) => setTimeout(resolve, 150));
        await t.waitForRun({ status });
        expect(t.archived).toEqual([]);
        expect(t.revealed).toEqual(revealed ? [t.run.workspaceId] : []);
      },
    );
  });

  describe("a run a daemon restart cut off", () => {
    /** A daemon with one run mid-turn. */
    async function startRun() {
      const client = new PromptingScheduleClient();
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: { claude: client },
        registry: agentStorage,
      });
      const archived: string[] = [];
      const revealed: string[] = [];
      // Restart recovery's willResume at shutdown: the agents its capture marked.
      const resumed = new Set<string>();
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        archiveWorkspace: async (workspaceId) => {
          archived.push(workspaceId);
        },
        revealWorkspace: async (workspaceId) => {
          revealed.push(workspaceId);
        },
        willResume: (agentId) => resumed.has(agentId),
        now: () => now,
      });
      const { id } = await service.create({
        prompt: "keep CI green",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: { provider: "claude", model: "test-model", cwd: tempDir },
        },
      });
      const ticked = service.tick();
      await client.turn(0);
      const run = await vi.waitFor(
        async () => {
          const [started] = (await service.inspect(id)).runs;
          if (!started?.agentId || !started.workspaceId) throw new Error("No agent yet");
          return started;
        },
        { timeout: RUN_START_TIMEOUT_MS },
      );
      return {
        client,
        service,
        manager,
        ticked,
        archived,
        revealed,
        resumed,
        id,
        runId: run.id,
        agentId: run.agentId!,
        workspaceId: run.workspaceId!,
      };
    }

    /** What a crash leaves: the run still running, its agent closed. */
    async function interruptRun() {
      const daemon = await startRun();
      await daemon.service.stop();
      await agentStorage.flush();
      const record = await agentStorage.get(daemon.agentId);
      await agentStorage.upsert({ ...record!, lastStatus: "closed" });
      return daemon;
    }

    /**
     * A clean shutdown, in the daemon's order: restart recovery marks the agent (or not, with
     * resume off), the schedule service prepares, then the agents close.
     */
    async function shutDownCleanly(options: { resume: boolean }) {
      const daemon = await startRun();
      if (options.resume) daemon.resumed.add(daemon.agentId);
      daemon.service.prepareForShutdown();
      await daemon.manager.closeAgent(daemon.agentId);
      await daemon.ticked;
      await daemon.service.stop();
      await agentStorage.flush();
      return daemon;
    }

    /**
     * The restarted daemon, whose restart recovery chose to resume `agentId`, if given.
     * `sendResume` plays it sending the resume prompt, which settles that resume.
     */
    function restartDaemon(agentId?: string) {
      const client = new PromptingScheduleClient();
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: { claude: client },
        registry: agentStorage,
      });
      // Restart recovery's willResume: its startup pick until the resume settles, then what a
      // shutdown capture marks.
      const resumed = new Set(agentId ? [agentId] : []);
      let settleResume!: () => void;
      const resumeSent = new Promise<void>((resolve) => {
        settleResume = resolve;
      });
      const sendResume = () => {
        if (agentId) resumed.delete(agentId);
        settleResume();
      };
      const archived: string[] = [];
      const revealed: string[] = [];
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        waitForResume: () => resumeSent,
        willResume: (id) => resumed.has(id),
        archiveWorkspace: async (workspaceId) => {
          archived.push(workspaceId);
        },
        revealWorkspace: async (workspaceId) => {
          revealed.push(workspaceId);
        },
        now: () => now,
      });
      return { client, manager, service, sendResume, resumed, archived, revealed };
    }

    function waitForFirstRun(service: ScheduleService, scheduleId: string, expected: object) {
      return vi.waitFor(
        async () => expect((await service.inspect(scheduleId)).runs[0]).toMatchObject(expected),
        { timeout: RUN_START_TIMEOUT_MS },
      );
    }

    test("resumes with its agent and finishes when the resumed turn ends", async () => {
      const run = await interruptRun();
      const daemon = restartDaemon(run.agentId);
      now = new Date("2026-01-01T00:00:30.000Z");
      await daemon.service.start();

      const [kept] = (await daemon.service.inspect(run.id)).runs;
      expect(kept).toMatchObject({ id: run.runId, status: "running", endedAt: null, error: null });
      expect(daemon.archived).toEqual([]);

      await ensureAgentLoaded(run.agentId, {
        agentManager: daemon.manager,
        agentStorage,
        logger: createTestLogger(),
      });
      await startAgentRun(daemon.manager, run.agentId, "Resume working.", createTestLogger(), {
        runOptions: { origin: { kind: "system" } },
      });
      daemon.sendResume();
      now = new Date("2026-01-01T00:00:50.000Z");
      (await daemon.client.turn(0)).complete("CI is green");

      await waitForFirstRun(daemon.service, run.id, {
        status: "succeeded",
        endedAt: "2026-01-01T00:00:50.000Z",
        output: "CI is green",
        attention: null,
      });
      expect(daemon.archived).toEqual([run.workspaceId]);
      await daemon.service.stop();
    });

    test("stays running through a clean shutdown and resumes after it", async () => {
      const run = await shutDownCleanly({ resume: true });
      expect((await run.service.inspect(run.id)).runs[0]).toMatchObject({
        status: "running",
        endedAt: null,
      });
      expect(run.archived).toEqual([]);
      expect(run.revealed).toEqual([]);

      const daemon = restartDaemon(run.agentId);
      await daemon.service.start();
      await ensureAgentLoaded(run.agentId, {
        agentManager: daemon.manager,
        agentStorage,
        logger: createTestLogger(),
      });
      await startAgentRun(daemon.manager, run.agentId, "Resume working.", createTestLogger(), {
        runOptions: { origin: { kind: "system" } },
      });
      daemon.sendResume();
      (await daemon.client.turn(0)).complete("CI is green");

      await waitForFirstRun(daemon.service, run.id, { status: "succeeded", output: "CI is green" });
      expect(daemon.archived).toEqual([run.workspaceId]);
      await daemon.service.stop();
    });

    test("fails after a crash with resume off, and keeps and shows its workspace", async () => {
      const run = await interruptRun();
      const record = await agentStorage.get(run.agentId);
      await agentStorage.upsert({ ...record!, resumeOnStartup: false });

      const daemon = restartDaemon();
      await daemon.service.start();
      expect((await daemon.service.inspect(run.id)).runs[0]).toMatchObject({
        id: run.runId,
        status: "failed",
        error: "Daemon restarted before the scheduled run completed",
      });
      expect(daemon.archived).toEqual([]);
      expect(daemon.revealed).toEqual([run.workspaceId]);
      await daemon.service.stop();
    });

    test("fails at a clean shutdown with resume off, and keeps its workspace", async () => {
      const run = await shutDownCleanly({ resume: false });
      expect((await run.service.inspect(run.id)).runs[0]).toMatchObject({ status: "failed" });
      expect(run.archived).toEqual([]);

      const daemon = restartDaemon();
      await daemon.service.start();
      expect((await daemon.service.inspect(run.id)).runs[0]).toMatchObject({ status: "failed" });
      expect(daemon.archived).toEqual([]);
      await daemon.service.stop();
    });

    test("finishes when its turn ends on its own during a clean shutdown", async () => {
      const run = await startRun();
      run.resumed.add(run.agentId);
      run.service.prepareForShutdown();
      (await run.client.turn(0)).complete("CI is green");
      await run.ticked;
      await run.manager.closeAgent(run.agentId);
      await run.service.stop();

      expect((await run.service.inspect(run.id)).runs[0]).toMatchObject({
        status: "succeeded",
        output: "CI is green",
      });
      expect(run.archived).toEqual([run.workspaceId]);
    });

    test("stays running when a second clean shutdown cuts off the resumed turn", async () => {
      const run = await interruptRun();
      const daemon = restartDaemon(run.agentId);
      await daemon.service.start();
      await ensureAgentLoaded(run.agentId, {
        agentManager: daemon.manager,
        agentStorage,
        logger: createTestLogger(),
      });
      await startAgentRun(daemon.manager, run.agentId, "Resume working.", createTestLogger(), {
        runOptions: { origin: { kind: "system" } },
      });
      daemon.sendResume();
      await daemon.client.turn(0);

      daemon.resumed.add(run.agentId);
      daemon.service.prepareForShutdown();
      await daemon.manager.closeAgent(run.agentId);
      await daemon.service.stop();
      await agentStorage.flush();

      expect((await daemon.service.inspect(run.id)).runs[0]).toMatchObject({
        status: "running",
        endedAt: null,
      });
      expect(daemon.archived).toEqual([]);
      expect(daemon.revealed).toEqual([]);
    });

    test("fails and keeps its workspace when you stop the resumed turn", async () => {
      const run = await interruptRun();
      const daemon = restartDaemon(run.agentId);
      await daemon.service.start();
      await ensureAgentLoaded(run.agentId, {
        agentManager: daemon.manager,
        agentStorage,
        logger: createTestLogger(),
      });
      await startAgentRun(daemon.manager, run.agentId, "Resume working.", createTestLogger(), {
        runOptions: { origin: { kind: "system" } },
      });
      daemon.sendResume();
      await daemon.client.turn(0);

      await cancelAgentRunCommand(
        { agentManager: daemon.manager, logger: createTestLogger() },
        run.agentId,
      );

      await waitForFirstRun(daemon.service, run.id, {
        status: "failed",
        error: `Scheduled agent ${run.agentId} was canceled`,
      });
      expect(daemon.archived).toEqual([]);
      expect(daemon.revealed).toEqual([run.workspaceId]);
      await daemon.service.stop();
    });

    test("fails and keeps its workspace when the resume never starts", async () => {
      const run = await interruptRun();
      const daemon = restartDaemon(run.agentId);
      await daemon.service.start();
      daemon.sendResume();

      await waitForFirstRun(daemon.service, run.id, {
        status: "failed",
        error: "Daemon restarted before the scheduled run completed",
      });
      expect(daemon.archived).toEqual([]);
      expect(daemon.revealed).toEqual([run.workspaceId]);
      await daemon.service.stop();
    });
  });

  test("a run that finishes with nothing open is archived and needs nothing", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const archived: string[] = [];
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      archiveWorkspace: async (workspaceId) => {
        archived.push(workspaceId);
      },
      now: () => now,
    });
    const created = await service.create({
      prompt: "all good",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    await service.tick();

    const run = (await service.inspect(created.id)).runs[0]!;
    expect(run.status).toBe("succeeded");
    expect(run.attention ?? null).toBeNull();
    expect(archived).toEqual([run.workspaceId]);
  });

  test("archives the run workspace when scheduled agent creation fails before archive opt-out can preserve an agent", async () => {
    const {
      workspaceRegistry,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      createArchiveWorkspace,
    } = await createRegistryBackedScheduleWorkspaceDeps(tempDir);
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const createError = new Error("provider misconfigured");
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createDirectoryWorkspace: createScheduleDirectoryWorkspace,
      archiveWorkspace: createArchiveWorkspace({
        agentManager: manager,
        agentStorage,
      }),
      createAgent: async () => {
        throw createError;
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "fail before agent exists",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
          archiveOnFinish: false,
          isolation: "local",
        },
      },
      runOnCreate: false,
    });

    await expect(
      (service as unknown as ScheduleServiceInternals).executeSchedule(created, "run-create-fails"),
    ).rejects.toThrow("provider misconfigured");

    expect(await workspaceRegistry.listAll()).toEqual([
      expect.objectContaining({
        cwd: tempDir,
        archivedAt: expect.any(String),
      }),
    ]);
  });

  test("new-agent cwd existence is checked at run time, not when editing the schedule", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "missing cwd can be configured",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: join(tempDir, "does-not-exist") },
      },
      runOnCreate: false,
    });

    const updated = await service.update({
      id: created.id,
      newAgentConfig: { cwd: join(tempDir, "also-missing") },
    });

    expect(updated.target.config).toMatchObject({
      provider: "claude",
      cwd: join(tempDir, "also-missing"),
    });
  });

  test("concurrent run finish and update preserve the target config and run outcome", async () => {
    let finishRun: (() => void) | null = null;
    const runBlocked = new Promise<void>((resolve) => {
      finishRun = resolve;
    });
    let releaseRun: (() => void) | null = null;
    const runStarted = new Promise<void>((resolve) => {
      releaseRun = resolve;
    });
    const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
    const legacy = await store.create({
      name: null,
      prompt: "finish/update race",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      status: "active",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      nextRunAt: now.toISOString(),
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs: [],
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        releaseRun?.();
        await runBlocked;
        return {
          agentId: null,
          output: "finished while updating",
        };
      },
    });

    const tickPromise = service.tick();
    await runStarted;
    const updatePromise = service.update({
      id: legacy.id,
      newAgentConfig: { modeId: "full-access" },
    });
    finishRun?.();
    await Promise.all([tickPromise, updatePromise]);

    const inspected = await service.inspect(legacy.id);
    expect(inspected.target).toMatchObject({
      type: "new-agent",
      config: {
        modeId: "full-access",
      },
    });
    expect(inspected.runs).toHaveLength(1);
    expect(inspected.runs[0]).toMatchObject({
      status: "succeeded",
      output: "finished while updating",
      error: null,
    });
  });

  test("scheduled new-agent slash prompts run as normal foreground prompts", async () => {
    const createdInputs: Parameters<ScheduleServiceOptions["createAgent"]>[0][] = [];
    const runPrompts: AgentPromptInput[] = [];
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    manager.runAgent = async (_agentId, prompt) => {
      runPrompts.push(prompt);
      return {
        sessionId: "scheduled-slash-run",
        finalText: "compacted",
        timeline: [{ type: "assistant_message", text: "compacted" }],
      };
    };
    manager.waitForAgentEvent = async () => ({
      status: "idle",
      permission: null,
      lastMessage: "compacted",
    });
    manager.archiveAgent = async () => {};
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createAgent: async (input) => {
        createdInputs.push(input);
        const snapshot = {
          id: "00000000-0000-0000-0000-000000000322",
          provider: "claude",
          cwd: input.cwd ?? tempDir,
          workspaceId: input.workspaceId,
          status: "idle",
          lifecycle: "idle",
        };
        return {
          snapshot: snapshot as Awaited<
            ReturnType<ScheduleServiceOptions["createAgent"]>
          >["snapshot"],
          liveSnapshot: snapshot as Awaited<
            ReturnType<ScheduleServiceOptions["createAgent"]>
          >["liveSnapshot"],
          initialPromptStarted: false,
          initialPromptError: null,
        };
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "/compact",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    await service.tick();

    expect(createdInputs).toHaveLength(1);
    expect(createdInputs[0].initialPrompt).toBeUndefined();
    expect(runPrompts).toEqual(["/compact"]);
    const inspected = await service.inspect(created.id);
    expect(inspected.runs[0]).toMatchObject({
      status: "succeeded",
      output: "compacted",
    });
  });

  test("scheduled new-agent run output falls back to final text and curated timeline", async () => {
    let runCount = 0;
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    manager.runAgent = async () => {
      runCount += 1;
      return runCount === 1
        ? {
            sessionId: "scheduled-final-text-run",
            finalText: "final text output",
            timeline: [],
          }
        : {
            sessionId: "scheduled-timeline-run",
            finalText: "",
            timeline: [{ type: "assistant_message", text: "timeline output" }],
          };
    };
    manager.waitForAgentEvent = async () => ({
      status: "idle",
      permission: null,
      lastMessage: null,
    });
    manager.archiveAgent = async () => {};
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createAgent: async (input) => {
        const snapshot = {
          id:
            runCount === 0
              ? "00000000-0000-0000-0000-000000000323"
              : "00000000-0000-0000-0000-000000000324",
          provider: "claude",
          cwd: input.cwd ?? tempDir,
          workspaceId: input.workspaceId,
          status: "idle",
          lifecycle: "idle",
        };
        return {
          snapshot: snapshot as Awaited<
            ReturnType<ScheduleServiceOptions["createAgent"]>
          >["snapshot"],
          liveSnapshot: snapshot as Awaited<
            ReturnType<ScheduleServiceOptions["createAgent"]>
          >["liveSnapshot"],
          initialPromptStarted: false,
          initialPromptError: null,
        };
      },
      now: () => now,
    });

    await service.start();
    onTestFinished(() => service.stop());
    const finalTextSchedule = await service.create({
      prompt: "final text",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    const timelineSchedule = await service.create({
      prompt: "timeline",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });

    await service.runOnce(finalTextSchedule.id);
    await service.runOnce(timelineSchedule.id);

    expect((await service.inspect(finalTextSchedule.id)).runs[0]?.output).toBe("final text output");
    expect((await service.inspect(timelineSchedule.id)).runs[0]?.output).toContain(
      "timeline output",
    );
  });

  test("scheduled new-agent cancellations fail the run", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    manager.runAgent = async () => ({
      sessionId: "scheduled-canceled-run",
      finalText: "",
      timeline: [],
      canceled: true,
    });
    manager.waitForAgentEvent = async () => ({
      status: "idle",
      permission: null,
      lastMessage: null,
    });
    manager.archiveAgent = async () => {};
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createAgent: async (input) => {
        const snapshot = {
          id: "00000000-0000-0000-0000-000000000325",
          provider: "claude",
          cwd: input.cwd ?? tempDir,
          workspaceId: input.workspaceId,
          status: "idle",
          lifecycle: "idle",
        };
        return {
          snapshot: snapshot as Awaited<
            ReturnType<ScheduleServiceOptions["createAgent"]>
          >["snapshot"],
          liveSnapshot: snapshot as Awaited<
            ReturnType<ScheduleServiceOptions["createAgent"]>
          >["liveSnapshot"],
          initialPromptStarted: false,
          initialPromptError: null,
        };
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "cancel me",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs[0]).toMatchObject({
      status: "failed",
      error: expect.stringContaining("was canceled"),
    });
  });

  test("failed new-agent run keeps run error when workspace archive also fails", async () => {
    const logger = createTestLogger();
    const warn = vi.fn();
    logger.warn = warn as typeof logger.warn;
    logger.child = (() => logger) as typeof logger.child;
    const archiveError = new Error("archive exploded");
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    // An agent that never got created leaves nothing to inspect, so its workspace is archived.
    const agentId = null;
    const service = createScheduleService({
      paseoHome: tempDir,
      logger,
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      createAgent: async () => {
        throw new Error("run exploded");
      },
      archiveWorkspace: async () => {
        throw archiveError;
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "fail and fail cleanup",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      maxRuns: 1,
    });
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs[0]).toMatchObject({
      status: "failed",
      error: "run exploded",
      agentId,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        err: archiveError,
        agentId,
        workspaceId: expect.stringMatching(/^wks_/),
        scheduleId: created.id,
        runId: expect.any(String),
      }),
      expect.stringContaining("Failed to archive scheduled workspace"),
    );
  });

  test("shows scheduled new-agent prompts as normal user turns", async () => {
    class PromptEchoScheduleSession implements AgentSession {
      readonly provider = "claude";
      readonly capabilities = SCHEDULE_TEST_CAPABILITIES;
      readonly id = "scheduled-prompt-echo-session";
      private turnCount = 0;
      private readonly subscribers = new Set<(event: AgentStreamEvent) => void>();

      async run(prompt: AgentPromptInput, _options?: AgentRunOptions): Promise<AgentRunResult> {
        const turnId = `run-${++this.turnCount}`;
        const textPrompt = typeof prompt === "string" ? prompt : JSON.stringify(prompt);
        this.emit({ type: "turn_started", provider: this.provider, turnId });
        this.emit({
          type: "timeline",
          provider: this.provider,
          turnId,
          item: { type: "user_message", text: textPrompt },
        });
        this.emit({
          type: "timeline",
          provider: this.provider,
          turnId,
          item: { type: "assistant_message", text: "done" },
        });
        this.emit({
          type: "turn_completed",
          provider: this.provider,
          turnId,
          usage: { inputTokens: 1, outputTokens: 1 },
        });
        return {
          sessionId: this.id,
          finalText: "done",
          timeline: [{ type: "assistant_message", text: "done" }],
        };
      }

      async startTurn(prompt: AgentPromptInput): Promise<{ turnId: string }> {
        const turnId = `turn-${++this.turnCount}`;
        const textPrompt = typeof prompt === "string" ? prompt : JSON.stringify(prompt);
        setImmediate(() => {
          this.emit({ type: "turn_started", provider: this.provider, turnId });
          this.emit({
            type: "timeline",
            provider: this.provider,
            turnId,
            item: { type: "user_message", text: textPrompt },
          });
          this.emit({
            type: "timeline",
            provider: this.provider,
            turnId,
            item: { type: "assistant_message", text: "done" },
          });
          this.emit({
            type: "turn_completed",
            provider: this.provider,
            turnId,
            usage: { inputTokens: 1, outputTokens: 1 },
          });
        });
        return { turnId };
      }

      subscribe(callback: (event: AgentStreamEvent) => void): () => void {
        this.subscribers.add(callback);
        return () => {
          this.subscribers.delete(callback);
        };
      }

      async *streamHistory(): AsyncGenerator<AgentStreamEvent> {}

      async getRuntimeInfo() {
        return {
          provider: this.provider,
          sessionId: this.id,
          model: null,
          modeId: null,
        };
      }

      async getAvailableModes(): Promise<AgentMode[]> {
        return [];
      }

      async getCurrentMode(): Promise<string | null> {
        return null;
      }

      async setMode(_modeId: string): Promise<void> {}

      getPendingPermissions(): AgentPermissionRequest[] {
        return [];
      }

      async respondToPermission(
        _requestId: string,
        _response: AgentPermissionResponse,
      ): Promise<void> {}

      describePersistence(): AgentPersistenceHandle {
        return {
          provider: this.provider,
          sessionId: this.id,
        };
      }

      async interrupt(): Promise<void> {}

      async close(): Promise<void> {}

      private emit(event: AgentStreamEvent): void {
        for (const subscriber of this.subscribers) {
          subscriber(event);
        }
      }
    }

    class PromptEchoScheduleClient implements AgentClient {
      readonly provider = "claude";
      readonly capabilities = SCHEDULE_TEST_CAPABILITIES;

      async createSession(_config: AgentSessionConfig): Promise<AgentSession> {
        return new PromptEchoScheduleSession();
      }

      async resumeSession(_handle: AgentPersistenceHandle): Promise<AgentSession> {
        return new PromptEchoScheduleSession();
      }

      async fetchCatalog(): Promise<{ models: AgentModelDefinition[]; modes: AgentMode[] }> {
        return { models: [], modes: [] };
      }

      async isAvailable(): Promise<boolean> {
        return true;
      }
    }

    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: { claude: new PromptEchoScheduleClient() },
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });
    const observedUserMessages: string[] = [];
    const unsubscribe = manager.subscribe((event) => {
      if (event.type !== "agent_stream" || event.event.type !== "timeline") {
        return;
      }
      if (event.event.item.type === "user_message") {
        observedUserMessages.push(event.event.item.text);
      }
    });

    const created = await service.create({
      prompt: "Audit nightly run",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    try {
      await service.tick();
    } finally {
      unsubscribe();
    }

    expect(observedUserMessages).toEqual(["Audit nightly run"]);
    expect((await service.inspect(created.id)).runs[0]?.status).toBe("succeeded");
  });

  test("archives new-agent schedule sessions after the run finishes", async () => {
    class CountingScheduleSession implements AgentSession {
      readonly provider = "claude";
      readonly capabilities = SCHEDULE_TEST_CAPABILITIES;
      readonly id: string;
      closed = false;
      private turnCount = 0;
      private readonly subscribers = new Set<(event: AgentStreamEvent) => void>();

      constructor(private readonly config: AgentSessionConfig) {
        this.id = "scheduled-session-1";
      }

      async run(_prompt: AgentPromptInput, _options?: AgentRunOptions): Promise<AgentRunResult> {
        return {
          sessionId: this.id,
          finalText: "done",
          timeline: [{ type: "assistant_message", text: "done" }],
        };
      }

      async startTurn(
        _prompt: AgentPromptInput,
        _options?: AgentRunOptions,
      ): Promise<{ turnId: string }> {
        const turnId = `turn-${++this.turnCount}`;
        setImmediate(() => {
          this.emit({ type: "turn_started", provider: this.provider, turnId });
          this.emit({
            type: "timeline",
            provider: this.provider,
            turnId,
            item: { type: "assistant_message", text: "done" },
          });
          this.emit({
            type: "turn_completed",
            provider: this.provider,
            turnId,
            usage: { inputTokens: 1, outputTokens: 1 },
          });
        });
        return { turnId };
      }

      subscribe(callback: (event: AgentStreamEvent) => void): () => void {
        this.subscribers.add(callback);
        return () => {
          this.subscribers.delete(callback);
        };
      }

      async *streamHistory(): AsyncGenerator<AgentStreamEvent> {}

      async getRuntimeInfo() {
        return {
          provider: this.provider,
          sessionId: this.id,
          model: this.config.model ?? null,
          modeId: this.config.modeId ?? null,
        };
      }

      async getAvailableModes(): Promise<AgentMode[]> {
        return [];
      }

      async getCurrentMode(): Promise<string | null> {
        return this.config.modeId ?? null;
      }

      async setMode(modeId: string): Promise<void> {
        this.config.modeId = modeId;
      }

      getPendingPermissions(): AgentPermissionRequest[] {
        return [];
      }

      async respondToPermission(
        _requestId: string,
        _response: AgentPermissionResponse,
      ): Promise<void> {}

      describePersistence(): AgentPersistenceHandle {
        return {
          provider: this.provider,
          sessionId: this.id,
          metadata: { ...this.config },
        };
      }

      async interrupt(): Promise<void> {}

      async close(): Promise<void> {
        this.closed = true;
      }

      private emit(event: AgentStreamEvent): void {
        for (const subscriber of this.subscribers) {
          subscriber(event);
        }
      }
    }

    class CountingScheduleClient implements AgentClient {
      readonly provider = "claude";
      readonly capabilities = SCHEDULE_TEST_CAPABILITIES;
      readonly sessions: CountingScheduleSession[] = [];

      async createSession(config: AgentSessionConfig): Promise<AgentSession> {
        const session = new CountingScheduleSession(config);
        this.sessions.push(session);
        return session;
      }

      async resumeSession(handle: AgentPersistenceHandle): Promise<AgentSession> {
        const metadata = handle.metadata as Partial<AgentSessionConfig> | undefined;
        const session = new CountingScheduleSession({
          ...metadata,
          provider: this.provider,
          cwd: metadata?.cwd ?? tempDir,
        });
        this.sessions.push(session);
        return session;
      }

      async fetchCatalog(): Promise<{ models: AgentModelDefinition[]; modes: AgentMode[] }> {
        return { models: [], modes: [] };
      }

      async isAvailable(): Promise<boolean> {
        return true;
      }
    }

    const client = new CountingScheduleClient();
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: { claude: client },
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const created = await service.create({
      prompt: "finish and stop",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    const agentId = inspected.runs[0]?.agentId;
    expect(agentId).toBeTruthy();
    expect(client.sessions).toHaveLength(1);
    expect(client.sessions[0]?.closed).toBe(true);
    expect(manager.getAgent(agentId!)).toBeNull();
    const storedAgent = await agentStorage.get(agentId!);
    expect(storedAgent?.archivedAt).toBeTruthy();
  });

  test("records prompt-start failures as failed and keeps the agent for you to inspect", async () => {
    class StartFailureScheduleSession implements AgentSession {
      readonly provider = "claude";
      readonly capabilities = SCHEDULE_TEST_CAPABILITIES;
      readonly id = "scheduled-start-failure-session";

      async run(): Promise<AgentRunResult> {
        return {
          sessionId: this.id,
          finalText: "",
          timeline: [],
        };
      }

      async startTurn(): Promise<{ turnId: string }> {
        throw new Error("start turn exploded");
      }

      subscribe(): () => void {
        return () => {};
      }

      async *streamHistory(): AsyncGenerator<AgentStreamEvent> {}

      async getRuntimeInfo() {
        return {
          provider: this.provider,
          sessionId: this.id,
          model: null,
          modeId: null,
        };
      }

      async getAvailableModes(): Promise<AgentMode[]> {
        return [];
      }

      async getCurrentMode(): Promise<string | null> {
        return null;
      }

      async setMode(): Promise<void> {}

      getPendingPermissions(): AgentPermissionRequest[] {
        return [];
      }

      async respondToPermission(): Promise<void> {}

      describePersistence(): AgentPersistenceHandle {
        return {
          provider: this.provider,
          sessionId: this.id,
        };
      }

      async interrupt(): Promise<void> {}

      async close(): Promise<void> {}
    }

    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: {
        claude: {
          provider: "claude",
          capabilities: SCHEDULE_TEST_CAPABILITIES,
          createSession: async () => new StartFailureScheduleSession(),
          resumeSession: async () => new StartFailureScheduleSession(),
          fetchCatalog: async () => ({ models: [], modes: [] }),
          isAvailable: async () => true,
        },
      },
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const created = await service.create({
      prompt: "this run fails before starting",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs[0]).toMatchObject({
      status: "failed",
      agentId: expect.any(String),
      error: expect.stringContaining("start turn exploded"),
    });
    const storedAgents = await agentStorage.listAll();
    expect(storedAgents).toHaveLength(1);
    expect(inspected.runs[0]?.agentId).toBe(storedAgents[0]?.id);
    expect(storedAgents[0]?.archivedAt ?? null).toBeNull();
    expect(inspected.runs[0]?.attention).toMatchObject({
      reason: "failed",
      message: expect.stringContaining("start turn exploded"),
      resolvedAt: null,
    });
  });

  test("defaults new-agent modeId to provider's unattended mode", async () => {
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients: createTestAgentClients(),
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: {
        async resolveCreateConfig(input) {
          expect(input).toMatchObject({
            parent: null,
            unattended: true,
            requestedMode: undefined,
          });
          return {
            modeId: input.unattended ? "bypassPermissions" : "interactive",
            providerOptions: input.providerOptions,
          };
        },
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "Respond with exactly hello",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    const agentId = inspected.runs[0]?.agentId;
    expect(agentId).toBeTruthy();
    const agent = await agentStorage.get(agentId!);
    expect(agent?.lastModeId).toBe("bypassPermissions");
    expect(agent?.archivedAt).toBeTruthy();
  });

  test.each([
    { catalog: "with auto", defaultModeId: "auto", expected: "auto" },
    { catalog: "on Bedrock or Vertex", defaultModeId: "default", expected: "default" },
  ])(
    "starts a Claude new-agent schedule without a mode $catalog in $expected",
    async ({ defaultModeId, expected }) => {
      const clients = createTestAgentClients();
      const claudeClient = clients.claude;
      if (!claudeClient) {
        throw new Error("Expected Claude test client");
      }
      const providerSnapshotManager = new ProviderSnapshotManager({
        logger: createTestLogger(),
        providerOverrides: {
          codex: { enabled: false },
          copilot: { enabled: false },
          opencode: { enabled: false },
          pi: { enabled: false },
        },
        extraClients: {
          claude: {
            provider: claudeClient.provider,
            capabilities: claudeClient.capabilities,
            createSession: (...args) => claudeClient.createSession(...args),
            resumeSession: (...args) => claudeClient.resumeSession(...args),
            async fetchCatalog(options) {
              const catalog = await claudeClient.fetchCatalog(options);
              const modes = catalog.modes.filter(
                (mode) => defaultModeId === "auto" || mode.id !== "auto",
              );
              return { ...catalog, modes, defaultModeId };
            },
            isAvailable: () => claudeClient.isAvailable(),
          },
        },
      });
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients,
        registry: agentStorage,
      });
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager,
        now: () => now,
      });

      try {
        const created = await service.create({
          prompt: "Respond with exactly hello",
          cadence: { type: "every", everyMs: 60_000 },
          target: {
            type: "new-agent",
            config: { provider: "claude", model: "test-model", cwd: tempDir },
          },
          maxRuns: 1,
        });

        now = new Date("2026-01-01T00:01:00.000Z");
        await service.tick();

        const inspected = await service.inspect(created.id);
        expect(inspected.runs[0]?.error).toBeNull();
        const agent = await agentStorage.get(inspected.runs[0]!.agentId!);
        expect(agent?.lastModeId).toBe(expected);
      } finally {
        providerSnapshotManager.destroy();
      }
    },
  );

  test("defaults OpenCode new-agent schedules to build plus auto accept", async () => {
    const createdConfigs: AgentSessionConfig[] = [];
    const clients = createTestAgentClients();
    const opencodeClient = clients.opencode;
    if (!opencodeClient) {
      throw new Error("Expected OpenCode test client");
    }
    clients.opencode = {
      provider: opencodeClient.provider,
      capabilities: opencodeClient.capabilities,
      createSession: async (...args) => {
        createdConfigs.push(args[0]);
        return opencodeClient.createSession(...args);
      },
      resumeSession: (...args) => opencodeClient.resumeSession(...args),
      fetchCatalog: (...args) => opencodeClient.fetchCatalog(...args),
      isAvailable: () => opencodeClient.isAvailable(),
    } satisfies AgentClient;
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients,
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: {
        async resolveCreateConfig(input) {
          expect(input).toMatchObject({
            parent: null,
            unattended: true,
            requestedMode: undefined,
          });
          return {
            modeId: input.unattended ? "build" : "interactive",
            providerOptions: input.unattended
              ? { ...input.providerOptions, auto_accept: true }
              : input.providerOptions,
          };
        },
      },
      now: () => now,
    });

    const created = await service.create({
      prompt: "Respond with exactly hello",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "opencode",
          model: "test-model",
          cwd: tempDir,
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.runs[0]?.error).toBeNull();
    expect(createdConfigs[0]).toMatchObject({
      modeId: "build",
      providerOptions: { auto_accept: true },
    });
  });

  test("forwards stored new-agent session config to the launched scheduled agent", async () => {
    const createdConfigs: AgentSessionConfig[] = [];
    const clients = createTestAgentClients();
    const claudeClient = clients.claude;
    if (!claudeClient) {
      throw new Error("Expected Claude test client");
    }
    clients.claude = {
      provider: claudeClient.provider,
      capabilities: claudeClient.capabilities,
      createSession: async (...args) => {
        createdConfigs.push(args[0]);
        return claudeClient.createSession(...args);
      },
      resumeSession: (...args) => claudeClient.resumeSession(...args),
      fetchCatalog: (...args) => claudeClient.fetchCatalog(...args),
      isAvailable: () => claudeClient.isAvailable(),
    } satisfies AgentClient;
    const manager = new AgentManager({
      logger: createTestLogger(),
      clients,
      providerDefinitions: { claude: TEST_CLAUDE_PROVIDER_DEFINITION },
      registry: agentStorage,
    });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: {
        async resolveCreateConfig(input) {
          expect(input).toMatchObject({
            parent: null,
            unattended: true,
            requestedMode: "stored-mode",
          });
          return {
            modeId: input.requestedMode,
            providerOptions: { ...input.providerOptions, resolved: true },
          };
        },
      },
      now: () => now,
    });

    await service.create({
      prompt: "Use the stored launch config",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          model: "test-model",
          cwd: tempDir,
          title: "Stored launch title",
          modeId: "stored-mode",
          thinkingOptionId: "think-hard",
          providerOptions: {
            allowedTools: ["Read"],
            sandbox: { enabled: true, network: { allowLocalBinding: true } },
          },
          featureValues: { auto_accept: true },
          systemPrompt: "Stay concise.",
          mcpServers: {
            docs: {
              command: "node",
              args: ["docs-server.js"],
            },
          },
        },
      },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    expect(createdConfigs).toHaveLength(1);
    expect(createdConfigs[0]).toMatchObject({
      provider: "claude",
      cwd: tempDir,
      title: "Stored launch title",
      model: "test-model",
      modeId: "stored-mode",
      thinkingOptionId: "think-hard",
      // Stored schedules written before options carry `featureValues`; launch folds them.
      providerOptions: {
        allowedTools: ["Read"],
        sandbox: { enabled: true, network: { allowLocalBinding: true } },
        auto_accept: true,
        resolved: true,
      },
      systemPrompt: "Stay concise.",
      mcpServers: {
        docs: {
          command: "node",
          args: ["docs-server.js"],
        },
      },
    });
  });

  test("rejects numeric cron steps when creating or updating a schedule", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });
    const input = {
      prompt: "Periodic check",
      cadence: { type: "cron" as const, expression: "*/15 * * * *" },
      target: {
        type: "new-agent" as const,
        config: { provider: "claude" as const, cwd: tempDir },
      },
      runOnCreate: false,
    };

    await expect(
      service.create({ ...input, cadence: { type: "cron", expression: "0/15 * * * *" } }),
    ).rejects.toThrow("Invalid cron minute step: use * or a range before /");
    expect(await service.list()).toEqual([]);

    const created = await service.create(input);
    await expect(
      service.update({ id: created.id, cadence: { type: "cron", expression: "0/15 * * * *" } }),
    ).rejects.toThrow("Invalid cron minute step: use * or a range before /");
    expect((await service.inspect(created.id)).cadence).toEqual(input.cadence);
  });

  test("recovers and runs numeric cron steps persisted by an older daemon", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const created = await service.create({
      prompt: "Periodic check",
      cadence: { type: "cron", expression: "0 * * * *" },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: false,
    });
    const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
    await store.update(created.id, (schedule) => ({
      ...schedule,
      cadence: { type: "cron", expression: "0/15 * * * *" },
    }));

    now = new Date("2026-01-01T03:10:00.000Z");
    const restartedService = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    try {
      await restartedService.start();
      await restartedService.stop();

      await restartedService.tick();
      expect((await restartedService.inspect(created.id)).nextRunAt).toBe(
        "2026-01-01T04:00:00.000Z",
      );

      now = new Date("2026-01-01T04:00:00.000Z");
      await restartedService.tick();
      const inspected = await restartedService.inspect(created.id);
      expect(inspected.cadence).toEqual({ type: "cron", expression: "0/15 * * * *" });
      expect(inspected.status).toBe("active");
      expect(inspected.nextRunAt).toBe("2026-01-01T05:00:00.000Z");
      expect(inspected.runs).toHaveLength(2);
      expect(inspected.runs[1]).toMatchObject({ status: "succeeded", output: "ok" });
    } finally {
      await restartedService.stop();
    }
  });

  test("runs a slot missed while the daemon was down once, at the first tick back", async () => {
    const service1 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const created = await service1.create({
      prompt: "Periodic check",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: false,
    });

    expect(created.nextRunAt).toBe("2026-01-01T00:01:00.000Z");
    await service1.stop();

    // The daemon comes back 10 minutes later, past nine slots.
    now = new Date("2026-01-01T00:10:00.000Z");
    const service2 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    try {
      await service2.start();
      expect((await service2.inspect(created.id)).nextRunAt).toBe("2026-01-01T00:01:00.000Z");

      await service2.tick();
      const inspected = await service2.inspect(created.id);
      expect(inspected.runs).toHaveLength(1);
      expect(inspected.runs[0]).toMatchObject({
        scheduledFor: "2026-01-01T00:01:00.000Z",
        startedAt: "2026-01-01T00:10:00.000Z",
        status: "succeeded",
      });
      expect(inspected.runs[0].attention ?? null).toBeNull();
      expect(inspected.nextRunAt).toBe("2026-01-01T00:11:00.000Z");
    } finally {
      await service2.stop();
    }
  });

  test("skips the slots a run outlasted, without asking, and keeps the next one", async () => {
    let finishFirstRun = () => {};
    const firstRunBlocked = new Promise<void>((resolve) => {
      finishFirstRun = resolve;
    });
    let firstRunStarted = () => {};
    const firstRunStart = new Promise<void>((resolve) => {
      firstRunStarted = resolve;
    });
    let calls = 0;
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        calls += 1;
        if (calls === 1) {
          firstRunStarted();
          await firstRunBlocked;
        }
        return { agentId: null, output: `run ${calls}` };
      },
    });
    const created = await service.create({
      prompt: "Quarter-hourly check",
      cadence: { type: "every", everyMs: 15 * 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: false,
    });

    now = new Date("2026-01-01T00:15:00.000Z");
    const firstTick = service.tick();
    await firstRunStart;

    // The run takes 30 minutes; the 00:30 and 00:45 slots come due behind it.
    now = new Date("2026-01-01T00:45:00.000Z");
    await service.tick();
    expect((await service.inspect(created.id)).runs).toHaveLength(1);

    finishFirstRun();
    await firstTick;
    now = new Date("2026-01-01T00:45:01.000Z");
    await service.tick();

    // The run covered those slots, so they are not made up; 01:00 runs as usual.
    const inspected = await service.inspect(created.id);
    expect(
      inspected.runs.map((run) => [run.scheduledFor, run.status, run.attention ?? null]),
    ).toEqual([["2026-01-01T00:15:00.000Z", "succeeded", null]]);
    expect(inspected.nextRunAt).toBe("2026-01-01T01:00:00.000Z");
  });

  test("starts with the valid schedules when the schedules directory holds files that are not schedules", async () => {
    const service1 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const created = await service1.create({
      prompt: "Still scheduled",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: false,
    });
    await service1.stop();

    const schedulesDir = join(tempDir, "schedules");
    await writeFile(join(schedulesDir, "notes.json"), JSON.stringify({ hello: "world" }));
    const { lastRunAt: _omitted, ...withoutLastRunAt } = created;
    await writeFile(
      join(schedulesDir, "deadbeef.json"),
      JSON.stringify({ ...withoutLastRunAt, id: "deadbeef" }),
    );
    await writeFile(join(schedulesDir, "broken.json"), "{ not json");

    const service2 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    await service2.start();

    expect((await service2.list()).map((schedule) => schedule.id)).toEqual([created.id]);
    await service2.stop();
  });

  test("startup recovery keeps and shows an interrupted run workspace with an associated agent", async () => {
    const service1 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const created = await service1.create({
      prompt: "Interrupted after creating an agent",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: false,
    });
    await service1.stop();

    const interruptedAt = now.toISOString();
    const associatedAgentId = "11111111-1111-4111-8111-111111111111";
    const workspaceId = "wks_interrupted_with_agent";
    const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
    await store.update(created.id, (schedule) => ({
      ...schedule,
      runs: [
        ...schedule.runs,
        {
          id: "run-interrupted-with-agent",
          scheduledFor: interruptedAt,
          startedAt: interruptedAt,
          endedAt: null,
          status: "running",
          agentId: associatedAgentId,
          workspaceId,
          output: null,
          error: null,
        },
      ],
    }));

    const archiveCalls: string[] = [];
    const revealCalls: string[] = [];
    now = new Date("2026-01-01T00:10:00.000Z");
    const service2 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
      archiveWorkspace: async (archivedWorkspaceId) => {
        archiveCalls.push(archivedWorkspaceId);
      },
      revealWorkspace: async (revealedWorkspaceId) => {
        revealCalls.push(revealedWorkspaceId);
      },
    });
    await service2.start();

    expect(archiveCalls).toEqual([]);
    expect(revealCalls).toEqual([workspaceId]);
    const inspected = await service2.inspect(created.id);
    expect(inspected.runs[0]).toMatchObject({
      status: "failed",
      agentId: associatedAgentId,
      error: "Daemon restarted before the scheduled run completed",
    });
    await service2.stop();
  });

  test("startup recovery shows an interrupted run workspace it keeps", async () => {
    const service1 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    // The run started hidden; Archive on finish was turned off before the restart.
    const created = await service1.create({
      prompt: "Interrupted after Archive on finish was turned off",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir, archiveOnFinish: false },
      },
      runOnCreate: false,
    });
    await service1.stop();

    const interruptedAt = now.toISOString();
    const workspaceId = "wks_interrupted_kept";
    const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
    await store.update(created.id, (schedule) => ({
      ...schedule,
      runs: [
        {
          id: "run-interrupted-kept",
          scheduledFor: interruptedAt,
          startedAt: interruptedAt,
          endedAt: null,
          status: "running",
          agentId: "22222222-2222-4222-8222-222222222222",
          workspaceId,
          output: null,
          error: null,
        },
      ],
    }));

    const archiveCalls: string[] = [];
    const revealCalls: string[] = [];
    const service2 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
      archiveWorkspace: async (archivedWorkspaceId) => {
        archiveCalls.push(archivedWorkspaceId);
      },
      revealWorkspace: async (revealedWorkspaceId) => {
        revealCalls.push(revealedWorkspaceId);
      },
    });
    await service2.start();

    expect(archiveCalls).toEqual([]);
    expect(revealCalls).toEqual([workspaceId]);
    expect((await service2.inspect(created.id)).runs[0]?.status).toBe("failed");
    await service2.stop();
  });

  test("startup recovery archives an interrupted run workspace even before agent association", async () => {
    const service1 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const created = await service1.create({
      prompt: "Interrupted before creating an agent",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir, archiveOnFinish: false },
      },
      runOnCreate: false,
    });
    await service1.stop();

    const interruptedAt = now.toISOString();
    const workspaceId = "wks_interrupted_without_agent";
    const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
    await store.update(created.id, (schedule) => ({
      ...schedule,
      runs: [
        ...schedule.runs,
        {
          id: "run-interrupted-without-agent",
          scheduledFor: interruptedAt,
          startedAt: interruptedAt,
          endedAt: null,
          status: "running",
          agentId: null,
          workspaceId,
          output: null,
          error: null,
        },
      ],
    }));

    const archiveCalls: string[] = [];
    now = new Date("2026-01-01T00:10:00.000Z");
    const service2 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
      archiveWorkspace: async (archivedWorkspaceId) => {
        archiveCalls.push(archivedWorkspaceId);
      },
    });
    await service2.start();

    expect(archiveCalls).toEqual([workspaceId]);
    const inspected = await service2.inspect(created.id);
    expect(inspected.runs[0]).toMatchObject({
      status: "failed",
      agentId: null,
      error: "Daemon restarted before the scheduled run completed",
    });
    await service2.stop();
  });

  test("keeps schedules paused when an in-flight run finishes after pause", async () => {
    let releaseRun: (() => void) | null = null;
    const runStarted = new Promise<void>((resolve) => {
      releaseRun = resolve;
    });
    let finishRun: (() => void) | null = null;
    const runBlocked = new Promise<void>((resolve) => {
      finishRun = resolve;
    });

    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        releaseRun?.();
        await runBlocked;
        return {
          agentId: null,
          output: "finished",
        };
      },
    });

    const created = await service.create({
      prompt: "Check status",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: tempDir,
        },
      },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    const tickPromise = service.tick();
    await runStarted;

    const paused = await service.pause(created.id);
    expect(paused.status).toBe("paused");
    expect(paused.nextRunAt).toBeNull();

    finishRun?.();
    await tickPromise;

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("paused");
    expect(inspected.nextRunAt).toBeNull();
    expect(inspected.runs).toHaveLength(1);
    expect(inspected.runs[0]?.status).toBe("succeeded");
  });

  test("rejects archived target agents before loading them", async () => {
    const manager = new AgentManager({ logger: createTestLogger() });
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: manager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    await agentStorage.upsert({
      id: "archived-agent",
      provider: "claude",
      cwd: tempDir,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      lastActivityAt: now.toISOString(),
      lastUserMessageAt: null,
      title: "Archived Agent",
      labels: {},
      lastStatus: "closed",
      lastModeId: "default",
      config: {
        modeId: "default",
      },
      runtimeInfo: null,
      features: [],
      persistence: null,
      requiresAttention: false,
      attentionReason: null,
      attentionTimestamp: null,
      internal: false,
      archivedAt: "2026-01-02T00:00:00.000Z",
    });

    await expect(
      (service as unknown as ScheduleServiceInternals).executeSchedule(
        {
          id: "schedule-1",
          name: null,
          prompt: "Check archived agent",
          cadence: { type: "every", everyMs: 60_000 },
          target: {
            type: "agent",
            agentId: "archived-agent",
          },
          status: "active",
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          nextRunAt: now.toISOString(),
          lastRunAt: null,
          pausedAt: null,
          expiresAt: null,
          maxRuns: null,
          runs: [],
        },
        "run-1",
      ),
    ).rejects.toThrow("Agent archived-agent is archived");
  });

  test("defaults --every schedules to fire immediately on creation", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "every default",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
    });

    expect(created.nextRunAt).toBe(now.toISOString());
  });

  test("--every with runOnCreate=false waits the full interval", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "wait interval",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: false,
    });

    expect(created.nextRunAt).toBe("2026-01-01T00:01:00.000Z");
  });

  test("--cron defaults to the next cron slot", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "cron default",
      cadence: { type: "cron", expression: "30 9 * * *" },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
    });

    expect(created.nextRunAt).toBe("2026-01-01T09:30:00.000Z");
  });

  test("--cron with runOnCreate=true fires immediately on creation", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "cron run-now",
      cadence: { type: "cron", expression: "30 9 * * *" },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      runOnCreate: true,
    });

    expect(created.nextRunAt).toBe(now.toISOString());
  });

  test("stopping during startup releases a waiting manual request without recording a run", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });
    const { id } = await service.create({
      prompt: "manual",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    await service.recover();
    const waiting = expect(service.runOnce(id)).rejects.toThrow("stopped before dispatch");
    await service.stop();
    await waiting;
    expect((await service.inspect(id)).runs).toEqual([]);
  });

  test("runOnce waits until start() completes after recover()", async () => {
    let executed = false;
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        executed = true;
        return { agentId: null, output: "ran after start" };
      },
    });
    const { id } = await service.create({
      prompt: "wait for plugins",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    await service.recover();
    const pending = service.runOnce(id);
    await Promise.resolve();
    expect(executed).toBe(false);
    await service.start();
    onTestFinished(() => service.stop());
    const after = await pending;
    expect(executed).toBe(true);
    expect(after.runs[0]?.output).toBe("ran after start");
  });

  test("runOnce records a run without changing nextRunAt or completing the schedule", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async (schedule) => ({
        agentId: "00000000-0000-0000-0000-000000000099",
        output: `manual:${schedule.prompt}`,
      }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "manual fire",
      cadence: { type: "cron", expression: "30 9 * * *" },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      maxRuns: 1,
    });
    expect(created.nextRunAt).toBe("2026-01-01T09:30:00.000Z");

    const after = await service.runOnce(created.id);
    expect(after.nextRunAt).toBe("2026-01-01T09:30:00.000Z");
    expect(after.status).toBe("active");
    expect(after.runs).toHaveLength(1);
    expect(after.runs[0]).toMatchObject({
      status: "succeeded",
      agentId: "00000000-0000-0000-0000-000000000099",
      output: "manual:manual fire",
    });
  });

  test("update mutates cadence, prompt, name, and target fields in place", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      name: "morning",
      prompt: "first prompt",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir, modeId: "default" },
      },
    });
    expect(created.runs).toEqual([]);

    now = new Date("2026-01-01T00:00:30.000Z");
    const nextCwd = join(tempDir, "new-path");
    await mkdir(nextCwd, { recursive: true });
    const updated = await service.update({
      id: created.id,
      prompt: "second prompt",
      name: "renamed",
      cadence: { type: "every", everyMs: 5 * 60_000 },
      newAgentConfig: {
        provider: "codex",
        model: "gpt-5",
        modeId: "full-access",
        thinkingOptionId: "deep-thought",
        archiveOnFinish: false,
        isolation: "worktree",
        cwd: nextCwd,
      },
    });

    expect(updated.prompt).toBe("second prompt");
    expect(updated.name).toBe("renamed");
    expect(updated.cadence).toEqual({ type: "every", everyMs: 5 * 60_000 });
    expect(updated.target).toEqual({
      type: "new-agent",
      config: {
        provider: "codex",
        cwd: nextCwd,
        model: "gpt-5",
        modeId: "full-access",
        thinkingOptionId: "deep-thought",
        archiveOnFinish: false,
        isolation: "worktree",
      },
    });
    expect(updated.nextRunAt).toBe("2026-01-01T00:05:30.000Z");
    expect(updated.updatedAt).toBe("2026-01-01T00:00:30.000Z");
    expect(updated.createdAt).toBe(created.createdAt);
  });

  test("update switches between every and cron cadences and recomputes nextRunAt", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    expect(created.nextRunAt).toBe("2026-01-01T00:00:00.000Z");

    const cron = await service.update({
      id: created.id,
      cadence: { type: "cron", expression: "30 9 * * *" },
    });
    expect(cron.cadence).toEqual({ type: "cron", expression: "30 9 * * *" });
    expect(cron.nextRunAt).toBe("2026-01-01T09:30:00.000Z");

    const back = await service.update({
      id: created.id,
      cadence: { type: "every", everyMs: 2 * 60_000 },
    });
    expect(back.cadence).toEqual({ type: "every", everyMs: 2 * 60_000 });
    expect(back.nextRunAt).toBe("2026-01-01T00:02:00.000Z");
  });

  test("update preserves a cron cadence timezone when the new cadence omits it", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "p",
      cadence: {
        type: "cron",
        expression: "0 9 * * *",
        timezone: "America/New_York",
      },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });

    const updated = await service.update({
      id: created.id,
      cadence: { type: "cron", expression: "30 9 * * *" },
    });

    expect(updated.cadence).toEqual({
      type: "cron",
      expression: "30 9 * * *",
      timezone: "America/New_York",
    });
  });

  test("update preserves nextRunAt and run history when cadence is unchanged", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ran" }),
    });

    const created = await service.create({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();
    const after = await service.inspect(created.id);
    expect(after.runs).toHaveLength(1);

    now = new Date("2026-01-01T00:01:30.000Z");
    const updated = await service.update({ id: created.id, prompt: "new prompt" });

    expect(updated.prompt).toBe("new prompt");
    expect(updated.cadence).toEqual(created.cadence);
    expect(updated.nextRunAt).toBe(after.nextRunAt);
    expect(updated.runs).toEqual(after.runs);
    expect(updated.lastRunAt).toBe(after.lastRunAt);
  });

  test("update clears the schedule name when given an empty string", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      name: "named",
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    expect(created.name).toBe("named");

    const cleared = await service.update({ id: created.id, name: "" });
    expect(cleared.name).toBeNull();

    const renamed = await service.update({ id: created.id, name: "again" });
    expect(renamed.name).toBe("again");
  });

  test("create and update keep a trimmed description; null or empty clears it", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const target = { type: "new-agent" as const, config: { provider: "claude", cwd: tempDir } };
    const cadence = { type: "every" as const, everyMs: 60_000 };

    const created = await service.create({
      prompt: "p",
      description: "  Keeps CI green.  ",
      cadence,
      target,
    });
    expect(created.description).toBe("Keeps CI green.");
    expect((await service.inspect(created.id)).description).toBe("Keeps CI green.");
    expect(
      (await service.create({ prompt: "p", description: "  ", cadence, target })).description,
    ).toBeNull();

    const renamed = await service.update({ id: created.id, name: "renamed" });
    expect(renamed.description).toBe("Keeps CI green.");
    expect(
      (await service.update({ id: created.id, description: "Merges fixes." })).description,
    ).toBe("Merges fixes.");
    expect((await service.update({ id: created.id, description: null })).description).toBeNull();
    await service.update({ id: created.id, description: "Again." });
    expect((await service.update({ id: created.id, description: "" })).description).toBeNull();
  });

  test("createOrReplace keeps a description the repeated create omits", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const input = {
      name: "babysit",
      prompt: "p",
      cadence: { type: "every" as const, everyMs: 60_000 },
      target: { type: "new-agent" as const, config: { provider: "claude", cwd: tempDir } },
    };

    const first = await service.createOrReplace({ ...input, description: "Watches the PR." });
    const repeated = await service.createOrReplace(input);
    expect(repeated.id).toBe(first.id);
    expect(repeated.description).toBe("Watches the PR.");
    const replaced = await service.createOrReplace({ ...input, description: "Merges the PR." });
    expect(replaced.description).toBe("Merges the PR.");
  });

  test("the next run resolves a failed run that never started an agent, not one that did", async () => {
    const outcomes: Array<() => ScheduleExecutionResult> = [
      () => {
        throw new Error("provider not installed");
      },
      () => ({
        agentId: "00000000-0000-4000-8000-000000000002",
        output: "left an ask",
        attention: { reason: "plugin", message: "1 open ask" },
      }),
      () => ({ agentId: null, output: "ok" }),
    ];
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => outcomes.shift()!(),
    });
    const created = await service.create({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
      runOnCreate: false,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();
    const [failed] = (await service.inspect(created.id)).runs;
    expect(failed).toMatchObject({ status: "failed", agentId: null });
    expect(failed?.attention).toEqual({
      reason: "failed",
      message: "provider not installed",
      resolvedAt: null,
    });

    now = new Date("2026-01-01T00:02:00.000Z");
    await service.tick();
    const afterSecond = (await service.inspect(created.id)).runs;
    expect(afterSecond[0]?.attention?.resolvedAt).toBe("2026-01-01T00:02:00.000Z");
    expect(afterSecond[1]?.attention).toEqual({
      reason: "plugin",
      message: "1 open ask",
      resolvedAt: null,
    });

    now = new Date("2026-01-01T00:03:00.000Z");
    await service.tick();
    const afterThird = (await service.inspect(created.id)).runs;
    expect(afterThird).toHaveLength(3);
    expect(afterThird[0]?.attention?.resolvedAt).toBe("2026-01-01T00:02:00.000Z");
    expect(afterThird[1]?.attention?.resolvedAt).toBeNull();
  });

  test("a manual run also resolves a failed run that never started an agent", async () => {
    let calls = 0;
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        calls += 1;
        if (calls === 1) throw new Error("provider not installed");
        return { agentId: null, output: "ok" };
      },
    });
    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "p",
      cadence: { type: "cron", expression: "30 9 * * *" },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });

    await service.runOnce(created.id);
    now = new Date("2026-01-01T00:05:00.000Z");
    const after = await service.runOnce(created.id);

    expect(after.runs[0]?.attention).toEqual({
      reason: "failed",
      message: "provider not installed",
      resolvedAt: "2026-01-01T00:05:00.000Z",
    });
  });

  describe("a heartbeat's Needs you", () => {
    const heartbeatAgentId = "00000000-0000-4000-8000-000000000009";
    const blocked = (): ScheduleExecutionResult => ({
      agentId: heartbeatAgentId,
      output: null,
      attention: { reason: "permission", message: "Waiting for permission: Bash" },
    });

    /** Ticks one run per outcome and returns the service, so a test can go on from there. */
    async function startHeartbeat(input: {
      outcomes: Array<() => ScheduleExecutionResult>;
      target?: "agent" | "new-agent";
      maxRuns?: number;
    }) {
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        now: () => now,
        runner: async () => input.outcomes.shift()!(),
      });
      const created = await service.create({
        prompt: "p",
        cadence: { type: "every", everyMs: 60_000 },
        target:
          input.target === "new-agent"
            ? { type: "new-agent", config: { provider: "claude", cwd: tempDir } }
            : { type: "agent", agentId: heartbeatAgentId },
        maxRuns: input.maxRuns,
        runOnCreate: false,
      });
      const count = input.outcomes.length;
      for (let minute = 1; minute <= count; minute += 1) {
        now = new Date(`2026-01-01T00:0${minute}:00.000Z`);
        await service.tick();
      }
      return { service, id: created.id };
    }

    async function runHeartbeat(input: Parameters<typeof startHeartbeat>[0]) {
      const { service, id } = await startHeartbeat(input);
      return (await service.inspect(id)).runs;
    }

    test("clears once a later heartbeat turn finishes normally", async () => {
      const runs = await runHeartbeat({
        outcomes: [blocked, () => ({ agentId: heartbeatAgentId, output: "ok" })],
      });

      expect(runs).toHaveLength(2);
      expect(runs[0]?.attention).toEqual({
        reason: "permission",
        message: "Waiting for permission: Bash",
        resolvedAt: "2026-01-01T00:02:00.000Z",
      });
      expect(runs[1]).toMatchObject({ status: "succeeded", attention: null });
    });

    test("stays while the agent is still blocked", async () => {
      const busy = (): ScheduleExecutionResult => {
        throw new Error(`Agent ${heartbeatAgentId} already has an active run`);
      };
      const runs = await runHeartbeat({ outcomes: [blocked, busy, blocked] });

      expect(runs).toHaveLength(3);
      expect(runs[0]?.attention?.resolvedAt).toBeNull();
      expect(runs[1]).toMatchObject({ status: "failed" });
      expect(runs[2]?.attention).toMatchObject({ reason: "permission", resolvedAt: null });
    });

    test("a new-agent schedule's run with an agent stays after a later successful run", async () => {
      const runs = await runHeartbeat({
        target: "new-agent",
        outcomes: [blocked, () => ({ agentId: heartbeatAgentId, output: "ok" })],
      });

      expect(runs).toHaveLength(2);
      expect(runs[0]?.attention).toMatchObject({ reason: "permission", resolvedAt: null });
      expect(runs[1]).toMatchObject({ status: "succeeded", attention: null });
    });

    test("clears when its agent is archived", async () => {
      const { service, id } = await startHeartbeat({ outcomes: [blocked] });
      now = new Date("2026-01-01T00:05:00.000Z");

      expect(await service.completeForAgent(heartbeatAgentId)).toBe(1);

      const after = await service.inspect(id);
      expect(after.status).toBe("completed");
      expect(after.runs[0]?.attention).toEqual({
        reason: "permission",
        message: "Waiting for permission: Bash",
        resolvedAt: "2026-01-01T00:05:00.000Z",
      });
    });

    test("clears when its agent is archived after the heartbeat already ended", async () => {
      // Its last run waited on a prompt when maxRuns ended the heartbeat.
      const { service, id } = await startHeartbeat({ outcomes: [blocked], maxRuns: 1 });
      expect((await service.inspect(id)).status).toBe("completed");
      now = new Date("2026-01-01T00:05:00.000Z");

      expect(await service.completeForAgent(heartbeatAgentId)).toBe(0);

      const after = await service.inspect(id);
      expect(after.status).toBe("completed");
      expect(after.runs[0]?.attention?.resolvedAt).toBe("2026-01-01T00:05:00.000Z");
    });

    test("clears when a run finds its agent gone", async () => {
      const gone = (): ScheduleExecutionResult => {
        throw new ScheduleTargetGoneError(`Agent ${heartbeatAgentId} is archived`);
      };
      const runs = await runHeartbeat({ outcomes: [blocked, gone] });

      expect(runs).toHaveLength(2);
      expect(runs[0]?.attention?.resolvedAt).toBe("2026-01-01T00:02:00.000Z");
      expect(runs[1]).toMatchObject({
        status: "failed",
        error: `Agent ${heartbeatAgentId} is archived`,
        attention: { reason: "failed", resolvedAt: "2026-01-01T00:02:00.000Z" },
      });
    });

    test("clears when startup finds its agent gone", async () => {
      // The heartbeat's agent was never saved, as if it were deleted while the daemon was down.
      const { service, id } = await startHeartbeat({ outcomes: [blocked] });
      now = new Date("2026-01-01T00:05:00.000Z");

      await service.start();
      const after = await service.inspect(id);
      await service.stop();

      expect(after.status).toBe("completed");
      expect(after.runs[0]?.attention?.resolvedAt).toBe("2026-01-01T00:05:00.000Z");
    });

    test.each(["missing", "archived"] as const)(
      "clears on startup for a heartbeat that already ended and whose agent is %s",
      async (agentState) => {
        if (agentState === "archived") {
          await agentStorage.upsert(
            buildAgentRecord({
              id: heartbeatAgentId,
              cwd: tempDir,
              iso: now.toISOString(),
              archivedAt: "2026-01-01T00:00:30.000Z",
            }),
          );
        }
        const store = new ScheduleStore(join(tempDir, "schedules"), createTestLogger());
        const ended = await store.create({
          name: null,
          prompt: "p",
          cadence: { type: "every", everyMs: 60_000 },
          target: { type: "agent", agentId: heartbeatAgentId },
          status: "completed",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:01:00.000Z",
          nextRunAt: null,
          lastRunAt: "2026-01-01T00:01:00.000Z",
          pausedAt: null,
          expiresAt: null,
          maxRuns: 1,
          runs: [
            {
              id: "run-1",
              scheduledFor: "2026-01-01T00:01:00.000Z",
              startedAt: "2026-01-01T00:01:00.000Z",
              endedAt: "2026-01-01T00:01:00.000Z",
              status: "succeeded",
              agentId: heartbeatAgentId,
              output: null,
              error: null,
              attention: {
                reason: "permission",
                message: "Waiting for permission: Bash",
                resolvedAt: null,
              },
            },
          ],
        });
        const service = createScheduleService({
          paseoHome: tempDir,
          logger: createTestLogger(),
          agentManager: new AgentManager({ logger: createTestLogger() }),
          agentStorage,
          providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
          now: () => now,
          runner: async () => ({ agentId: heartbeatAgentId, output: "ok" }),
        });
        now = new Date("2026-01-01T00:05:00.000Z");

        await service.start();
        const after = await service.inspect(ended.id);
        await service.stop();

        expect(after.status).toBe("completed");
        expect(after.runs[0]?.attention?.resolvedAt).toBe("2026-01-01T00:05:00.000Z");
      },
    );

    test("stays when the daemon saw an open prompt, whatever plugins return", async () => {
      const client = new PromptingScheduleClient();
      const manager = new AgentManager({
        logger: createTestLogger(),
        clients: { claude: client },
        registry: agentStorage,
      });
      const agent = await manager.createAgent({ provider: "claude", cwd: tempDir }, undefined, {
        workspaceId: undefined,
      });
      await agentStorage.flush();
      let hookCalls = 0;
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: manager,
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        // The first run keeps the daemon's attention; after that a plugin says nothing is open.
        resolveRunAttention: async (input) => (hookCalls++ === 0 ? input.attention : null),
        now: () => now,
      });
      const created = await service.create({
        prompt: "p",
        cadence: { type: "every", everyMs: 60_000 },
        target: { type: "agent", agentId: agent.id },
        runOnCreate: false,
      });
      const blockRun = async (index: number) => {
        now = new Date(`2026-01-01T00:0${index + 1}:00.000Z`);
        const tick = service.tick();
        const session = await client.turn(index);
        session.ask(`perm-${index}`, `Prompt ${index}`);
        await tick;
        return session;
      };

      const first = await blockRun(0);
      await manager.respondToPermission(agent.id, "perm-0", { behavior: "allow" });
      first.complete("done");
      const turnEnded = () => !manager.hasInFlightRun(agent.id);
      await vi.waitUntil(turnEnded);
      await blockRun(1);

      const runs = (await service.inspect(created.id)).runs;
      expect(runs).toHaveLength(2);
      expect(runs[0]?.attention).toEqual({
        reason: "permission",
        message: "Waiting for permission: Prompt 0",
        resolvedAt: null,
      });
      expect(runs[1]).toMatchObject({ status: "succeeded", attention: null });
    });
  });

  test("update rejects new-agent fields on agent-target schedules", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "agent target",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: "00000000-0000-0000-0000-000000000005" },
    });

    await expect(
      service.update({
        id: created.id,
        newAgentConfig: { provider: "codex" },
      }),
    ).rejects.toThrow("only valid for new-agent target schedules");
  });

  test("update changes individual new-agent fields independently", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir, model: "sonnet", modeId: "default" },
      },
    });

    const modeOnly = await service.update({
      id: created.id,
      newAgentConfig: { modeId: "bypassPermissions" },
    });
    expect(modeOnly.target).toMatchObject({
      type: "new-agent",
      config: {
        provider: "claude",
        cwd: tempDir,
        model: "sonnet",
        modeId: "bypassPermissions",
      },
    });

    const clearModel = await service.update({
      id: created.id,
      newAgentConfig: { model: null },
    });
    if (clearModel.target.type !== "new-agent") {
      throw new Error("target type changed unexpectedly");
    }
    expect(clearModel.target.config.model).toBeUndefined();
    expect(clearModel.target.config.modeId).toBe("bypassPermissions");
  });

  test("update returns a schedule that round-trips through the store", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });

    await service.update({
      id: created.id,
      cadence: { type: "cron", expression: "0 9 * * *" },
      newAgentConfig: { provider: "codex", modeId: "full-access" },
    });

    const reloaded = await service.inspect(created.id);
    expect(reloaded.cadence).toEqual({ type: "cron", expression: "0 9 * * *" });
    expect(reloaded.target).toEqual({
      type: "new-agent",
      config: {
        provider: "codex",
        cwd: tempDir,
        modeId: "full-access",
      },
    });
  });

  test("runOnce rejects completed schedules", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "one-shot",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
      maxRuns: 1,
    });
    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    await expect(service.runOnce(created.id)).rejects.toThrow("already completed");
  });

  test("completeForAgent completes only schedules targeting that agent", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const targetAgentId = "11111111-1111-4111-8111-111111111111";
    const otherAgentId = "22222222-2222-4222-8222-222222222222";

    const targeted = await service.create({
      prompt: "ping the doomed agent",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: targetAgentId },
    });
    const otherTargeted = await service.create({
      prompt: "ping the other agent",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: otherAgentId },
    });
    const newAgentSchedule = await service.create({
      prompt: "spawn a fresh agent",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: { provider: "claude", cwd: tempDir },
      },
    });

    now = new Date("2026-01-01T00:05:00.000Z");
    const completed = await service.completeForAgent(targetAgentId);
    expect(completed).toBe(1);

    const remaining = await service.list();
    expect(remaining.map((schedule) => schedule.id).sort()).toEqual(
      [targeted.id, otherTargeted.id, newAgentSchedule.id].sort(),
    );

    const doomed = await service.inspect(targeted.id);
    expect(doomed.status).toBe("completed");
    expect(doomed.nextRunAt).toBeNull();
    expect(doomed.updatedAt).toBe("2026-01-01T00:05:00.000Z");

    expect((await service.inspect(otherTargeted.id)).status).toBe("active");
    expect((await service.inspect(newAgentSchedule.id)).status).toBe("active");
  });

  test("startup sweep completes agent-target schedules whose agent is gone", async () => {
    const missingAgentId = "44444444-4444-4444-8444-444444444444";
    const archivedAgentId = "55555555-5555-4555-8555-555555555555";
    const liveAgentId = "66666666-6666-4666-8666-666666666666";

    await agentStorage.upsert(
      buildAgentRecord({
        id: archivedAgentId,
        cwd: tempDir,
        iso: now.toISOString(),
        archivedAt: "2026-01-01T00:00:30.000Z",
      }),
    );
    await agentStorage.upsert(
      buildAgentRecord({ id: liveAgentId, cwd: tempDir, iso: now.toISOString() }),
    );

    const service1 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const missing = await service1.create({
      prompt: "ping missing",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: missingAgentId },
    });
    const archived = await service1.create({
      prompt: "ping archived",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: archivedAgentId },
    });
    const live = await service1.create({
      prompt: "ping live",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: liveAgentId },
    });
    const newAgent = await service1.create({
      prompt: "spawn fresh",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    const pausedMissing = await service1.create({
      prompt: "paused ping missing",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1" },
    });
    await service1.pause(pausedMissing.id);
    const pausedLive = await service1.create({
      prompt: "paused ping live",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: liveAgentId },
    });
    await service1.pause(pausedLive.id);
    const expired = await service1.create({
      prompt: "Expired check",
      cadence: { type: "every", everyMs: 60_000 },
      expiresAt: "2026-01-01T00:01:00.000Z",
      target: { type: "agent", agentId: liveAgentId },
    });

    now = new Date("2026-01-01T00:10:00.000Z");
    const replacementManager = new AgentManager({ logger: createTestLogger() });
    const service2 = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: replacementManager,
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    await service2.start();
    await service2.stop();

    expect((await service2.inspect(missing.id)).status).toBe("completed");
    expect((await service2.inspect(missing.id)).nextRunAt).toBeNull();
    expect((await service2.inspect(archived.id)).status).toBe("completed");
    expect((await service2.inspect(live.id)).status).toBe("active");
    expect((await service2.inspect(newAgent.id)).status).toBe("active");
    expect((await service2.inspect(expired.id)).status).toBe("completed");
    expect(replacementManager.getAgentBackgroundWorkSummary(missingAgentId)).toBeUndefined();
    expect(replacementManager.getAgentBackgroundWorkSummary(archivedAgentId)).toBeUndefined();
    expect(replacementManager.listAgentBackgroundWork(liveAgentId)).toEqual([
      expect.objectContaining({ id: `heartbeat:${live.id}`, startedAt: live.createdAt }),
    ]);
    // Paused schedules are swept too when their agent is gone, but survive when it lives.
    expect((await service2.inspect(pausedMissing.id)).status).toBe("completed");
    expect((await service2.inspect(pausedLive.id)).status).toBe("paused");
  });

  test("completes the schedule when a scheduled run reports the target is gone", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        throw new ScheduleTargetGoneError("Agent 77777777-7777-4777-8777-777777777777 is archived");
      },
    });

    const created = await service.create({
      prompt: "ping gone target",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: "77777777-7777-4777-8777-777777777777" },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("completed");
    expect(inspected.nextRunAt).toBeNull();
    expect(inspected.runs).toHaveLength(1);
    expect(inspected.runs[0]?.status).toBe("failed");
    expect(inspected.runs[0]?.error).toBe("Agent 77777777-7777-4777-8777-777777777777 is archived");
  });

  test("does not resurrect nextRunAt when the schedule completes during an in-flight run", async () => {
    const agentId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    let service!: ScheduleService;
    service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        // Simulate the agent being archived mid-run: the archive callback
        // completes the schedule before this run finishes.
        await service.completeForAgent(agentId);
        return { agentId: null, output: "ok" };
      },
    });

    const created = await service.create({
      prompt: "ping",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("completed");
    expect(inspected.nextRunAt).toBeNull();
    expect(inspected.runs[0]?.status).toBe("succeeded");
  });

  test("keeps the schedule active when a run fails for a transient reason", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => {
        throw new Error("network blip");
      },
    });

    const created = await service.create({
      prompt: "ping flaky target",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: "88888888-8888-4888-8888-888888888888" },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("active");
    expect(inspected.nextRunAt).toBe("2026-01-01T00:02:00.000Z");
    expect(inspected.runs[0]?.status).toBe("failed");
    expect(inspected.runs[0]?.error).toBe("network blip");
  });

  // chmod cannot make a directory unwritable on Windows or for root.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "fires again after a tick whose run could not be recorded",
    async () => {
      const service = createScheduleService({
        paseoHome: tempDir,
        logger: createTestLogger(),
        agentManager: new AgentManager({ logger: createTestLogger() }),
        agentStorage,
        providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
        now: () => now,
        runner: async () => ({ agentId: null, output: "ran" }),
      });

      const created = await service.create({
        prompt: "ping target",
        cadence: { type: "every", everyMs: 60_000 },
        target: { type: "agent", agentId: "88888888-8888-4888-8888-888888888888" },
      });

      const schedulesDir = join(tempDir, "schedules");
      now = new Date("2026-01-01T00:01:00.000Z");
      await chmod(schedulesDir, 0o555);
      try {
        await expect(service.tick()).rejects.toThrow();
      } finally {
        await chmod(schedulesDir, 0o755);
      }

      await service.tick();

      const inspected = await service.inspect(created.id);
      expect(inspected.runs).toHaveLength(1);
      expect(inspected.runs[0]?.status).toBe("succeeded");
      expect(inspected.nextRunAt).toBe("2026-01-01T00:02:00.000Z");
    },
  );

  test("completes the schedule when a scheduled run targets an archived agent", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const archivedAgentId = "99999999-9999-4999-8999-999999999999";
    await agentStorage.upsert(
      buildAgentRecord({
        id: archivedAgentId,
        cwd: tempDir,
        iso: now.toISOString(),
        archivedAt: "2026-01-01T00:00:30.000Z",
      }),
    );

    const created = await service.create({
      prompt: "ping archived target",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: archivedAgentId },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("completed");
    expect(inspected.nextRunAt).toBeNull();
    expect(inspected.runs[0]?.status).toBe("failed");
    expect(inspected.runs[0]?.error).toContain("is archived");
  });

  test("completes the schedule when a scheduled run targets a missing agent", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const created = await service.create({
      prompt: "ping missing target",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("completed");
    expect(inspected.nextRunAt).toBeNull();
    expect(inspected.runs[0]?.status).toBe("failed");
  });

  test("completes the schedule when a new-agent run's cwd no longer exists", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const deletedWorktree = join(tempDir, "deleted-worktree");
    await mkdir(deletedWorktree, { recursive: true });
    const created = await service.create({
      prompt: "spawn in a deleted dir",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: deletedWorktree,
          providerOptions: { allowedTools: ["Read"] },
        },
      },
    });
    await rm(deletedWorktree, { recursive: true, force: true });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("completed");
    expect(inspected.nextRunAt).toBeNull();
    expect(inspected.runs[0]?.status).toBe("failed");
    expect(inspected.runs[0]?.error).toContain("no longer exists");
  });

  test("keeps the schedule active when a real run fails for a non-gone reason", async () => {
    // No providers registered: the agent exists and is live, but loading it fails
    // with a plain error (not ScheduleTargetGoneError), so the schedule must retry.
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    const agentId = "12121212-1212-4121-8121-121212121212";
    await agentStorage.upsert(
      buildAgentRecord({ id: agentId, cwd: tempDir, iso: now.toISOString() }),
    );

    const created = await service.create({
      prompt: "ping live but unavailable",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();

    const inspected = await service.inspect(created.id);
    expect(inspected.status).toBe("active");
    expect(inspected.nextRunAt).toBe("2026-01-01T00:02:00.000Z");
    expect(inspected.runs[0]?.status).toBe("failed");
    expect(inspected.runs[0]?.error).toContain("unavailable provider");
  });

  test("runOnce completes the schedule when the target is gone", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
    });

    await service.start();
    onTestFinished(() => service.stop());
    const created = await service.create({
      prompt: "manual ping gone target",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: "13131313-1313-4131-8131-131313131313" },
    });

    const after = await service.runOnce(created.id);
    expect(after.status).toBe("completed");
    expect(after.nextRunAt).toBeNull();
    expect(after.runs).toHaveLength(1);
    expect(after.runs[0]?.status).toBe("failed");
  });

  test("createOrReplace updates the matching schedule in place instead of duplicating", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const agentId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const first = await service.createOrReplace({
      name: "babysit-pr PR 1112",
      prompt: "watch the build",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId },
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();
    expect((await service.inspect(first.id)).runs).toHaveLength(1);
    await service.pause(first.id);

    now = new Date("2026-01-01T00:02:00.000Z");
    const second = await service.createOrReplace({
      name: "babysit-pr PR 1112",
      prompt: "watch the build v2",
      cadence: { type: "cron", expression: "30 9 * * *" },
      target: { type: "agent", agentId },
    });

    expect(second.id).toBe(first.id);
    expect(second.status).toBe("active");
    expect(second.prompt).toBe("watch the build v2");
    expect(second.cadence).toEqual({ type: "cron", expression: "30 9 * * *" });
    expect(second.nextRunAt).toBe("2026-01-01T09:30:00.000Z");
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.runs).toHaveLength(1);
    expect(await service.list()).toHaveLength(1);
  });

  test("createOrReplace preserves an existing cron timezone when replacement omits timezone", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const agentId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const first = await service.createOrReplace({
      name: "timezone-aware cron",
      prompt: "watch the build",
      cadence: { type: "cron", expression: "0 9 * * *", timezone: "America/New_York" },
      target: { type: "agent", agentId },
    });

    const second = await service.createOrReplace({
      name: "timezone-aware cron",
      prompt: "watch the build v2",
      cadence: { type: "cron", expression: "30 9 * * *" },
      target: { type: "agent", agentId },
    });

    expect(second.id).toBe(first.id);
    expect(second.cadence).toEqual({
      type: "cron",
      expression: "30 9 * * *",
      timezone: "America/New_York",
    });
    expect(await service.list()).toHaveLength(1);
  });

  test("createOrReplace creates a sibling when name, target, or completion differ", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const agentA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const agentB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

    await service.createOrReplace({
      name: "dup",
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agentA },
    });
    await service.createOrReplace({
      name: "other",
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agentA },
    });
    await service.createOrReplace({
      name: "dup",
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agentB },
    });

    const done = await service.createOrReplace({
      name: "done",
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agentA },
      maxRuns: 1,
    });
    now = new Date("2026-01-01T00:01:00.000Z");
    await service.tick();
    expect((await service.inspect(done.id)).status).toBe("completed");

    const redone = await service.createOrReplace({
      name: "done",
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId: agentA },
    });
    expect(redone.id).not.toBe(done.id);

    expect(await service.list()).toHaveLength(5);
  });

  test("createOrReplace never dedups anonymous schedules", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const agentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    await service.createOrReplace({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId },
    });
    await service.createOrReplace({
      prompt: "p",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId },
    });

    expect(await service.list()).toHaveLength(2);
  });

  test("createOrReplace matches new-agent targets by config", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const first = await service.createOrReplace({
      name: "nightly",
      prompt: "audit",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    const second = await service.createOrReplace({
      name: "nightly",
      prompt: "audit v2",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    expect(second.id).toBe(first.id);
    expect(await service.list()).toHaveLength(1);

    const subCwd = join(tempDir, "sub");
    await mkdir(subCwd, { recursive: true });
    const third = await service.createOrReplace({
      name: "nightly",
      prompt: "audit elsewhere",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: subCwd } },
    });
    expect(third.id).not.toBe(first.id);
    expect(await service.list()).toHaveLength(2);
  });

  test("concurrent createOrReplace first creates share one schedule", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const firstPromise = service.createOrReplace({
      name: "nightly race",
      prompt: "audit",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });
    const secondPromise = service.createOrReplace({
      name: "nightly race",
      prompt: "audit",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    });

    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(second.id).toBe(first.id);
    expect(await service.list()).toHaveLength(1);
  });

  test("createOrReplace dedups new-agent targets regardless of config key order", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    // The stored config is round-tripped through the Zod schema (schema key
    // order); this incoming literal deliberately uses a different key order.
    const first = await service.createOrReplace({
      name: "nightly",
      prompt: "audit",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: tempDir,
          providerOptions: { allowedTools: ["Read"] },
          title: "nightly job",
        },
      },
    });
    const second = await service.createOrReplace({
      name: "nightly",
      prompt: "audit v2",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: tempDir,
          providerOptions: { allowedTools: ["Read"] },
          title: "nightly job",
        },
      },
    });

    expect(second.id).toBe(first.id);
    expect(await service.list()).toHaveLength(1);
  });

  test("createOrReplace refreshes archive on finish without duplicating the schedule", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const createNightly = (archiveOnFinish?: boolean) =>
      service.createOrReplace({
        name: "nightly",
        prompt: "audit",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: {
            provider: "claude",
            cwd: tempDir,
            ...(archiveOnFinish === undefined ? {} : { archiveOnFinish }),
          },
        },
      });

    const omitted = await createNightly();
    const archived = await createNightly(true);
    const kept = await createNightly(false);

    expect([archived.id, kept.id]).toEqual([omitted.id, omitted.id]);
    const schedules = await service.list();
    expect(schedules).toHaveLength(1);
    expect(schedules[0]?.target).toMatchObject({ config: { archiveOnFinish: false } });
  });

  test("createOrReplace keeps a saved archive on finish when the repeated create omits it", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const nightly = {
      name: "nightly",
      prompt: "audit",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "new-agent", config: { provider: "claude", cwd: tempDir } },
    } satisfies CreateScheduleInput;

    const created = await service.createOrReplace(nightly);
    await service.update({ id: created.id, newAgentConfig: { archiveOnFinish: false } });
    const repeated = await service.createOrReplace(nightly);

    expect(repeated.id).toBe(created.id);
    expect(repeated.target).toMatchObject({ config: { archiveOnFinish: false } });
  });

  test("createOrReplace prefers the schedule whose archive on finish matches exactly", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });
    const nightly = (archiveOnFinish?: boolean) =>
      ({
        name: "nightly",
        prompt: "audit",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: {
            provider: "claude",
            cwd: tempDir,
            ...(archiveOnFinish === undefined ? {} : { archiveOnFinish }),
          },
        },
      }) satisfies CreateScheduleInput;

    // Hosts can already hold same-named schedules that differ only in this
    // option, because plain create does not deduplicate by name.
    const kept = await service.create(nightly(false));
    const archived = await service.create(nightly(true));
    const omitted = await service.create(nightly());

    expect((await service.createOrReplace(nightly())).id).toBe(omitted.id);
    expect((await service.createOrReplace(nightly(true))).id).toBe(archived.id);
    expect((await service.createOrReplace(nightly(false))).id).toBe(kept.id);
    expect(await service.list()).toHaveLength(3);
  });

  test("completeForAgent skips schedules that are already completed", async () => {
    const service = createScheduleService({
      paseoHome: tempDir,
      logger: createTestLogger(),
      agentManager: new AgentManager({ logger: createTestLogger() }),
      agentStorage,
      providerSnapshotManager: NO_UNATTENDED_SCHEDULE_POLICY,
      now: () => now,
      runner: async () => ({ agentId: null, output: "ok" }),
    });

    const agentId = "33333333-3333-4333-8333-333333333333";
    await service.create({
      prompt: "already done",
      cadence: { type: "every", everyMs: 60_000 },
      target: { type: "agent", agentId },
      maxRuns: 1,
    });

    now = new Date("2026-01-01T00:01:00.000Z");
    expect(await service.completeForAgent(agentId)).toBe(1);
    expect(await service.completeForAgent(agentId)).toBe(0);
  });
});
