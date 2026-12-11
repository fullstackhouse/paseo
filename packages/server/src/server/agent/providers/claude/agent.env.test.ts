import { NO_UPDATE_TASK_INSTRUCTION } from "@getpaseo/protocol/quiet-turn";
import { once } from "node:events";
import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, writeFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  readClaudeOAuthTokenFile,
  CLAUDE_CREDENTIAL_REFRESH_DEFERRED,
} from "./oauth-token-file.js";
import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, test, vi } from "vitest";

import { createTempDirSync, removeTempDirSync } from "../../../../test-utils/temp-dir.js";
import { createTestLogger } from "../../../../test-utils/test-logger.js";
import type { AgentLaunchContext } from "../../agent-sdk-types.js";
import { ClaudeAgentClient } from "./agent.js";
import { claudeQuery, type ClaudeQueryInput } from "./query.js";

function createQueryMock(events: unknown[]): Query {
  let index = 0;
  return {
    next: vi.fn(async () =>
      index < events.length
        ? { done: false, value: events[index++] }
        : { done: true, value: undefined },
    ),
    return: vi.fn(async () => ({ done: true, value: undefined })),
    interrupt: vi.fn(async () => undefined),
    close: vi.fn(() => undefined),
    setPermissionMode: vi.fn(async () => undefined),
    setModel: vi.fn(async () => undefined),
    supportedModels: vi.fn(async () => [{ value: "opus", displayName: "Opus" }]),
    supportedCommands: vi.fn(async () => []),
    rewindFiles: vi.fn(async () => ({ canRewind: true })),
    [Symbol.asyncIterator]() {
      return this;
    },
  } as Query;
}

