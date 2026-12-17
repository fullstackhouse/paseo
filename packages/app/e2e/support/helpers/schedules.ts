import { expect } from "@playwright/test";
import type { SeededWorkspace } from "./seed-client";

interface ScheduleSeedClient {
  scheduleCreate(input: {
    prompt: string;
    name?: string;
    description?: string;
    cadence: { type: "cron"; expression: string };
    target: {
      type: "new-agent";
      config: {
        provider: "mock";
        cwd: string;
        model: string;
        modeId: string;
        title: string;
      };
    };
    runOnCreate: boolean;
  }): Promise<{ schedule: { id: string; createdAt: string } | null; error: string | null }>;
  schedulePause(input: { id: string }): Promise<{ error: string | null }>;
  scheduleRunOnce(input: { id: string }): Promise<{ error: string | null }>;
  scheduleLogs(input: { id: string }): Promise<{
    runs: Array<{ startedAt: string; endedAt: string | null }>;
    error: string | null;
  }>;
  scheduleDelete(input: { id: string }): Promise<{ error: string | null }>;
}

function scheduleClient(workspace: SeededWorkspace): ScheduleSeedClient {
  return workspace.client as unknown as ScheduleSeedClient;
}

/**
 * Seeds a paused daily schedule whose runs start a mock agent in the workspace, or in `cwd`. A
 * `cwd` that doesn't exist makes each run fail before its agent starts.
 */
export async function seedPausedSchedule(
  workspace: SeededWorkspace,
  input: { name: string; description?: string; cwd?: string },
): Promise<string> {
  const client = scheduleClient(workspace);
  const result = await client.scheduleCreate({
    prompt: "Say hello from the scheduled agent.",
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    cadence: { type: "cron", expression: "0 9 * * *" },
    target: {
      type: "new-agent",
      config: {
        provider: "mock",
        cwd: input.cwd ?? workspace.repoPath,
        model: "ten-second-stream",
        modeId: "load-test",
        title: input.name,
      },
    },
    runOnCreate: false,
  });
  if (!result.schedule) {
    throw new Error(result.error ?? "Failed to seed schedule");
  }
  const { id } = result.schedule;
  const paused = await client.schedulePause({ id });
  if (paused.error) {
    throw new Error(paused.error);
  }
  return id;
}

/** Runs the schedule once and waits for the run to end; returns when it started. */
export async function runScheduleOnceToEnd(
  workspace: SeededWorkspace,
  id: string,
): Promise<number> {
  const client = scheduleClient(workspace);
  const started = await client.scheduleRunOnce({ id });
  if (started.error) {
    throw new Error(started.error);
  }
  let startedAt: string | null = null;
  await expect
    .poll(
      async () => {
        const logs = await client.scheduleLogs({ id });
        const run = logs.runs.at(-1);
        startedAt = run?.endedAt ? run.startedAt : null;
        return startedAt !== null;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  return Date.parse(startedAt ?? "");
}

export async function deleteSeededSchedule(workspace: SeededWorkspace, id: string): Promise<void> {
  const result = await scheduleClient(workspace).scheduleDelete({ id });
  if (result.error) {
    throw new Error(result.error);
  }
}
