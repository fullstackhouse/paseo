import { expect, test, vi } from "vitest";
import { mkdtemp, rm, mkdir, writeFile, readdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { AgentStorage, parseStoredAgentRecord } from "../agent-storage.js";
import { createTestLogger } from "../../../test-utils/test-logger.js";
import { readPersistedConfig } from "../../persisted-config.js";
import { createRestartRecovery, LIVE_WORK_REMOVAL_GRACE_MS } from "./index.js";

async function withAgents(
  agents: ReadonlyArray<{ id: string; lastStatus: "running" | "idle"; archivedAt?: string }>,
  body: (storage: AgentStorage) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    for (const agent of agents) {
      await storage.upsert(
        parseStoredAgentRecord({
          provider: "codex",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...agent,
        }),
      );
    }
    await body(storage);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("recovery saves intent before normalization, clears before dispatch, and resumes each agent independently", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    for (const [id, lastStatus] of [
      ["broken", "running"],
      ["stuck", "running"],
      ["working", "running"],
      ["idle", "idle"],
      ["initializing", "initializing"],
    ] as const) {
      await storage.upsert(
        parseStoredAgentRecord({
          id,
          lastStatus,
          provider: "codex",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      );
    }
    const dispatched: string[] = [];
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Continue verbatim.\n" }),
      eligible: async () => true,
      dispatch: async (id, prompt) => {
        expect((await storage.get(id))?.resumeOnStartup).toBe(false);
        if (id === "broken") throw new Error("unavailable");
        if (id === "stuck") return new Promise(() => {});
        dispatched.push(id + prompt);
      },
      report: () => {},
    });
    await recovery.prepareStartup();
    expect((await storage.get("working"))?.resumeOnStartup).toBe(true);
    expect((await storage.get("working"))?.lastStatus).toBe("closed");
    recovery.resumePending();
    const running = new AbortController().signal;
    await recovery.waitForResume("broken", running);
    await recovery.waitForResume("working", running);
    await recovery.waitForResume("idle", running);
    // The configured prompt comes first, unchanged; the restart note follows even with no work listed.
    expect(dispatched).toEqual([
      "workingContinue verbatim.\n\n\n" +
        "The Paseo daemon restarted, which stops anything you were running in the background " +
        "(shells, monitors, subagents).\n" +
        "Check what you still need and restart it.",
    ]);
    const stopped = new AbortController();
    stopped.abort();
    await expect(recovery.waitForResume("stuck", stopped.signal)).rejects.toBeDefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("opt-out consumes pending recovery and excludes archived, private, owned and archived-workspace agents", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    for (const extra of [
      { id: "running" },
      { id: "archived", archivedAt: "today" },
      { id: "private", internal: true },
      { id: "owned", owner: { kind: "daemon", daemonId: "hub", executionId: "run" } },
      { id: "workspace", workspaceId: "archived" },
    ]) {
      await storage.upsert(
        parseStoredAgentRecord({
          lastStatus: "running",
          provider: "codex",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...extra,
        }),
      );
    }
    let enabled = true;
    const dispatched: string[] = [];
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled, prompt: "Resume working." }),
      eligible: async (record) => record.workspaceId !== "archived",
      dispatch: async (id) => {
        dispatched.push(id);
      },
      report: () => {},
    });
    await recovery.captureRunningAgents();
    expect((await storage.get("running"))?.resumeOnStartup).toBe(true);
    expect((await storage.get("running"))?.interruptedAt).toBeUndefined();
    enabled = false;
    await recovery.prepareStartup();
    enabled = true;
    recovery.resumePending();
    expect(dispatched).toEqual([]);
    expect((await storage.listAll()).every((record) => !record.resumeOnStartup)).toBe(true);
    expect((await storage.get("running"))?.interruptedAt).toEqual(expect.any(String));
    expect((await storage.get("archived"))?.interruptedAt).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("startup recovery rewrites only records whose recovery state changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    for (const extra of [
      { id: "running", lastStatus: "running" },
      { id: "initializing", lastStatus: "initializing" },
      { id: "pending-closed", lastStatus: "closed", resumeOnStartup: true },
      { id: "stale-intent", lastStatus: "closed", resumeOnStartup: true, archivedAt: "today" },
      { id: "idle", lastStatus: "idle" },
      { id: "closed", lastStatus: "closed", resumeOnStartup: false },
      { id: "archived", lastStatus: "closed", archivedAt: "today" },
    ]) {
      await storage.upsert(
        parseStoredAgentRecord({
          provider: "codex",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...extra,
        }),
      );
    }
    const written: string[] = [];
    storage.onRecordChange((change) => {
      if (change.next) written.push(change.next.id);
    });
    const dispatched: string[] = [];
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async (id) => {
        dispatched.push(id);
      },
      report: () => {},
    });
    await recovery.prepareStartup();
    expect(written.sort()).toEqual(["initializing", "running", "stale-intent"]);
    expect((await storage.get("running"))?.lastStatus).toBe("closed");
    expect((await storage.get("running"))?.resumeOnStartup).toBe(true);
    expect((await storage.get("initializing"))?.lastStatus).toBe("closed");
    expect((await storage.get("pending-closed"))?.resumeOnStartup).toBe(true);
    expect((await storage.get("stale-intent"))?.resumeOnStartup).toBe(false);
    recovery.resumePending();
    const signal = new AbortController().signal;
    await recovery.waitForResume("pending-closed", signal);
    await recovery.waitForResume("running", signal);
    expect(dispatched.sort()).toEqual(["pending-closed", "running"]);
    expect((await storage.get("pending-closed"))?.resumeOnStartup).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const bashAvailable =
  process.platform !== "win32" &&
  spawnSync("bash", ["-c", "true"], { stdio: "ignore" }).status === 0;