describe("Claude SDK env", () => {
  test.each(
    ["node", "bun", process.execPath].flatMap((command) =>
      [undefined, "Paseo", "custom-client"].map((entrypoint) => ({ command, entrypoint })),
    ),
  )(
    "preserves explicit launch identity $entrypoint and the SDK version in $command while clearing inherited session env",
    async ({ command, entrypoint }) => {
      // A daemon started from a Claude Code terminal carries that session's env.
      vi.stubEnv("CLAUDECODE", "1");
      vi.stubEnv("CLAUDE_CODE_ENTRYPOINT", "cli");
      let output = "";
      let exited = Promise.resolve<unknown[]>([]);
      const query = claudeQuery(
        { prompt: "", options: {} },
        {
          runtimeSettings: { env: { CLAUDE_CODE_ENTRYPOINT: "sdk-ts" } },
          launchEnv: entrypoint === undefined ? {} : { CLAUDE_CODE_ENTRYPOINT: entrypoint },
          wrap: undefined,
          queryFactory: ({ options }) => {
            if (!options.spawnClaudeCodeProcess) {
              throw new Error("Missing Claude process launcher");
            }
            const child = options.spawnClaudeCodeProcess({
              command,
              args: [
                "-e",
                "process.stdout.write(JSON.stringify({ entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT, parentSession: process.env.CLAUDECODE ?? null, sdkVersion: process.env.CLAUDE_AGENT_SDK_VERSION ?? null }))",
              ],
              cwd: process.cwd(),
              env: {
                ...process.env,
                CLAUDE_CODE_ENTRYPOINT: "sdk-ts",
                CLAUDECODE: "1",
                CLAUDE_AGENT_SDK_VERSION: "0.3.326",
              },
              signal: new AbortController().signal,
            });
            child.stdout.on("data", (chunk: Buffer) => {
              output += chunk.toString();
            });
            exited = once(child, "close");
            return createQueryMock([]);
          },
        },
      );

      try {
        expect(await exited).toEqual([0, null]);
        expect(JSON.parse(output)).toEqual({
          ...(entrypoint === undefined ? {} : { entrypoint }),
          parentSession: null,
          sdkVersion: "0.3.326",
        });
      } finally {
        query.close();
        vi.unstubAllEnvs();
      }
    },
  );

  test("reads the Claude Code launch version through the session's launch wrap", async () => {
    const root = createTempDirSync("claude-version-probe-");
    const launchesFile = join(root, "wrapped-launches");
    const wrapper = join(root, "wrap.cjs");
    writeFileSync(
      wrapper,
      `require("node:fs").appendFileSync(${JSON.stringify(launchesFile)}, JSON.stringify(process.argv.slice(2)));
process.stdout.write("2.1.999 (Claude Code)");`,
    );
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory: () =>
        createQueryMock([
          { type: "system", subtype: "init", session_id: "probe", model: "opus" },
          {
            type: "result",
            subtype: "success",
            usage: { input_tokens: 1, cache_read_input_tokens: 0, output_tokens: 1 },
            total_cost_usd: 0,
          },
        ]),
      resolveBinary: async () => "/test/claude/bin",
    });
    const session = await client.createSession(
      {
        provider: "claude",
        cwd: root,
        // The version is only read when there are external MCP servers to deliver.
        mcpServers: { docs: { type: "http", url: "http://127.0.0.1/docs" } },
      },
      { wrap: [process.execPath, wrapper] },
    );

    try {
      await session.run("version check");
      expect(readFileSync(launchesFile, "utf8")).toBe(
        JSON.stringify(["/test/claude/bin", "--version"]),
      );
    } finally {
      await session.close();
      removeTempDirSync(root);
    }
  });

  test("forwards launch-context env through Claude process env", async () => {
    let capturedEnv: Record<string, string | undefined> | undefined;
    let capturedPerTaskStopAffordance: boolean | undefined;
    const launchContext: AgentLaunchContext = {
      env: {
        PASEO_AGENT_ID: "00000000-0000-4000-8000-000000000201",
        PASEO_TEST_FLAG: "launch-value",
      },
    };
    const queryFactory = vi.fn(({ options }: ClaudeQueryInput) => {
      capturedEnv = options.env;
      capturedPerTaskStopAffordance = options.perTaskStopAffordance;
      return createQueryMock([
        {
          type: "system",
          subtype: "init",
          session_id: "managed-agent-env-session",
          permissionMode: "default",
          model: "opus",
        },
        {
          type: "assistant",
          message: { content: "done" },
        },
        {
          type: "result",
          subtype: "success",
          usage: {
            input_tokens: 1,
            cache_read_input_tokens: 0,
            output_tokens: 1,
          },
          total_cost_usd: 0,
        },
      ]);
    });

    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory,
      resolveBinary: async () => "/test/claude/bin",
      runtimeSettings: {
        env: {
          MCP_TIMEOUT: "claude-startup-timeout",
          MCP_TOOL_TIMEOUT: "claude-tool-timeout",
        },
      },
    });
    const session = await client.createSession(
      {
        provider: "claude",
        cwd: process.cwd(),
      },
      launchContext,
    );

    try {
      const result = await session.run("env check");
      expect(result.sessionId).toBe("managed-agent-env-session");
      expect(capturedEnv?.PASEO_AGENT_ID).toBe(launchContext.env?.PASEO_AGENT_ID);
      expect(capturedEnv?.PASEO_TEST_FLAG).toBe(launchContext.env?.PASEO_TEST_FLAG);
      expect(capturedEnv?.MCP_TIMEOUT).toBe("claude-startup-timeout");
      expect(capturedEnv?.MCP_TOOL_TIMEOUT).toBe("claude-tool-timeout");
      expect(session.usageSession?.()?.env).toBe(capturedEnv);
      // Paseo reads session_state_changed to know when an autonomous turn is over.
      expect(capturedEnv?.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS).toBe("1");
      // Without it, Stop and replace kill every background subagent along with the turn.
      expect(capturedPerTaskStopAffordance).toBe(true);
    } finally {
      await session.close();
      expect(session.usageSession?.()).toBeNull();
    }
  });

  test("resume uses current plugin instructions and excludes them from persistence", async () => {
    const prompts: unknown[] = [];
    const queryFactory = ({ options }: ClaudeQueryInput) => {
      prompts.push(options.systemPrompt);
      return createQueryMock([
        {
          type: "system",
          subtype: "init",
          session_id: "persisted-session",
          permissionMode: "default",
          model: "opus",
        },
        { type: "assistant", message: { content: "done" } },
        {
          type: "result",
          subtype: "success",
          usage: { input_tokens: 1, cache_read_input_tokens: 0, output_tokens: 1 },
          total_cost_usd: 0,
        },
      ]);
    };
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory,
      resolveBinary: async () => "/test/claude/bin",
    });
    const first = await client.createSession({
      provider: "claude",
      cwd: process.cwd(),
      pluginAppendSystemPrompt: ["Plugin instructions"],
    });
    await first.run("first");
    const handle = first.describePersistence()!;
    expect(handle.metadata).not.toHaveProperty("pluginAppendSystemPrompt");
    await first.close();
    const resumed = await client.resumeSession(handle, {
      cwd: process.cwd(),
      pluginAppendSystemPrompt: undefined,
    });
    try {
      await resumed.run("after disable");
      expect(prompts).toEqual([
        {
          type: "preset",
          preset: "claude_code",
          append: `Plugin instructions\n\n${NO_UPDATE_TASK_INSTRUCTION}`,
        },
        {
          type: "preset",
          preset: "claude_code",
          append: NO_UPDATE_TASK_INSTRUCTION,
          snapshot: false,
        },
      ]);
    } finally {
      await resumed.close();
    }
  });

  test("forwards launch-context env through Claude resume env", async () => {
    let capturedEnv: Record<string, string | undefined> | undefined;
    const launchContext: AgentLaunchContext = {
      env: {
        PASEO_AGENT_ID: "00000000-0000-4000-8000-000000000202",
        PASEO_TEST_FLAG: "resume-launch-value",
      },
    };
    const queryFactory = vi.fn(({ options }: ClaudeQueryInput) => {
      capturedEnv = options.env;
      return createQueryMock([
        {
          type: "system",
          subtype: "init",
          session_id: "persisted-session",
          permissionMode: "default",
          model: "opus",
        },
        {
          type: "assistant",
          message: { content: "done" },
        },
        {
          type: "result",
          subtype: "success",
          usage: {
            input_tokens: 1,
            cache_read_input_tokens: 0,
            output_tokens: 1,
          },
          total_cost_usd: 0,
        },
      ]);
    });

    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory,
      resolveBinary: async () => "/test/claude/bin",
    });
    const session = await client.resumeSession(
      {
        provider: "claude",
        sessionId: "persisted-session",
        metadata: {
          cwd: process.cwd(),
        },
      },
      {
        cwd: process.cwd(),
      },
      launchContext,
    );

    try {
      const descriptor = session.usageSession?.();
      expect(descriptor?.env.PASEO_TEST_FLAG).toBe("resume-launch-value");
      expect(descriptor?.sessionKey).toEqual(expect.any(String));
      expect(queryFactory).not.toHaveBeenCalled();
      const result = await session.run("resume env check");
      expect(session.usageSession?.()?.sessionKey).toBe(descriptor?.sessionKey);
      expect(capturedEnv).toBe(descriptor?.env);
      expect(result.sessionId).toBe("persisted-session");
      expect(capturedEnv?.PASEO_AGENT_ID).toBe(launchContext.env?.PASEO_AGENT_ID);
      expect(capturedEnv?.PASEO_TEST_FLAG).toBe(launchContext.env?.PASEO_TEST_FLAG);
    } finally {
      await session.close();
      expect(session.usageSession?.()).toBeNull();
    }
  });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// A streaming SDK port: consumes actual session input and remains alive between turns.