for (const seeder of ["setup", "shell", "setup-bom"] as const) {
  test.skipIf(seeder === "shell" && !bashAvailable)(
    `${seeder} seed never dispatches copied running or pending agents and excludes automation`,
    async () => {
      const root = await mkdtemp(join(tmpdir(), "inert-seed-"));
      try {
        const source = join(root, "source");
        const targetRoot = join(root, "target");
        const target = join(targetRoot, ".dev/paseo-home");
        const storage = new AgentStorage(join(root, "source-records"), createTestLogger());
        for (const [id, lastStatus, resumeOnStartup] of [
          ["live", "running", false],
          ["crashed", "running", true],
          ["stopped", "closed", true],
        ] as const) {
          await storage.upsert(
            parseStoredAgentRecord({
              id,
              lastStatus,
              resumeOnStartup,
              provider: "codex",
              cwd: root,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }),
          );
        }
        await storage.flush();
        await mkdir(source, { recursive: true });
        await symlink(
          join(root, "source-records"),
          join(source, "agents"),
          process.platform === "win32" ? "junction" : "dir",
        );
        await mkdir(join(source, "schedules"), { recursive: true });
        await writeFile(join(source, "schedules", "schedule.json"), '{"kind":"scheduled"}');
        await writeFile(join(source, "schedules", "heartbeat.json"), '{"kind":"heartbeat"}');
        await writeFile(
          join(source, "config.json"),
          (seeder === "setup-bom" ? "\uFEFF" : "") +
            JSON.stringify({
              version: 1,
              agents: { resumeOnStartup: true, resumePrompt: "Continue" },
            }),
        );
        const repo = fileURLToPath(new URL("../../../../../../", import.meta.url));
        const env = {
          ...process.env,
          PASEO_SOURCE_CHECKOUT_PATH: join(root, "checkout"),
          PASEO_WORKTREE_PATH: targetRoot,
          PASEO_DEV_SEED_HOME: source,
          PASEO_HOME: target,
        };
        if (seeder !== "shell")
          execFileSync(process.execPath, [join(repo, "scripts/seed-worktree-dev-state.mjs")], {
            env,
          });
        else {
          const linkedRepo = join(root, "linked-checkout");
          await symlink(repo, linkedRepo, "dir");
          execFileSync("bash", [join(linkedRepo, "scripts/dev-home.sh")], { env });
        }
        expect((await readdir(target)).sort()).toEqual(["agents", "config.json"]);
        const config = readPersistedConfig(target);
        const copied = new AgentStorage(join(target, "agents"), createTestLogger());
        const dispatched: string[] = [];
        const recovery = createRestartRecovery({
          storage: copied,
          settings: () => ({
            enabled: config.agents?.resumeOnStartup === true,
            prompt: "Continue",
          }),
          eligible: async () => true,
          dispatch: async (id) => {
            dispatched.push(id);
          },
          report: () => {},
        });
        await recovery.prepareStartup();
        recovery.resumePending();
        for (const record of await copied.listAll())
          await recovery.waitForResume(record.id, new AbortController().signal);
        expect(dispatched).toEqual([]);
        expect((await copied.listAll()).map((r) => [r.lastStatus, r.resumeOnStartup])).toEqual([
          ["closed", false],
          ["closed", false],
          ["closed", false],
        ]);
        expect(readPersistedConfig(source).agents?.resumeOnStartup).toBe(true);
        const unchangedSource = new AgentStorage(join(root, "source-records"), createTestLogger());
        expect((await unchangedSource.get("live"))?.lastStatus).toBe("running");
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );
}

test("seeding skips an existing home without reading invalid source config", async () => {
  const root = await mkdtemp(join(tmpdir(), "seed-skip-"));
  try {
    const source = join(root, "source");
    const targetRoot = join(root, "target");
    const target = join(targetRoot, ".dev/paseo-home");
    await mkdir(source, { recursive: true });
    await mkdir(target, { recursive: true });
    await writeFile(join(source, "config.json"), "invalid JSON");
    await writeFile(join(target, "keep.json"), "{}");
    const repo = fileURLToPath(new URL("../../../../../../", import.meta.url));
    execFileSync(process.execPath, [join(repo, "scripts/seed-worktree-dev-state.mjs")], {
      env: {
        ...process.env,
        PASEO_SOURCE_CHECKOUT_PATH: join(root, "checkout"),
        PASEO_WORKTREE_PATH: targetRoot,
        PASEO_DEV_SEED_HOME: source,
        PASEO_DEV_RESET_HOME: "0",
      },
    });
    expect(await readdir(target)).toEqual(["keep.json"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// FSH fork: systemd's default KillMode signals the provider with the daemon, so its work is gone
// from memory before shutdown runs; a crash or SIGKILL skips shutdown entirely.
async function withLiveWorkAgent(
  run: (input: {
    storage: AgentStorage;
    root: string;
    work: { current: string[] };
    start(): ReturnType<typeof createRestartRecovery>;
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  try {
    const storage = new AgentStorage(root, createTestLogger());
    await storage.upsert(
      parseStoredAgentRecord({
        id: "waiting",
        lastStatus: "idle",
        provider: "claude",
        cwd: root,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    );
    const work = { current: ["Background shell: Run the 1M benchmark"] };
    const start = () =>
      createRestartRecovery({
        storage,
        settings: () => ({ enabled: true, prompt: "Resume working." }),
        eligible: async () => true,
        dispatch: async () => {},
        report: (_id, error) => {
          throw error;
        },
        liveWork: () => work.current,
      });
    await run({ storage, root, work, start });
  } finally {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  }
}

test("willResume names the agents startup picked, each until its resume settles", async () => {
  await withAgents(
    [
      { id: "working", lastStatus: "running" },
      { id: "stuck", lastStatus: "running" },
      { id: "idle", lastStatus: "idle" },
      { id: "archived", lastStatus: "running", archivedAt: "today" },
    ],
    async (storage) => {
      const recovery = createRestartRecovery({
        storage,
        settings: () => ({ enabled: true, prompt: "Resume working." }),
        eligible: async () => true,
        dispatch: async (id) => (id === "stuck" ? new Promise(() => {}) : undefined),
        report: () => {},
      });
      expect(recovery.willResume("working")).toBe(false);

      await recovery.prepareStartup();
      expect(["working", "stuck", "idle", "archived"].map(recovery.willResume)).toEqual([
        true,
        true,
        false,
        false,
      ]);

      recovery.resumePending();
      await recovery.waitForResume("working", new AbortController().signal);
      expect(recovery.willResume("working")).toBe(false);
      expect(recovery.willResume("stuck")).toBe(true);
    },
  );
});

test("willResume names the agents the shutdown capture marked for the next start", async () => {
  await withAgents(
    [
      { id: "running", lastStatus: "running" },
      { id: "idle", lastStatus: "idle" },
      { id: "archived", lastStatus: "running", archivedAt: "today" },
    ],
    async (storage) => {
      const recovery = createRestartRecovery({
        storage,
        settings: () => ({ enabled: true, prompt: "Resume working." }),
        eligible: async () => true,
        dispatch: async () => {},
        report: () => {},
      });
      await recovery.captureRunningAgents();
      expect(["running", "idle", "archived"].map(recovery.willResume)).toEqual([
        true,
        false,
        false,
      ]);
    },
  );
});

test("willResume names no agent with resume off", async () => {
  await withAgents([{ id: "running", lastStatus: "running" }], async (storage) => {
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: false, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async () => {},
      report: () => {},
    });
    await recovery.prepareStartup();
    expect(recovery.willResume("running")).toBe(false);
    // prepareStartup closed it; a turn started since makes it running again.
    await storage.upsert({ ...(await storage.get("running"))!, lastStatus: "running" });
    await recovery.captureRunningAgents();
    expect(recovery.willResume("running")).toBe(false);
  });
});

test("a startup resume still pending at shutdown is not resumed by the next start", async () => {
  await withAgents([{ id: "stuck", lastStatus: "running" }], async (storage) => {
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: () => new Promise(() => {}),
      report: () => {},
    });
    await recovery.prepareStartup();
    recovery.resumePending();
    await vi.waitFor(async () => expect((await storage.get("stuck"))?.resumeOnStartup).toBe(false));

    await recovery.captureRunningAgents();
    expect(recovery.willResume("stuck")).toBe(false);
  });
});

// FSH: limit-resume owns an agent waiting on a usage limit; resuming it here too would send twice.
test("an idle agent waiting on a usage limit is left to limit-resume", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    const now = new Date().toISOString();
    await storage.upsert(
      parseStoredAgentRecord({
        id: "limited",
        lastStatus: "idle",
        resumeOnStartup: true,
        limitWait: { account: "claude:x", since: now, retryAt: now },
        provider: "claude",
        cwd: root,
        createdAt: now,
        updatedAt: now,
      }),
    );
    const dispatched: string[] = [];
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async (id) => {
        dispatched.push(id);
      },
      report: () => {},
    });
    await recovery.prepareStartup();
    recovery.resumePending();
    await recovery.waitForResume("limited", new AbortController().signal);
    expect(dispatched).toEqual([]);
    expect(await storage.get("limited")).toMatchObject({
      resumeOnStartup: false,
      limitWait: { account: "claude:x" },
    });
    expect((await storage.get("limited"))?.interruptedAt).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a limit-waiting agent caught mid-turn at shutdown is resumed by restart recovery instead", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    const now = new Date().toISOString();
    for (const [id, lastStatus] of [
      ["working", "running"],
      ["waiting", "idle"],
    ] as const) {
      await storage.upsert(
        parseStoredAgentRecord({
          id,
          lastStatus,
          limitWait: { account: "claude:x", since: now, retryAt: now },
          provider: "claude",
          cwd: root,
          createdAt: now,
          updatedAt: now,
        }),
      );
    }
    const dispatched: string[] = [];
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async (id) => {
        dispatched.push(id);
      },
      report: () => {},
    });
    await recovery.captureRunningAgents();
    expect(await storage.get("working")).toMatchObject({ resumeOnStartup: true });
    expect((await storage.get("working"))?.limitWait).toBeUndefined();
    expect((await storage.get("waiting"))?.limitWait).toBeDefined();
    await recovery.prepareStartup();
    recovery.resumePending();
    await recovery.waitForResume("working", new AbortController().signal);
    expect(dispatched).toEqual(["working"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// FSH: a limit-waiting agent's killed background work isn't lost; limit-resume lists it.
test("killed background work of a limit-waiting agent is kept for its limit resume", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    const now = new Date().toISOString();
    const limitWait = { account: "claude:x", since: now, retryAt: now };
    for (const [id, liveWork] of [
      ["crashed", ["Monitor: Watch the deploy"]],
      ["stopped", undefined],
    ] as const) {
      await storage.upsert(
        parseStoredAgentRecord({
          id,
          lastStatus: "idle",
          limitWait,
          ...(liveWork ? { liveWork } : {}),
          provider: "claude",
          cwd: root,
          createdAt: now,
          updatedAt: now,
        }),
      );
    }
    const dispatched: string[] = [];
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async (id) => {
        dispatched.push(id);
      },
      report: () => {},
      liveWork: (id) => (id === "stopped" ? ["Background shell: build"] : []),
    });
    // Graceful stop: the idle limit-waiting agent's live shell is recorded as killed.
    await recovery.captureRunningAgents();
    expect(await storage.get("stopped")).toMatchObject({
      limitWait,
      interruptedWork: ["Background shell: build"],
    });
    expect((await storage.get("stopped"))?.resumeOnStartup).toBeFalsy();
    // Startup after a crash: saved live work becomes interrupted work, the wait stays.
    await recovery.prepareStartup();
    recovery.resumePending();
    expect(await storage.get("crashed")).toMatchObject({
      limitWait,
      interruptedWork: ["Monitor: Watch the deploy"],
    });
    expect((await storage.get("crashed"))?.liveWork).toBeUndefined();
    expect(dispatched).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("after a crash, a limit-waiting agent's saved live work is kept; owned agents are skipped", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    const now = new Date().toISOString();
    const limitWait = { account: "claude:x", since: now, retryAt: now };
    for (const [id, extra] of [
      ["mine", {}],
      ["owned", { owner: { kind: "daemon", daemonId: "hub", executionId: "run" } }],
    ] as const) {
      await storage.upsert(
        parseStoredAgentRecord({
          id,
          lastStatus: "idle",
          limitWait,
          liveWork: ["Monitor: Watch the deploy"],
          provider: "claude",
          cwd: root,
          createdAt: now,
          updatedAt: now,
          ...extra,
        }),
      );
    }
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: false, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async () => {},
      report: () => {},
    });
    // No graceful capture: straight to startup, as after a crash.
    await recovery.prepareStartup();
    expect(await storage.get("mine")).toMatchObject({
      limitWait,
      interruptedWork: ["Monitor: Watch the deploy"],
    });
    expect((await storage.get("mine"))?.liveWork).toBeUndefined();
    expect((await storage.get("owned"))?.interruptedWork).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("after a crash, a limit-waiting agent that was running is recovered like any running agent", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    const now = new Date().toISOString();
    await storage.upsert(
      parseStoredAgentRecord({
        id: "resumed-by-hand",
        lastStatus: "running",
        limitWait: { account: "claude:x", since: now, retryAt: now },
        provider: "claude",
        cwd: root,
        createdAt: now,
        updatedAt: now,
      }),
    );
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: false, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async () => {},
      report: () => {},
    });
    await recovery.prepareStartup();
    expect(await storage.get("resumed-by-hand")).toMatchObject({
      interruptedAt: expect.any(String),
      lastStatus: "closed",
    });
    expect((await storage.get("resumed-by-hand"))?.limitWait).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// FSH fork: interruptedAt feeds the app's Resume all callout, only for agents not auto-resumed.
test("marks eligible running agents interrupted on shutdown and after a crash, with recovery off", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    async function seed(extra: Record<string, unknown>) {
      await storage.upsert(
        parseStoredAgentRecord({
          lastStatus: "running",
          provider: "codex",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...extra,
        }),
      );
    }
    await seed({ id: "stopped" });
    await seed({ id: "idle", lastStatus: "idle" });
    await seed({ id: "private", internal: true });
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: false, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async () => {},
      report: () => {},
    });
    await recovery.captureRunningAgents();
    expect((await storage.get("stopped"))?.interruptedAt).toEqual(expect.any(String));
    expect((await storage.get("idle"))?.interruptedAt).toBeUndefined();
    expect((await storage.get("private"))?.interruptedAt).toBeUndefined();

    await seed({ id: "crashed" });
    await seed({ id: "starting", lastStatus: "initializing" });
    await recovery.prepareStartup();
    expect((await storage.get("crashed"))?.interruptedAt).toEqual(expect.any(String));
    expect((await storage.get("crashed"))?.lastStatus).toBe("closed");
    expect((await storage.get("starting"))?.interruptedAt).toBeUndefined();
    expect((await storage.listAll()).every((record) => !record.resumeOnStartup)).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not mark agents it resumes itself, only ones whose resume fails or was turned off", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    for (const id of ["resumed", "failed"]) {
      await storage.upsert(
        parseStoredAgentRecord({
          id,
          lastStatus: "running",
          provider: "codex",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      );
    }
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async (id) => {
        if (id === "failed") throw new Error("unavailable");
      },
      report: () => {},
    });
    await recovery.captureRunningAgents();
    expect((await storage.listAll()).every((record) => !record.interruptedAt)).toBe(true);

    await recovery.prepareStartup();
    recovery.resumePending();
    const running = new AbortController().signal;
    await recovery.waitForResume("resumed", running);
    await recovery.waitForResume("failed", running);
    expect((await storage.get("resumed"))?.interruptedAt).toBeUndefined();
    expect((await storage.get("failed"))?.interruptedAt).toEqual(expect.any(String));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// FSH fork: an agent that ended its turn to wait on background work loses that work too.
test("resumes idle agents whose background work a stop killed, listing that work", async () => {
  const root = await mkdtemp(join(tmpdir(), "restart-recovery-"));
  try {
    const storage = new AgentStorage(root, createTestLogger());
    for (const id of ["waiting", "idle"]) {
      await storage.upsert(
        parseStoredAgentRecord({
          id,
          lastStatus: "idle",
          provider: "claude",
          cwd: root,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      );
    }
    const dispatched = new Map<string, string>();
    const recovery = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async (id, prompt) => {
        dispatched.set(id, prompt);
      },
      report: () => {},
      liveWork: (id) =>
        id === "waiting"
          ? ["Subagent: Build detector phase 1", "Background shell: Run the validation gate"]
          : [],
    });
    await recovery.captureRunningAgents();
    await recovery.prepareStartup();
    recovery.resumePending();
    const running = new AbortController().signal;
    await recovery.waitForResume("waiting", running);
    await recovery.waitForResume("idle", running);

    expect([...dispatched.keys()]).toEqual(["waiting"]);
    expect(dispatched.get("waiting")).toBe(
      [
        "Resume working.",
        "",
        "The Paseo daemon restarted, which stops anything you were running in the background " +
          "(shells, monitors, subagents).",
        "These were running when it stopped:",
        "- Subagent: Build detector phase 1",
        "- Background shell: Run the validation gate",
        "Check what you still need and restart it.",
      ].join("\n"),
    );
    expect((await storage.get("waiting"))?.interruptedWork).toBeUndefined();
    expect((await storage.get("waiting"))?.resumeOnStartup).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("resumes an idle agent whose work died before the daemon, even without a shutdown capture", async () => {
  await withLiveWorkAgent(async ({ storage: before, root, work, start }) => {
    const dying = start();
    dying.observeLiveWork("waiting");
    await before.flush();
    work.current = [];
    dying.observeLiveWork("waiting");
    await before.flush();
    // The daemon dies here: no captureRunningAgents. The next one reads the files fresh.
    const storage = new AgentStorage(root, createTestLogger());
    const after = createRestartRecovery({
      storage,
      settings: () => ({ enabled: true, prompt: "Resume working." }),
      eligible: async () => true,
      dispatch: async () => {},
      report: () => {},
    });
    await after.prepareStartup();
    expect(await storage.get("waiting")).toMatchObject({
      resumeOnStartup: true,
      interruptedWork: ["Background shell: Run the 1M benchmark"],
    });
    expect((await storage.get("waiting"))?.liveWork).toBeUndefined();
  });
});

test("a shutdown right after the provider died still records its work", async () => {
  await withLiveWorkAgent(async ({ storage, work, start }) => {
    const recovery = start();
    recovery.observeLiveWork("waiting");
    await storage.flush();
    work.current = [];
    recovery.observeLiveWork("waiting");
    await recovery.captureRunningAgents();
    await storage.flush();
    expect(await storage.get("waiting")).toMatchObject({
      resumeOnStartup: true,
      interruptedWork: ["Background shell: Run the 1M benchmark"],
    });
  });
});

test("a shell whose label gains its command is recorded once", async () => {
  await withLiveWorkAgent(async ({ storage, work, start }) => {
    const recovery = start();
    recovery.observeLiveWork("waiting");
    await storage.flush();
    work.current = ["Background shell: Run the 1M benchmark\n  Command: yarn bench"];
    recovery.observeLiveWork("waiting");
    await recovery.captureRunningAgents();
    await storage.flush();
    expect((await storage.get("waiting"))?.interruptedWork).toEqual([
      "Background shell: Run the 1M benchmark\n  Command: yarn bench",
    ]);
  });
});

test("work that finished more than the grace period ago is not resumed", async () => {
  await withLiveWorkAgent(async ({ storage, work, start }) => {
    const recovery = start();
    recovery.observeLiveWork("waiting");
    await storage.flush();
    expect((await storage.get("waiting"))?.liveWork).toEqual([
      "Background shell: Run the 1M benchmark",
    ]);
    work.current = [];
    recovery.observeLiveWork("waiting");
    await vi.advanceTimersByTimeAsync(LIVE_WORK_REMOVAL_GRACE_MS);
    await storage.flush();
    expect((await storage.get("waiting"))?.liveWork).toBeUndefined();
    await recovery.captureRunningAgents();
    await recovery.prepareStartup();
    expect((await storage.get("waiting"))?.resumeOnStartup).toBeFalsy();
  });
});

test("each finished item leaves after its own grace period, however busy the rest is", async () => {
  await withLiveWorkAgent(async ({ storage, work, start }) => {
    const recovery = start();
    work.current = ["Background shell: A", "Subagent: B"];
    recovery.observeLiveWork("waiting");
    work.current = ["Subagent: B"];
    // B keeps reporting progress; each report must not hold A in the saved list.
    for (let elapsed = 0; elapsed < 3 * LIVE_WORK_REMOVAL_GRACE_MS; elapsed += 2_000) {
      recovery.observeLiveWork("waiting");
      await vi.advanceTimersByTimeAsync(2_000);
    }
    await storage.flush();
    expect((await storage.get("waiting"))?.liveWork).toEqual(["Subagent: B"]);
  });
});

test("work that is live only while the event is dispatched is not saved", async () => {
  await withLiveWorkAgent(async ({ storage, work, start }) => {
    const recovery = start();
    work.current = [];
    await storage.flush();
    // A history replay reports an old subagent as running and settles it in the same tick.
    work.current = ["Subagent: replayed"];
    recovery.observeLiveWork("waiting");
    work.current = [];
    await storage.flush();
    expect((await storage.get("waiting"))?.liveWork).toBeUndefined();
  });
});

test("deleting an agent while finished work is in its grace period leaves no timer behind", async () => {
  await withLiveWorkAgent(async ({ storage, work, start }) => {
    const recovery = start();
    recovery.observeLiveWork("waiting");
    await storage.flush();
    work.current = [];
    recovery.observeLiveWork("waiting");
    await storage.flush();
    await storage.remove("waiting");
    await vi.advanceTimersByTimeAsync(2 * LIVE_WORK_REMOVAL_GRACE_MS);
    expect(vi.getTimerCount()).toBe(0);
  });
});