class CredentialQuery {
  readonly entered = deferred();
  readonly release = deferred();
  readonly nextCommand = deferred();
  closes = 0;
  interrupts = 0;
  prompts = 0;
  private stopped = false;
  private readonly output: AsyncGenerator<SDKMessage>;

  constructor(
    readonly input: ClaudeQueryInput,
    readonly sessionId: string,
    readonly held = false,
    readonly fail = false,
    readonly background = false,
  ) {
    this.output = this.events();
  }

  private async *events(): AsyncGenerator<SDKMessage> {
    if (typeof this.input.prompt === "string") throw new Error("Streaming input required");
    for await (const prompt of this.input.prompt) {
      this.prompts++;
      yield {
        type: "command_lifecycle",
        command_uuid: prompt.uuid,
        state: "started",
      } as unknown as SDKMessage;
      yield {
        type: "system",
        subtype: "init",
        session_id: this.sessionId,
        model: "opus",
        permissionMode: "default",
        claude_code_version: "2.1.326",
      } as SDKMessage;
      yield {
        type: "assistant",
        message: { content: [{ type: "text", text: "Streaming" }] },
      } as SDKMessage;
      this.entered.resolve();
      if (this.held) await this.release.promise;
      if (this.stopped) return;
      if (this.background)
        yield {
          type: "system",
          subtype: "background_tasks_changed",
          tasks: [
            {
              task_id: "background-1",
              task_type: "local_bash",
              status: "running",
              description: "Still working",
            },
          ],
        } as unknown as SDKMessage;
      yield {
        type: "result",
        subtype: this.fail ? "error_during_execution" : "success",
        is_error: this.fail,
        errors: this.fail ? ["Usage limit reached"] : undefined,
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 },
        total_cost_usd: 0,
      } as SDKMessage;
      if (this.held) await this.nextCommand.promise;
      if (this.stopped) return;
    }
  }
  next() {
    return this.output.next();
  }
  return() {
    return this.output.return(undefined);
  }
  close() {
    this.closes++;
    this.stopped = true;
    this.release.resolve();
    this.nextCommand.resolve();
  }
  async interrupt() {
    this.interrupts++;
  }
  async setPermissionMode() {}
  async setModel() {}
  async applyFlagSettings() {}
  async supportedCommands() {
    return [];
  }
  [Symbol.asyncIterator]() {
    return this;
  }
}

async function tokenFileFixture() {
  const dir = await mkdtemp(join(tmpdir(), "paseo-oauth-test-"));
  const file = join(dir, "active-token");
  const replace = async (value: string) => {
    await writeFile(join(dir, "next"), value, { mode: 0o600 });
    await rename(join(dir, "next"), file);
  };
  await replace("sk-ant-oat01-old");
  return { dir, file, replace };
}

describe("Claude file credential rotation", () => {
  test("recovers a limited conversation on a continuously busy host without touching its streaming peer", async () => {
    const fixture = await tokenFileFixture();
    vi.stubEnv("PASEO_CLAUDE_OAUTH_TOKEN_FILE", fixture.file);
    const queries: CredentialQuery[] = [];
    let busyProcess: ChildProcess | undefined;
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      resolveBinary: async () => "/test/claude",
      queryFactory: (input) => {
        const index = queries.length;
        if (index === 1) {
          busyProcess = input.options.spawnClaudeCodeProcess!({
            command: process.execPath,
            args: ["-e", "setInterval(() => {}, 1000)"],
            cwd: fixture.dir,
            env: input.options.env!,
            signal: new AbortController().signal,
          });
        }
        const query = new CredentialQuery(
          input,
          index === 1 ? "busy-B" : "limited-A",
          index === 1,
          index === 0,
        );
        queries.push(query);
        return query as unknown as Query;
      },
    });
    const a = await client.createSession({ provider: "claude", cwd: fixture.dir });
    const b = await client.createSession({ provider: "claude", cwd: fixture.dir });
    try {
      await expect(a.run("first attempt")).rejects.toThrow("Usage limit reached");
      await expect.poll(() => a.canStopRuntime()).toBe(true);
      await b.startTurn("keep streaming");
      await queries[1].entered.promise;
      const busyPid = busyProcess!.pid;
      expect(busyPid).toBeGreaterThan(0);
      const aOldKey = a.usageSession!()!.sessionKey;
      const bOldKey = b.usageSession!()!.sessionKey;
      const aOld = a.usageSession!()!.env;
      const bOld = b.usageSession!()!.env;
      await fixture.replace("sk-ant-oat01-new\n");
      await a.run("continue after limit");
      expect(queries).toHaveLength(3);
      expect(queries[2].input.options.resume).toBe("limited-A");
      expect(queries[2].input.options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat01-new");
      expect(a.id).toBe("limited-A");
      expect(queries[0].closes).toBe(1);
      expect(queries[1].closes).toBe(0);
      expect(queries[1].interrupts).toBe(0);
      expect(busyProcess!.pid).toBe(busyPid);
      expect(busyProcess!.exitCode).toBeNull();
      expect(busyProcess!.signalCode).toBeNull();
      expect(() => process.kill(busyPid!, 0)).not.toThrow();
      expect(await b.canStopRuntime()).toBe(false);
      expect(b.usageSession!()!.env).toBe(bOld);
      expect(bOld.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat01-old");
      expect(aOld.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat01-old");
      expect(a.usageSession!()!.env).not.toBe(aOld);
      expect(a.usageSession!()!.sessionKey).not.toBe(aOldKey);
      expect(b.usageSession!()!.sessionKey).toBe(bOldKey);
    } finally {
      await Promise.all([a.close(), b.close()]);
      vi.unstubAllEnvs();
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  test("keeps an affected session's background work alive while refresh waits", async () => {
    const fixture = await tokenFileFixture();
    vi.stubEnv("PASEO_CLAUDE_OAUTH_TOKEN_FILE", fixture.file);
    const queries: CredentialQuery[] = [];
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      resolveBinary: async () => "/test/claude",
      queryFactory: (input) => {
        const query = new CredentialQuery(input, "background-session", false, false, true);
        queries.push(query);
        return query as unknown as Query;
      },
    });
    const session = await client.createSession({ provider: "claude", cwd: fixture.dir });
    try {
      await session.run("start background work");
      await fixture.replace("sk-ant-oat01-new");
      await expect(session.startTurn("resume")).rejects.toThrow(CLAUDE_CREDENTIAL_REFRESH_DEFERRED);
      expect(queries).toHaveLength(1);
      expect(queries[0].closes).toBe(0);
      expect(queries[0].interrupts).toBe(0);
      expect(session.usageSession!()!.env.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat01-old");
    } finally {
      await session.close();
      vi.unstubAllEnvs();
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  test.each(["", "sk-ant-oat01-secret\nsecond-line", '{"accessToken":"secret"}'])(
    "fails closed with an invalid file, without exposing its contents: %j",
    async (invalid) => {
      const fixture = await tokenFileFixture();
      vi.stubEnv("PASEO_CLAUDE_OAUTH_TOKEN_FILE", fixture.file);
      vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", "sk-ant-oat01-inherited");
      const queries: CredentialQuery[] = [];
      const client = new ClaudeAgentClient({
        logger: createTestLogger(),
        resolveBinary: async () => "/test/claude",
        queryFactory: (input) => {
          const query = new CredentialQuery(input, "session");
          queries.push(query);
          return query as unknown as Query;
        },
      });
      const session = await client.createSession({ provider: "claude", cwd: fixture.dir });
      try {
        await session.run("first");
        await expect.poll(() => session.canStopRuntime()).toBe(true);
        await fixture.replace(invalid);
        await expect(session.startTurn("retry")).rejects.toThrow(
          "Claude OAuth token file is missing, unreadable, or invalid",
        );
        expect(queries).toHaveLength(1);
        expect(queries[0].prompts).toBe(1);
        expect(queries[0].closes).toBe(0);
        await fixture.replace("sk-ant-oat01-repaired");
        await session.run("retry after repair");
        expect(queries[1].input.options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat01-repaired");
      } finally {
        await session.close();
        vi.unstubAllEnvs();
        await rm(fixture.dir, { recursive: true, force: true });
      }
    },
  );

  test("rejects missing files, relative paths and alternative auth without leaking filesystem errors", async () => {
    const fixture = await tokenFileFixture();
    try {
      await expect(readClaudeOAuthTokenFile("relative", {})).rejects.toThrow("absolute path");
      await expect(
        readClaudeOAuthTokenFile(join(fixture.dir, "sensitive-missing"), {}),
      ).rejects.toThrow(/^Claude OAuth token file is missing, unreadable, or invalid$/);
      for (const key of [
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "ANTHROPIC_BASE_URL",
        "CLAUDE_CODE_USE_BEDROCK",
        "CLAUDE_CODE_USE_VERTEX",
        "CLAUDE_CODE_USE_FOUNDRY",
      ]) {
        await expect(readClaudeOAuthTokenFile(fixture.file, { [key]: "secret" })).rejects.toThrow(
          "conflicts with alternative authentication",
        );
      }
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });
});

test("managed token snapshot wins over runtime and launch env in the actual subprocess", async () => {
  let output = "";
  let exited = Promise.resolve<unknown[]>([]);
  const query = claudeQuery(
    { prompt: "", options: {} },
    {
      oauthToken: "sk-ant-oat01-current",
      runtimeSettings: { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-runtime" } },
      launchEnv: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-launch" },
      queryFactory: ({ options }) => {
        const child = options.spawnClaudeCodeProcess!({
          command: process.execPath,
          args: ["-e", "process.stdout.write(process.env.CLAUDE_CODE_OAUTH_TOKEN)"],
          cwd: process.cwd(),
          env: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-sdk" },
          signal: new AbortController().signal,
        });
        child.stdout.on("data", (chunk: Buffer) => {
          output += chunk.toString();
        });
        exited = once(child, "close");
        return createQueryMock([]);
      },
    },
  );
  try {
    expect(await exited).toEqual([0, null]);
    expect(output).toBe("sk-ant-oat01-current");
  } finally {
    query.close();
  }
});

test.each(["permission", "queued prompt"] as const)(
  "rotation preserves the same session's pending %s",
  async (pending) => {
    const fixture = await tokenFileFixture();
    vi.stubEnv("PASEO_CLAUDE_OAUTH_TOKEN_FILE", fixture.file);
    const queries: CredentialQuery[] = [];
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      resolveBinary: async () => "/test/claude",
      queryFactory: (input) => {
        const query = new CredentialQuery(input, "pending-session", pending === "queued prompt");
        queries.push(query);
        return query as unknown as Query;
      },
    });
    const session = await client.createSession({ provider: "claude", cwd: fixture.dir });
    try {
      const finished = deferred();
      session.subscribe((event) => {
        if (event.type === "turn_completed") finished.resolve();
      });
      const turn = await session.startTurn("first");
      await queries[0].entered.promise;
      if (pending === "queued prompt") {
        expect(
          await session.steerActiveTurn!("queued human message", { expectedTurnId: turn.turnId }),
        ).toMatchObject({ status: "accepted" });
        queries[0].release.resolve();
        await finished.promise;
      } else {
        await expect.poll(() => session.canStopRuntime()).toBe(true);
      }
      let permission: Promise<unknown> | undefined;
      if (pending === "permission") {
        permission = queries[0].input.options.canUseTool!(
          "Bash",
          { command: "echo hello" },
          {
            signal: new AbortController().signal,
            toolUseID: "permission-tool",
          },
        );
        void permission.catch(() => undefined);
        expect(session.getPendingPermissions()).toHaveLength(1);
      }
      await fixture.replace("sk-ant-oat01-next");
      await expect(session.startTurn("retry")).rejects.toThrow(CLAUDE_CREDENTIAL_REFRESH_DEFERRED);
      expect(queries).toHaveLength(1);
      expect(queries[0].closes).toBe(0);
      expect(queries[0].interrupts).toBe(0);
      expect(queries[0].prompts).toBe(1);
      if (permission) {
        const request = session.getPendingPermissions()[0];
        await session.respondToPermission(request.id, { behavior: "deny" });
        await permission;
        await session.run("after permission settled");
        expect(queries[1].input.options.resume).toBe("pending-session");
        expect(queries[1].input.options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat01-next");
      }
    } finally {
      await session.close();
      vi.unstubAllEnvs();
      await rm(fixture.dir, { recursive: true, force: true });
    }
  },
);

test("serializes credential admission against another turn and control-plane query startup", async () => {
  const fixture = await tokenFileFixture();
  vi.stubEnv("PASEO_CLAUDE_OAUTH_TOKEN_FILE", fixture.file);
  const binaryEntered = deferred();
  const binaryRelease = deferred();
  const queries: CredentialQuery[] = [];
  const client = new ClaudeAgentClient({
    logger: createTestLogger(),
    resolveBinary: async () => {
      binaryEntered.resolve();
      await binaryRelease.promise;
      return "/test/claude";
    },
    queryFactory: (input) => {
      const query = new CredentialQuery(input, "serialized-session");
      queries.push(query);
      return query as unknown as Query;
    },
  });
  const session = await client.createSession({ provider: "claude", cwd: fixture.dir });
  try {
    const first = session.startTurn("first");
    await binaryEntered.promise;
    await expect(session.startTurn("concurrent")).rejects.toThrow("already being admitted");
    const commands = session.listCommands!();
    binaryRelease.resolve();
    await Promise.all([first, commands]);
    expect(queries).toHaveLength(1);
  } finally {
    binaryRelease.resolve();
    await session.close();
    vi.unstubAllEnvs();
    await rm(fixture.dir, { recursive: true, force: true });
  }
});
